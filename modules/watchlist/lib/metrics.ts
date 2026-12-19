// 回购/增持公告的规模：从公告正文里取金额和占总股本比例，算“规模档”（大/中/小），
// 分档统计用。数值存在 watchlist_announcements.metrics 里，每条只解析一次。
import { sql } from "@aihot/backend/db";
import { beijingDate } from "@aihot/contracts/time";
import { announcementText } from "./announcements.ts";
import { WATCHLIST } from "./watchlist.ts";

export interface AnnouncementMetrics {
  /** 公告里的金额上限（元）。 */
  amountYuan: number | null;
  /** 占总股本比例（百分数，2.5 表示 2.5%）；公告只给金额时为空，统计时用金额÷市值补。 */
  ratioPct: number | null;
}

export const BUYBACK_KINDS = new Set(["股权激励", "回购注销", "回购增持"]);
/** 占总股本比例的分档阈值：≥ 大，≥ 中，其余 小。 */
export const SIZE_LARGE_PCT = 2;
export const SIZE_MEDIUM_PCT = 0.5;
export type SizeTier = "大" | "中" | "小" | "未知";

function toYuan(value: string, unit: string): number {
  const n = Number(value.replace(/,/g, ""));
  return unit === "亿" ? n * 1e8 : n * 1e4;
}

export function parseMetrics(text: string): AnnouncementMetrics {
  const clean = text.replace(/\s+/g, " ");
  let amountYuan: number | null = null;
  const amount = /(?:回购|增持)[^。；]{0,60}?(?:不超过|不高于|上限(?:为)?)\s*(?:人民币)?\s*([\d,]+(?:\.\d+)?)\s*(亿|万)元/.exec(clean)
    ?? /(?:回购|增持)[^。；]{0,60}?([\d,]+(?:\.\d+)?)\s*(亿|万)元/.exec(clean);
  if (amount) amountYuan = toYuan(amount[1]!, amount[2]!);
  let ratioPct: number | null = null;
  for (const match of clean.matchAll(/占(?:公司)?总股本(?:的)?(?:比例)?[^。；]{0,30}?([\d.]+)\s*%(?:\s*[~～—\-至]\s*([\d.]+)\s*%)?/g)) {
    const value = Number(match[2] ?? match[1]);
    if (Number.isFinite(value)) ratioPct = Math.max(ratioPct ?? 0, value);
  }
  return { amountYuan, ratioPct };
}

export function sizeTier(ratioPct: number | null): SizeTier {
  if (ratioPct === null) return "未知";
  if (ratioPct >= SIZE_LARGE_PCT) return "大";
  if (ratioPct >= SIZE_MEDIUM_PCT) return "中";
  return "小";
}

/** 还没解析过的公告补上 metrics：优先用库里的正文，没有再抓公告 PDF。返回这次新解析的条数。 */
export async function ensureMetrics(events: ReadonlyArray<{ id: string; code: string; title: string; publishedAt: Date }>): Promise<number> {
  const need = events.filter((event) => /回购|增持|注销/.test(event.title));
  if (!need.length) return 0;
  const rows = await sql<{ code: string; announcement_id: string; metrics: unknown }[]>`
    SELECT code, announcement_id, metrics FROM watchlist_announcements
    WHERE announcement_id = ANY(${need.map((event) => event.id)}::text[])`;
  const done = new Set(rows.filter((row) => row.metrics !== null).map((row) => `${row.code}:${row.announcement_id}`));
  let fetched = 0;
  for (const event of need) {
    if (done.has(`${event.code}:${event.id}`)) continue;
    const [article] = await sql<{ body_text: string | null }[]>`
      SELECT body_text FROM articles WHERE url LIKE ${`%${event.id}%`} AND body_text IS NOT NULL
      ORDER BY length(body_text) DESC LIMIT 1`;
    const body = article?.body_text ?? await announcementText(`https://static.cninfo.com.cn/finalpage/${beijingDate(event.publishedAt)}/${event.id}.PDF`);
    const metrics = parseMetrics(body ?? "");
    await sql`UPDATE watchlist_announcements SET metrics = ${sql.json(metrics as never)} WHERE code = ${event.code} AND announcement_id = ${event.id}`;
    fetched += 1;
  }
  return fetched;
}

/** 六只股票的总股本（东财行情接口），用来把“只给了金额”的回购折算成占总股本比例。取不到就跳过。 */
export async function fetchTotalShares(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const stock of WATCHLIST) {
    try {
      const res = await fetch(`https://push2.eastmoney.com/api/qt/stock/get?secid=${stock.secid}&fields=f84`, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; aihot-watchlist)" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: { f84?: unknown } };
      const shares = Number(json.data?.f84);
      if (Number.isFinite(shares) && shares > 0) out[stock.code] = shares;
    } catch {
      // 取不到市值就不折算，这一条算未知档
    }
  }
  return out;
}
