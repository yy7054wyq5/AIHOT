// 自选股的行情快照：东方财富的公开行情接口（不需要 key），一次请求拿回全部自选股。
// 抓的是“现在”的价格，所以只在交易时段抓；盘前盘后抓到的会是上一个交易日的收盘价，这里不抓。
import { beijingDate, beijingTime, weekdayEn } from "@aihot/contracts/time";
import { WATCHLIST, type WatchStock } from "./watchlist.ts";

/** 行情字段：最新价、涨跌幅、涨跌额、成交量（手）、成交额（元）、换手率、量比、代码、名称、最高、最低、今开、昨收、行情时间。 */
const FIELDS = "f2,f3,f4,f5,f6,f8,f10,f12,f14,f15,f16,f17,f18,f124";
const QUOTE_ENDPOINT = "https://push2.eastmoney.com/api/qt/ulist.np/get";
const USER_AGENT = "Mozilla/5.0 (compatible; aihot-watchlist)";

export interface Quote {
  code: string;
  name: string;
  price: number | null;
  /** 涨跌幅，百分数，2.35 表示 +2.35%。 */
  changePct: number | null;
  /** 涨跌额，元。 */
  changeAmount: number | null;
  /** 成交量，手。 */
  volumeLots: number | null;
  /** 成交额，元。 */
  turnover: number | null;
  /** 换手率，百分数。 */
  turnoverRate: number | null;
  /** 量比。 */
  volumeRatio: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  dayOpen: number | null;
  /** 昨收，用来算涨跌幅。 */
  prevClose: number | null;
  /** 行情自己的时间；休市时是上一个交易日。 */
  quotedAt: Date;
}

/** 接口把停牌、缺数据的字段写成 "-"，有时也会给字符串；这些都当没有。 */
function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value !== "" && value !== "-") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function quoteRequestUrl(stocks: readonly WatchStock[] = WATCHLIST): string {
  const params = new URLSearchParams({ secids: stocks.map((stock) => stock.secid).join(","), fields: FIELDS, fltt: "2", invt: "2" });
  return `${QUOTE_ENDPOINT}?${params}`;
}

/**
 * 接口的行情时间（f124，秒）在最近一周内才可信：休市时它停在最后一个交易日，
 * 那样我们知道手里的是收盘价，也不会把旧价格当成刚抓到的。
 */
function quoteTime(seconds: number | null, now: number): Date {
  const at = seconds === null ? 0 : seconds * 1000;
  return at >= now - 7 * 86_400_000 && at <= now + 60_000 ? new Date(at) : new Date(now);
}

export function parseQuotes(payload: unknown, now = Date.now()): Quote[] {
  const rows = (payload as { data?: { diff?: unknown } } | null | undefined)?.data?.diff;
  if (!Array.isArray(rows)) return [];
  const quotes: Quote[] = [];
  for (const row of rows) {
    const fields = (row ?? {}) as Record<string, unknown>;
    const code = typeof fields.f12 === "string" ? fields.f12 : "";
    if (!code) continue;
    quotes.push({
      code,
      name: typeof fields.f14 === "string" && fields.f14 ? fields.f14 : code,
      price: num(fields.f2),
      changePct: num(fields.f3),
      changeAmount: num(fields.f4),
      volumeLots: num(fields.f5),
      turnover: num(fields.f6),
      turnoverRate: num(fields.f8),
      volumeRatio: num(fields.f10),
      dayHigh: num(fields.f15),
      dayLow: num(fields.f16),
      dayOpen: num(fields.f17),
      prevClose: num(fields.f18),
      quotedAt: quoteTime(num(fields.f124), now),
    });
  }
  return quotes;
}

/** 交易时段的分钟数（北京时间）：早盘含集合竞价 9:15 到 11:35，午盘 12:55 到 15:05，收盘价在 15:05 前抓得到。 */
export function inTradingHours(now = Date.now()): boolean {
  const weekday = weekdayEn(beijingDate(now));
  if (weekday === "Saturday" || weekday === "Sunday") return false;
  const [hour, minute] = beijingTime(now).split(":").map(Number);
  const minutes = (hour ?? 0) * 60 + (minute ?? 0);
  return (minutes >= 9 * 60 + 15 && minutes <= 11 * 60 + 35) || (minutes >= 12 * 60 + 55 && minutes <= 15 * 60 + 5);
}

/** 抓一次行情。接口挂了就抛错：定时任务会记下失败，下一个五分钟再试，不要把旧价格写成新快照。 */
export async function fetchQuotes(stocks: readonly WatchStock[] = WATCHLIST, now = Date.now()): Promise<{ quotes: Quote[]; fetchedAt: Date }> {
  const res = await fetch(quoteRequestUrl(stocks), { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`eastmoney quotes HTTP ${res.status}`);
  const quotes = parseQuotes(await res.json(), now);
  if (!quotes.length) throw new Error("eastmoney quotes returned no rows");
  return { quotes, fetchedAt: new Date(now) };
}
