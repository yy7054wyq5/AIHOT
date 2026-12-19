// 模块自己的两张表：每只自选股只留最新一份行情快照，以及已经处理过的公告编号（不重复推送给精选）。
import { sql } from "@aihot/backend/db";
import type { Quote } from "./quotes.ts";

export interface StoredQuote extends Quote {
  /** 这份快照写进库的时间。 */
  savedAt: Date;
}

interface QuoteRow {
  code: string;
  name: string;
  price: number | null;
  change_pct: number | null;
  change_amount: number | null;
  volume_lots: number | null;
  turnover: number | null;
  turnover_rate: number | null;
  volume_ratio: number | null;
  day_high: number | null;
  day_low: number | null;
  day_open: number | null;
  prev_close: number | null;
  quoted_at: Date;
  saved_at: Date;
}

export async function saveQuotes(quotes: readonly Quote[], savedAt = new Date()): Promise<void> {
  for (const quote of quotes) {
    await sql`
      INSERT INTO watchlist_quotes (code, name, price, change_pct, change_amount, volume_lots, turnover, turnover_rate,
        volume_ratio, day_high, day_low, day_open, prev_close, quoted_at, saved_at)
      VALUES (${quote.code}, ${quote.name}, ${quote.price}, ${quote.changePct}, ${quote.changeAmount}, ${quote.volumeLots},
        ${quote.turnover}, ${quote.turnoverRate}, ${quote.volumeRatio}, ${quote.dayHigh}, ${quote.dayLow}, ${quote.dayOpen},
        ${quote.prevClose}, ${quote.quotedAt}, ${savedAt})
      ON CONFLICT (code) DO UPDATE SET name = excluded.name, price = excluded.price, change_pct = excluded.change_pct,
        change_amount = excluded.change_amount, volume_lots = excluded.volume_lots, turnover = excluded.turnover,
        turnover_rate = excluded.turnover_rate, volume_ratio = excluded.volume_ratio, day_high = excluded.day_high,
        day_low = excluded.day_low, day_open = excluded.day_open, prev_close = excluded.prev_close,
        quoted_at = excluded.quoted_at, saved_at = excluded.saved_at`;
  }
}

export async function readQuotes(): Promise<StoredQuote[]> {
  const rows = await sql<QuoteRow[]>`
    SELECT code, name, price, change_pct, change_amount, volume_lots, turnover, turnover_rate, volume_ratio,
      day_high, day_low, day_open, prev_close, quoted_at, saved_at
    FROM watchlist_quotes`;
  return rows.map((row) => ({
    code: row.code,
    name: row.name,
    price: row.price,
    changePct: row.change_pct,
    changeAmount: row.change_amount,
    volumeLots: row.volume_lots,
    turnover: row.turnover,
    turnoverRate: row.turnover_rate,
    volumeRatio: row.volume_ratio,
    dayHigh: row.day_high,
    dayLow: row.day_low,
    dayOpen: row.day_open,
    prevClose: row.prev_close,
    quotedAt: row.quoted_at,
    savedAt: row.saved_at,
  }));
}

/** 这些公告编号里，哪些已经处理过了。 */
export async function seenAnnouncements(code: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await sql<{ announcement_id: string }[]>`
    SELECT announcement_id FROM watchlist_announcements WHERE code = ${code} AND announcement_id IN ${sql(ids)}`;
  return new Set(rows.map((row) => row.announcement_id));
}

/** 记住这条公告已经处理过；返回 true 表示这次是新记下的。推进精选成功以后才记，失败了下一轮还会再推。 */
export async function markAnnouncementSeen(code: string, announcementId: string, publishedAt: Date, title: string): Promise<boolean> {
  const rows = await sql`
    INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${code}, ${announcementId}, ${publishedAt}, ${title})
    ON CONFLICT DO NOTHING
    RETURNING announcement_id`;
  return rows.length > 0;
}

export interface WatchEvent {
  id: string;
  code: string;
  /** 公告标题；老数据没有标题时是空字符串。 */
  title: string;
  publishedAt: Date;
  /** 回购/增持公告的规模（metrics.ts 解析后存在这张表上）；还没解析或不是这一类时是 null。 */
  metrics: { amountYuan: number | null; ratioPct: number | null } | null;
}

/** 一段时间里的公告事件，新的在前。事件研究用它当“事件日”。 */
export async function readEvents(days = 800): Promise<WatchEvent[]> {
  const rows = await sql<{ announcement_id: string; code: string; title: string | null; published_at: Date; metrics: { amountYuan?: unknown; ratioPct?: unknown } | null }[]>`
    SELECT announcement_id, code, title, published_at, metrics FROM watchlist_announcements
    WHERE published_at >= now() - (${days}::int * INTERVAL '1 day')
    ORDER BY published_at DESC`;
  return rows.map((row) => ({
    id: row.announcement_id,
    code: row.code,
    title: row.title ?? "",
    publishedAt: row.published_at,
    metrics: row.metrics ? {
      amountYuan: typeof row.metrics.amountYuan === "number" ? row.metrics.amountYuan : null,
      ratioPct: typeof row.metrics.ratioPct === "number" ? row.metrics.ratioPct : null,
    } : null,
  }));
}

/** 一个月前的公告编号不必再留着判重。 */
export async function pruneAnnouncements(days = 60): Promise<void> {
  await sql`DELETE FROM watchlist_announcements WHERE seen_at < now() - (${days}::int * INTERVAL '1 day')`;
}
