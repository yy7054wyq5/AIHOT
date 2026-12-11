// 每条公告配一句“同类公告之后 5 天平均涨跌”：只描述历史，不预测，也不构成投资建议。
// 同类先看同一只股票（样本够就算），不够再看全部自选股；都不够就老实说样本不足。
import type { AnnouncementWithHistory, HistoryNote, WatchlistAnnouncementsResponse } from "../web/api-types.ts";
import { BENCHMARK, readDaily } from "./daily.ts";
import { classifyAnnouncement, eventOutcomes, summarize, type EventKind } from "./stats.ts";
import { readEvents } from "./store.ts";
import { WATCHLIST, stockByCode } from "./watchlist.ts";

export type { AnnouncementWithHistory, HistoryNote, WatchlistAnnouncementsResponse };

/** 一条历史事件：某只股票某一天（同一天多条算一天）某类公告之后的 D+5 超额。 */
interface Outcome {
  code: string;
  date: string;
  kind: EventKind;
  excess5: number | null;
  titles: string;
}

const CACHE_MS = 5 * 60_000;
const SAME_MIN = 5;
const COHORT_MIN = 10;

/** 每条公告配同类样本：先排除它自己那一天，免得拿自己验证自己。 */
function noteFor(event: Outcome, outcomes: readonly Outcome[]): HistoryNote {
  const usable = (list: readonly Outcome[]) => summarize(list.map((item) => item.excess5).filter((value): value is number => value !== null));
  const same = usable(outcomes.filter((item) => item.code === event.code && item.kind === event.kind && item.date !== event.date));
  if (same && same.n >= SAME_MIN) return { stats: same, scope: "same" };
  const cohort = usable(outcomes.filter((item) => item.kind === event.kind && item.date !== event.date));
  if (cohort && cohort.n >= COHORT_MIN) return { stats: cohort, scope: "cohort" };
  return { stats: null, scope: null };
}

async function compute(limitPerStock: number): Promise<AnnouncementWithHistory[]> {
  const benchmark = await readDaily(BENCHMARK.code);
  const events = await readEvents(1100);
  const outcomes: Outcome[] = [];
  for (const stock of WATCHLIST) {
    const bars = await readDaily(stock.code);
    // 一天只算一个事件：同一天的多条公告走同一段价格。
    const byDay = new Map<string, string[]>();
    for (const event of events) {
      if (event.code !== stock.code || !event.title) continue;
      const day = event.publishedAt.toISOString().slice(0, 10);
      byDay.set(day, [...(byDay.get(day) ?? []), event.title]);
    }
    for (const [day, titles] of byDay) {
      const outcome = eventOutcomes(bars, benchmark, day);
      if (!outcome) continue;
      outcomes.push({ code: stock.code, date: day, kind: classifyAnnouncement(titles.join("；")), excess5: outcome.excess[5], titles: titles.join("；") });
    }
  }

  const out: AnnouncementWithHistory[] = [];
  for (const stock of WATCHLIST) {
    // 每天取一条公告做代表：同一天的多条走同一段价格，展示多条只会重复同一句统计。
    const fresh = events.filter((event) => event.code === stock.code && event.title);
    const byDay = new Map<string, (typeof fresh)[number]>();
    for (const event of fresh) {
      const day = event.publishedAt.toISOString().slice(0, 10);
      if (!byDay.has(day)) byDay.set(day, event);
    }
    const days = [...byDay.keys()].sort((a, b) => b.localeCompare(a)).slice(0, limitPerStock);
    for (const day of days) {
      const event = byDay.get(day)!;
      const outcome = outcomes.find((item) => item.code === stock.code && item.date === day);
      const kind = outcome?.kind ?? classifyAnnouncement(event.title);
      out.push({
        id: `${stock.code}-${event.id}`,
        title: event.title,
        publishedAt: event.publishedAt.toISOString(),
        kind,
        note: outcome ? noteFor(outcome, outcomes) : { stats: null, scope: null },
      });
    }
  }
  return out;
}

let cache: { at: number; limit: number; data: AnnouncementWithHistory[] } | null = null;

/** 最近几条公告及同类表现，算一次缓存五分钟：四只股票两年多的日线加公告，算一遍要一会儿。 */
export async function recentAnnouncementHistory(limitPerStock = 3): Promise<WatchlistAnnouncementsResponse> {
  const now = Date.now();
  if (!cache || cache.limit !== limitPerStock || now - cache.at > CACHE_MS) {
    cache = { at: now, limit: limitPerStock, data: await compute(limitPerStock) };
  }
  const stocks = WATCHLIST.map((stock) => ({
    code: stock.code,
    name: stockByCode(stock.code)?.name ?? stock.code,
    announcements: cache!.data.filter((item) => item.id.startsWith(`${stock.code}-`)),
  }));
  return { stocks, generatedAt: new Date(now).toISOString() };
}
