// 用 DeepSeek 的搜索接口补信源：按自选股和几个主题词搜最近的网页，结果走外部推送入口进精选。
// 搜索按请求计费，每次调用都走回执和预算熔断；没有配 DEEPSEEK_API_KEY 时整件事不跑。
import { addDays, beijingDate } from "@aihot/contracts/time";
import { credential } from "@aihot/backend/config";
import { ingestItems } from "@aihot/backend/ingest/items";
import { guardedFetch } from "@aihot/backend/lib/http-fetch";
import { normalizeUrl } from "@aihot/backend/lib/url";
import { assertAccepted, paidRequest } from "@aihot/backend/providers/receipts";
import { WATCHLIST } from "./watchlist.ts";

/** 搜索结果进精选用的外部信源，和 industry/sources.json 里的条目对上。 */
export const SEARCH_SOURCE_ID = "ext-deepseek-search";
const SEARCH_SOURCE_NAME = "DeepSeek 搜索";

/** 每个查询取多少条（接口支持 1–50）。 */
export const SEARCH_COUNT = 20;
/** 一次最多推进多少条，避免把本地模型的队列压满。 */
export const MAX_ITEMS_PER_RUN = 30;
/** 只收最近这么久的页面；更旧的不算新闻。 */
const FRESH_HOURS = 48;
const MAX_CONTENT_CHARS = 6000;

const THEME_QUERIES = [
  "风电 光伏 装机 政策",
  "工程机械 挖掘机 销量 出口",
  "低空经济 eVTOL 政策",
  "离岛免税 海南 文旅 消费",
  "新能源汽车 销量 价格 政策",
  "并购重组 回购 增持 监管",
];

/** 行情页、个股资料页这些不是新闻，标题或网址命中就丢掉。 */
const QUOTE_PAGE_TITLE = /行情|走势|概览|主营|经营评述|股价|个股|实时|F10|查询结果|^（上接/;
const QUOTE_PAGE_URL = /\/(?:quotes|stockcalendar|BusinessAnalysis|IndustryAnalysis|vCB_AllBulle|assortment\/stock)\b|\/stock\/ab-|\/search\?/i;

export interface SearchHit {
  title: string;
  url: string;
  publishedAt: Date;
  siteName: string | null;
  summary: string | null;
  /** 页面正文（need_content），给预筛和评分用。 */
  content: string | null;
  authority: number | null;
}

export function searchConfigured(): boolean {
  return credential("models", "DEEPSEEK_API_KEY") !== null;
}

/** 一次跑哪些查询：每只自选股一条，加上几个主题词。 */
export function searchQueries(): string[] {
  return [...WATCHLIST.map((stock) => `${stock.name} ${stock.code}`), ...THEME_QUERIES];
}

/** 解析搜索接口的 results，丢掉没有日期、没有标题和行情页。 */
export function parseSearchHits(payload: unknown): SearchHit[] {
  const results = (payload as { results?: unknown } | null | undefined)?.results;
  if (!Array.isArray(results)) return [];
  const hits: SearchHit[] = [];
  for (const raw of results) {
    const item = (raw ?? {}) as Record<string, unknown>;
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const url = typeof item.url === "string" ? item.url.trim() : "";
    const publishedAt = typeof item.date === "string" ? new Date(item.date) : null;
    if (title.length < 6 || !/^https?:\/\//.test(url) || !publishedAt || !Number.isFinite(publishedAt.getTime())) continue;
    if (QUOTE_PAGE_TITLE.test(title) || QUOTE_PAGE_URL.test(url)) continue;
    const content = typeof item.content === "string" ? item.content.trim() : "";
    const summary = typeof item.summary === "string" ? item.summary.trim() : "";
    hits.push({
      title: title.slice(0, 200),
      url,
      publishedAt,
      siteName: typeof item.site_name === "string" && item.site_name.trim() ? item.site_name.trim().slice(0, 100) : null,
      summary: summary ? summary.slice(0, 600) : null,
      content: content ? content.slice(0, MAX_CONTENT_CHARS) : null,
      authority: typeof item.authority === "number" ? item.authority : null,
    });
  }
  return hits;
}

/** 只要最近 48 小时的，按网址去重，权威高的在前，最多取 limit 条。 */
export function selectHits(hits: readonly SearchHit[], now: Date, limit = MAX_ITEMS_PER_RUN): SearchHit[] {
  const earliest = now.getTime() - FRESH_HOURS * 3600_000;
  const latest = now.getTime() + 24 * 3600_000;
  const seen = new Set<string>();
  const picked: SearchHit[] = [];
  for (const hit of hits) {
    const at = hit.publishedAt.getTime();
    if (at < earliest || at > latest) continue;
    const key = normalizeUrl(hit.url) ?? hit.url;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(hit);
  }
  picked.sort((a, b) => (b.authority ?? 0) - (a.authority ?? 0) || b.publishedAt.getTime() - a.publishedAt.getTime());
  return picked.slice(0, limit);
}

async function searchOnce(query: string, opts: { since: string; window: string }): Promise<SearchHit[]> {
  const key = credential("models", "DEEPSEEK_API_KEY");
  if (!key) throw new Error("DEEPSEEK_API_KEY is not configured");
  const base = (credential("models", "DEEPSEEK_BASE_URL") ?? "https://api.deepseek.com/v1").replace(/\/$/, "");
  const q = `${query} after:${opts.since}`;
  const receipt = await paidRequest(
    {
      service: "deepseek", model: null, purpose: "search_feed", subject: `search:${query}`,
      identity: { query: q, count: SEARCH_COUNT, window: opts.window }, requestSummary: { query: q },
    },
    async () => {
      const res = await guardedFetch(`${base}/tools/search`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query: q, count: SEARCH_COUNT, need_content: true }),
        timeoutMs: 45_000,
        maxBytes: 4 * 1024 * 1024,
      });
      const text = res.text();
      assertAccepted("deepseek", res.status, text);
      // 只留用得上的字段，正文截短：回执里存的是这份精简后的结果。
      const hits = parseSearchHits(JSON.parse(text) as unknown);
      return {
        response: {
          results: hits.map((hit) => ({
            title: hit.title, url: hit.url, date: hit.publishedAt.toISOString(), site_name: hit.siteName,
            summary: hit.summary, content: hit.content, authority: hit.authority,
          })),
        },
      };
    },
  );
  return parseSearchHits(receipt.response);
}

/** 搜一圈：每个查询各自成败，新结果按外部推送进精选。 */
export async function collectSearch(now = new Date()): Promise<{ created?: number; skipped?: string; failed?: string[] }> {
  if (!searchConfigured()) return { skipped: "no-key" };
  const day = beijingDate(now);
  const hour = new Date(now.getTime() + 8 * 3600_000).toISOString().slice(11, 13);
  const window = `${day}T${hour}`;
  const since = addDays(day, -1);
  const hits: SearchHit[] = [];
  const failed: string[] = [];
  for (const query of searchQueries()) {
    try {
      hits.push(...await searchOnce(query, { since, window }));
    } catch (error) {
      failed.push(`${query}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const picked = selectHits(hits, now);
  let created = 0;
  if (picked.length) {
    const result = await ingestItems({
      sourceId: SEARCH_SOURCE_ID,
      sourceName: SEARCH_SOURCE_NAME,
      items: picked.map((hit) => ({
        title: hit.title,
        url: hit.url,
        publishedAt: hit.publishedAt.toISOString(),
        ...(hit.siteName ? { author: hit.siteName } : {}),
        ...(hit.summary ? { excerpt: hit.summary } : {}),
        ...(hit.content ? { bodyText: hit.content } : {}),
      })),
    });
    created = result.created;
  }
  return failed.length ? { created, failed } : { created };
}
