// 日线：腾讯的公开 K 线接口（个股取前复权，指数取不复权），自选股和沪深300 各存一份，
// 用来算公告事件后的表现。只做统计，不给买卖结论。
import { sql } from "@aihot/backend/db";

/** 基准：沪深300。个股跑赢它才算“超额”。 */
export const BENCHMARK = { code: "000300", symbol: "sh000300", name: "沪深300" } as const;

const ENDPOINT = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  Referer: "https://gu.qq.com/",
  Accept: "*/*",
};

export interface DailyBar {
  /** YYYY-MM-DD。 */
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  /** 成交量，手。 */
  volumeLots: number | null;
}

export function dailyRequestUrl(symbol: string, limit = 250): string {
  return `${ENDPOINT}?param=${symbol},day,,,${limit},qfq`;
}

function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value !== "" && value !== "-") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** 每一行：日期,开,收,高,低,量(手)。个股在 qfqday 里，指数在 day 里。 */
export function parseDaily(payload: unknown, symbol: string): DailyBar[] {
  const node = (payload as { data?: Record<string, { qfqday?: unknown; day?: unknown }> } | null | undefined)?.data?.[symbol];
  const rows = Array.isArray(node?.qfqday) ? node!.qfqday : Array.isArray(node?.day) ? node!.day : [];
  const bars: DailyBar[] = [];
  for (const row of rows as unknown[]) {
    if (!Array.isArray(row)) continue;
    const [date, open, close, high, low, volume] = row as unknown[];
    const value = num(close);
    if (typeof date !== "string" || value === null) continue;
    bars.push({ date, open: num(open), high: num(high), low: num(low), close: value, volumeLots: num(volume) });
  }
  return bars;
}

export async function fetchDaily(symbol: string, limit = 250): Promise<DailyBar[]> {
  const res = await fetch(dailyRequestUrl(symbol, limit), { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`tencent kline ${symbol} HTTP ${res.status}`);
  const bars = parseDaily(await res.json(), symbol);
  if (!bars.length) throw new Error(`tencent kline ${symbol} returned no rows`);
  return bars;
}

/** 一年的日线一次写进去：逐条插入的话每条都要等一次落盘，250 根要好几分钟。 */
export async function saveDaily(code: string, bars: readonly DailyBar[]): Promise<void> {
  if (!bars.length) return;
  const rows = bars.map((bar) => ({
    code, trade_date: bar.date, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume_lots: bar.volumeLots,
  }));
  await sql`
    INSERT INTO watchlist_daily ${sql(rows, "code", "trade_date", "open", "high", "low", "close", "volume_lots")}
    ON CONFLICT (code, trade_date) DO UPDATE SET open = excluded.open, high = excluded.high,
      low = excluded.low, close = excluded.close, volume_lots = excluded.volume_lots`;
}

export async function readDaily(code: string, days = 800): Promise<DailyBar[]> {
  const rows = await sql<{ trade_date: string; open: number | null; high: number | null; low: number | null; close: number; volume_lots: number | null }[]>`
    SELECT to_char(trade_date, 'YYYY-MM-DD') AS trade_date, open, high, low, close, volume_lots
    FROM watchlist_daily WHERE code = ${code} AND trade_date >= current_date - ${days}::int
    ORDER BY trade_date`;
  return rows.map((row) => ({ date: row.trade_date, open: row.open, high: row.high, low: row.low, close: row.close, volumeLots: row.volume_lots }));
}

/** 最近 limit 根日线，按时间正序。K 线图和主题页要的是根数，不是日历天数。 */
export async function readRecentDaily(code: string, limit = 130): Promise<DailyBar[]> {
  const rows = await sql<{ trade_date: string; open: number | null; high: number | null; low: number | null; close: number; volume_lots: number | null }[]>`
    SELECT * FROM (
      SELECT to_char(trade_date, 'YYYY-MM-DD') AS trade_date, open, high, low, close, volume_lots
      FROM watchlist_daily WHERE code = ${code} ORDER BY trade_date DESC LIMIT ${limit}
    ) recent ORDER BY trade_date`;
  return rows.map((row) => ({ date: row.trade_date, open: row.open, high: row.high, low: row.low, close: row.close, volumeLots: row.volume_lots }));
}
