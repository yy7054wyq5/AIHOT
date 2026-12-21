// 自选股的监控：每五分钟抓一次巨潮公告，交易时段每五分钟抓一次行情。
// 公告走框架的外部推送入口（ingest/items），和别人的脚本推的一样进判重、评分和归组；行情只喂这个模块自己。
import { z } from "zod";
import { sql } from "@aihot/backend/db";
import { defineServerModule } from "@aihot/backend/modules";
import { ingestItems } from "@aihot/backend/ingest/items";
import { beijingDate, beijingStamp } from "@aihot/contracts/time";
import { announcementText, fetchAnnouncements } from "./lib/announcements.ts";
import { toQuoteView, type WatchlistQuotesResponse, type WatchlistQuoteView } from "./lib/api.ts";
import type { ChartMarker, ChipDistribution, KLineBar, RelatedArticle } from "./web/api-types.ts";
import { fetchQuotes, inTradingHours } from "./lib/quotes.ts";
import { collectSearch } from "./lib/search.ts";
import { relatedArticles, scoreRelevance } from "./lib/relevance.ts";
import { classifyAnnouncement, eventMove, eventOutcomes } from "./lib/stats.ts";
import { markAnnouncementSeen, pruneAnnouncements, readEvents, readQuotes, saveQuotes, seenAnnouncements } from "./lib/store.ts";
import { BENCHMARK, fetchDaily, fetchTurnoverRates, mergeTurnover, readRecentDaily, saveDaily } from "./lib/daily.ts";
import { CHIP_LOOKBACK, chipDistribution } from "./lib/chips.ts";
import { recentAnnouncementHistory } from "./lib/history.ts";
import { stockByCode, stockByTopicSlug, WATCHLIST } from "./lib/watchlist.ts";

/** 公告一天里任何时候都会出（盘后尤其多），整个白天都看。 */
const ANNOUNCEMENTS_CRON = "*/5 7-23 * * *";
/** 行情只看交易时段的周一到周五，具体时段由 inTradingHours 再卡一次。 */
const QUOTES_CRON = "*/5 9-15 * * 1-5";
/** 收盘后抓日线（前复权），事件后的表现统计用它。 */
const DAILY_CRON = "35 15 * * 1-5";
/** 每次最多推进精选的公告条数，和外部推送入口的上限一致。 */
const MAX_ITEMS = 50;
/** 主题页 K 线画多少根日线；筹码分布另用更长的历史算。 */
const KLINE_BARS = 120;
/** DeepSeek 搜索补信源：一天四次，避开整点的采集和处理。 */
const SEARCH_CRON = "15 8,12,16,20 * * *";

export interface CollectResult {
  created?: number;
  quotes?: number;
  skipped?: string;
}

/** 抓一圈公告：只把没见过的推进精选，正文能读就读 PDF。 */
export async function collectAnnouncements(now = new Date()): Promise<CollectResult & { failed?: string[] }> {
  let created = 0;
  const failed: string[] = [];
  for (const stock of WATCHLIST) {
    try {
      const candidates = (await fetchAnnouncements(stock, 3, now)).slice(0, MAX_ITEMS);
      const seen = await seenAnnouncements(stock.code, candidates.map((announcement) => announcement.id));
      const items = [];
      const pushed = [];
      for (const announcement of candidates) {
        if (seen.has(announcement.id)) continue;
        const bodyText = await announcementText(announcement.url);
        items.push({
          title: `${stock.name}（${stock.code}）：${announcement.title}`,
          url: announcement.url,
          publishedAt: announcement.at.toISOString(),
          author: stock.name,
          ...(bodyText ? { bodyText, excerpt: bodyText.slice(0, 300) } : {}),
        });
        pushed.push(announcement);
      }
      if (!items.length) continue;
      const result = await ingestItems({ sourceId: stock.sourceId, sourceName: stock.sourceName, items });
      created += result.created;
      for (const announcement of pushed) await markAnnouncementSeen(stock.code, announcement.id, announcement.at, announcement.title);
    } catch (error) {
      failed.push(`${stock.code}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  await pruneAnnouncements();
  return failed.length ? { created, failed } : { created };
}

/** 抓一次行情快照；休市时什么都不做，留着上一个交易日的收盘价。 */
export async function collectQuotes(now = new Date()): Promise<CollectResult> {
  if (!inTradingHours(now.getTime())) return { skipped: "closed" };
  const { quotes, fetchedAt } = await fetchQuotes(WATCHLIST, now.getTime());
  await saveQuotes(quotes, fetchedAt);
  return { quotes: quotes.length };
}

/** 抓自选股和沪深300 的日线，收盘后跑一次；重复抓是覆盖，不会重复计。 */
export async function collectDaily(limit = 750): Promise<CollectResult & { failed?: string[] }> {
  let saved = 0;
  const failed: string[] = [];
  for (const target of [...WATCHLIST, BENCHMARK]) {
    try {
      const bars = await fetchDaily(target.symbol, limit);
      const stock = stockByCode(target.code);
      let withTurnover = bars;
      if (stock) {
        try {
          withTurnover = mergeTurnover(bars, await fetchTurnoverRates(stock.secid, limit));
        } catch (error) {
          failed.push(`${target.code} 换手率: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      await saveDaily(target.code, withTurnover);
      saved += withTurnover.length;
    } catch (error) {
      failed.push(`${target.code}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return failed.length ? { created: saved, failed } : { created: saved };
}

const money = (value: number | null): string =>
  value === null ? "—" : Math.abs(value) >= 1e8 ? `${(value / 1e8).toFixed(2)} 亿` : `${Math.round(value / 1e4)} 万`;
const percent = (value: number | null): string => (value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`);
const price = (value: number | null): string => (value === null ? "—" : value.toFixed(2));
const stamp = (iso: string): string => beijingStamp(iso);

/** 「自选股行情」这份回答，网页和 Agent 读的是同一份。 */
function quotesMarkdown(quotes: readonly WatchlistQuoteView[]): string {
  if (!quotes.length) {
    return "# 自选股行情\n\n还没有行情快照。交易时段里每五分钟抓一次；休市时没有新的快照，这里会显示上一个交易日的收盘价。";
  }
  const latest = quotes.reduce((newest, quote) => (quote.savedAt > newest ? quote.savedAt : newest), quotes[0]!.savedAt);
  const lines = quotes.map((quote) =>
    `| ${quote.name} (${quote.code}) | ${price(quote.price)} | ${percent(quote.changePct)} | ${money(quote.turnover)} | ${quote.volumeRatio === null ? "—" : quote.volumeRatio.toFixed(2)} | ${percent(quote.turnoverRate)} |`,
  );
  return [
    "# 自选股行情",
    "",
    `最近一次快照 ${stamp(latest)}（北京时间）。交易时段里每五分钟抓一次；收盘后到下一个交易日开盘前，这里是上一个交易日的收盘价。`,
    "",
    "| 股票 | 最新价 | 涨跌幅 | 成交额 | 量比 | 换手率 |",
    "|---|---|---|---|---|---|",
    ...lines,
    "",
    "数据来自东方财富的公开行情接口，可能有延迟；行情只是事实，不构成投资建议。",
  ].join("\n");
}

export async function watchlistQuotes(): Promise<WatchlistQuotesResponse> {
  const quotes = await readQuotes();
  return {
    quotes: quotes.map(toQuoteView),
    updatedAt: quotes.reduce<string | null>((newest, quote) => {
      const saved = quote.savedAt.toISOString();
      return newest === null || saved > newest ? saved : newest;
    }, null),
  };
}

export default defineServerModule({
  name: "watchlist",
  schedules: [
    { name: "watchlist.announcements", cron: ANNOUNCEMENTS_CRON, run: () => collectAnnouncements() },
    { name: "watchlist.quotes", cron: QUOTES_CRON, run: () => collectQuotes() },
    { name: "watchlist.daily", cron: DAILY_CRON, run: () => collectDaily() },
    { name: "watchlist.search", cron: SEARCH_CRON, run: () => collectSearch() },
    // 影子模式：给近期文章算和 6 只自选股的向量相关度，只存分、只展示。
    { name: "watchlist.relevance", cron: "*/10 * * * *", run: () => scoreRelevance() },
  ],
  // 搜索结果的回执留着诊断和重试，30 天后压成标记；每条搜索的窗口键不会再用到它。
  retention: async (now) => {
    const archived = await sql`
      UPDATE receipts SET response = ${sql.json({ _archived: true })}
      WHERE service = 'deepseek' AND purpose = 'search_feed' AND status = 'completed'
        AND coalesce(completed_at, created_at) < ${new Date(now.getTime() - 30 * 86_400_000)}
        AND response IS NOT NULL AND NOT (response @> '{"_archived":true}'::jsonb)`;
    return { archivedSearchReceipts: archived.count };
  },
  http: (app) => {
    // 网页、Agent 和主题页的部件读同一份快照；一分钟够新，也不让行情接口被页面拖垮。
    app.get("/api/site/watchlist/quotes", async (_req, reply) => {
      const body = await watchlistQuotes();
      reply.header("Cache-Control", "public, max-age=60");
      return body;
    });
    // 公告旁边的“同类公告之后 5 天平均涨跌”：算一次缓存五分钟，页面跟着行情一起读。
    app.get("/api/site/watchlist/announcements", async (_req, reply) => {
      const body = await recentAnnouncementHistory();
      reply.header("Cache-Control", "public, max-age=60");
      return body;
    });
  },
  agent: {
    abilities: [{
      path: "/watchlist",
      title: "自选股行情",
      ask: "自选股现在什么价位、涨跌多少、成交和量比多大",
      answer: async () => quotesMarkdown((await watchlistQuotes()).quotes),
      etagPrefix: "agent-watchlist-quotes",
      cacheControl: "public, max-age=60",
      mcp: {
        tool: "get_watchlist_quotes",
        use: "for the watchlist's latest prices and moves",
        description: "自选股最近一次行情快照：最新价、涨跌幅、成交额、量比、换手率，以及快照时间（北京时间）。收盘后是当日收盘价，休市时是上一个交易日的。",
        input: z.object({}),
        run: async () => {
          const body = await watchlistQuotes();
          return {
            text: quotesMarkdown(body.quotes),
            structured: { updatedAt: body.updatedAt, quotes: body.quotes },
          };
        },
      },
    }],
  },
  // 主题页上直接看到这只股票现在什么价位、最近怎么走的：行情和日线进主题索引时读一次，
  // 页面开时取回来（最多晚一分钟）。日线一天只变一次，多读几十行不贵。
  topics: {
    page: {
      index: async () => {
        const { quotes } = await watchlistQuotes();
        const daily = await Promise.all(WATCHLIST.map(async (stock) => [stock.code, await readRecentDaily(stock.code, CHIP_LOOKBACK)] as const));
        const bars = Object.fromEntries(daily.map(([code, list]) => [code, list.slice(-KLINE_BARS)]));
        const chips = Object.fromEntries(daily.map(([code, list]) => [code, chipDistribution(list)]));
        const benchmark = await readRecentDaily(BENCHMARK.code);
        const related = await Promise.all(WATCHLIST.map(async (stock) => [stock.code, await relatedArticles(stock.code).catch(() => [])] as const));
        // 公告贴在 K 线上：近 200 天的公告，按股票分组。
        const events = await readEvents(200);
        const announcements: Record<string, ChartMarker[]> = {};
        for (const event of events) {
          if (!event.title) continue;
          (announcements[event.code] ??= []).push({
            date: beijingDate(event.publishedAt),
            title: event.title,
            kind: classifyAnnouncement(event.title),
            type: "announcement",
            url: `https://static.cninfo.com.cn/finalpage/${beijingDate(event.publishedAt)}/${event.id}.PDF`,
            change: null,
            fiveDay: null,
          });
        }
        return { quotes, bars, chips, benchmark, announcements, related: Object.fromEntries(related) };
      },
      read: ({ topic, index, members }) => {
        const stock = stockByTopicSlug(topic.slug);
        if (!stock) return null;
        const data = (index ?? {}) as { quotes?: WatchlistQuoteView[]; bars?: Record<string, KLineBar[]>; chips?: Record<string, ChipDistribution | null>; benchmark?: KLineBar[]; announcements?: Record<string, ChartMarker[]>; related?: Record<string, RelatedArticle[]> };
        const quote = data.quotes?.find((entry) => entry.code === stock.code) ?? null;
        const bars = data.bars?.[stock.code] ?? [];
        if (!quote && !bars.length) return null;
        const chips = data.chips?.[stock.code] ?? null;
        const benchmark = data.benchmark ?? [];
        // 事件后 5 天相对沪深300 的表现，和看板底部的同类统计同一个口径；日线不够 5 天时没有。
        const withFiveDay = (marker: ChartMarker): ChartMarker => {
          const outcome = eventOutcomes(bars, benchmark, marker.date);
          const ret = outcome?.ret[5] ?? null;
          const excess = outcome?.excess[5] ?? null;
          return { ...marker, fiveDay: ret !== null && excess !== null ? { ret, excess } : null };
        };
        // 主题下已精选的新闻也贴上去：政策和产业催化大多不挂在某只股票名下，只能从主题成员里取。
        const news: ChartMarker[] = members.slice(0, 60).map((member) => withFiveDay({
          date: beijingDate(member.publishedAt ?? member.at),
          title: member.title,
          kind: "新闻",
          type: "news" as const,
          url: `/items/${member.id}`,
          change: eventMove(bars, member.publishedAt),
          fiveDay: null,
        }));
        const announcements = (data.announcements?.[stock.code] ?? []).map(withFiveDay);
        const markers = [...announcements, ...news];
        // 相关动态是影子模式：分数过线但还没归入主题的稿子；已在主题里的不重复列。
        const memberIds = new Set(members.slice(0, 60).map((member) => member.id));
        const related = (data.related?.[stock.code] ?? []).filter((item) => !memberIds.has(item.id));
        return { recheck: [], part: () => ({ quote, bars, markers, chips, industry: stock.industry, concepts: stock.concepts, related }) };
      },
    },
  },
});
