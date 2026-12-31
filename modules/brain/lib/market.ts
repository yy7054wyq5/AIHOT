// 判断前已收盘的同日量价快照：个股和沪深300按同一交易日对齐，用代码算好再冻结，模型和公开页用同一份。
// 缺数据或指标互相冲突时不勉强给方向；旧判断没有这份快照，公开页会把它当作无证据记录隐藏。
import { beijingAt } from "@aihot/contracts/time";
import { STALE_MS } from "./outcomes.ts";
import type { BrainMarketBar, BrainMarketSignals, BrainMarketView } from "../web/api-types.ts";

export const BENCHMARK_CODE = "000300";
/** 20 个交易日收益需要 21 根收盘价；量比和均线用最近 20 个交易日。 */
export const MARKET_WINDOW_BARS = 21;
const VOLUME_WINDOW = 20;
const RELATIVE_THRESHOLD = 0.005;
const VOLUME_EXPAND = 1.1;
const VOLUME_SHRINK = 0.9;

export interface MarketBar extends BrainMarketBar {
  turnoverRate?: number | null;
}

const closeTime = (date: string) => beijingAt(date, "15:00").getTime();

const positive = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

const volumeOf = (bar: MarketBar): number | null => (positive(bar.volumeLots) ? bar.volumeLots : null);

const avg = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

const change = (latest: number, earlier: number): number => latest / earlier - 1;

const signLabel = (value: number, threshold = RELATIVE_THRESHOLD): "positive" | "negative" | "neutral" =>
  value > threshold ? "positive" : value < -threshold ? "negative" : "neutral";

function emptySnapshot(code: string, now: Date, missing: string[]): BrainMarketView {
  return {
    version: "market-v1",
    code,
    benchmarkCode: BENCHMARK_CODE,
    asOf: null,
    generatedAt: now.toISOString(),
    dataStatus: "insufficient",
    missing,
    window: null,
    close: null,
    prevClose: null,
    dayChangePct: null,
    volumeLots: null,
    prevVolumeLots: null,
    volumeChangePct: null,
    volumeRatio5To20: null,
    ma5: null,
    ma20: null,
    stockReturn5d: null,
    benchReturn5d: null,
    excess5d: null,
    stockReturn20d: null,
    benchReturn20d: null,
    excess20d: null,
    benchClose: null,
    benchDayChangePct: null,
    signals: {
      priceTrend: null, relativeStrength5d: null, relativeStrength20d: null, volumeTrend: null, conflicts: [],
    },
    basisBars: [],
    benchBars: [],
  };
}

/** 只保留判断前已经收盘、并且个股和沪深300同一天都有的有效日线。 */
function alignedBars(stockBars: readonly MarketBar[], benchmarkBars: readonly MarketBar[], now: Date) {
  const cutoff = now.getTime();
  const stock = new Map<string, MarketBar>();
  for (const bar of stockBars) {
    if (!positive(bar.close) || closeTime(bar.date) > cutoff) continue;
    stock.set(bar.date, bar);
  }
  const bench = new Map<string, MarketBar>();
  for (const bar of benchmarkBars) {
    if (!positive(bar.close) || closeTime(bar.date) > cutoff) continue;
    bench.set(bar.date, bar);
  }
  const dates = [...stock.keys()].filter((date) => bench.has(date)).sort();
  return { stock, bench, dates };
}

export function buildMarketSnapshot(input: {
  code: string;
  stockBars: readonly MarketBar[];
  benchmarkBars: readonly MarketBar[];
  now: Date;
}): BrainMarketView {
  const { code, now } = input;
  const aligned = alignedBars(input.stockBars, input.benchmarkBars, now);
  const missing: string[] = [];
  const lastDate = aligned.dates.at(-1);
  if (!lastDate) {
    return emptySnapshot(code, now, ["没有判断前已收盘的对齐日线"]);
  }
  if (now.getTime() - closeTime(lastDate) > STALE_MS) missing.push("最近对齐日线超过14天未更新");
  if (aligned.dates.length < MARKET_WINDOW_BARS) missing.push(`判断前对齐日线不足${MARKET_WINDOW_BARS}根`);
  const windowDates = aligned.dates.slice(-MARKET_WINDOW_BARS);
  const stockWindow = windowDates.map((date) => aligned.stock.get(date)!);
  const benchWindow = windowDates.map((date) => aligned.bench.get(date)!);
  const volumeWindow = stockWindow.slice(-VOLUME_WINDOW);
  const volumes = volumeWindow.map(volumeOf);
  if (volumes.some((value) => value === null)) missing.push("近期成交量缺失或为0");
  if (missing.length) {
    return {
      ...emptySnapshot(code, now, missing),
      asOf: lastDate,
      basisBars: stockWindow.map((bar) => ({ date: bar.date, close: bar.close, volumeLots: volumeOf(bar) })),
      benchBars: benchWindow.map((bar) => ({ date: bar.date, close: bar.close, volumeLots: volumeOf(bar) })),
    };
  }

  const latest = stockWindow.at(-1)!;
  const previous = stockWindow.at(-2)!;
  const benchLatest = benchWindow.at(-1)!;
  const benchPrevious = benchWindow.at(-2)!;
  const close = latest.close;
  const prevClose = previous.close;
  const benchClose = benchLatest.close;
  const benchPrevClose = benchPrevious.close;
  const volumeLots = volumeOf(latest)!;
  const prevVolumeLots = volumeOf(previous)!;
  const dayChangePct = change(close, prevClose);
  const benchDayChangePct = change(benchClose, benchPrevClose);
  const volumeChangePct = change(volumeLots, prevVolumeLots);
  const volumeAvg5 = avg(volumes.slice(-5) as number[]);
  const volumeAvg20 = avg(volumes as number[]);
  const volumeRatio5To20 = volumeAvg20 > 0 ? volumeAvg5 / volumeAvg20 : null;
  const ma5 = avg(stockWindow.slice(-5).map((bar) => bar.close));
  const ma20 = avg(stockWindow.slice(-20).map((bar) => bar.close));
  const stockReturn5d = change(close, stockWindow.at(-6)!.close);
  const benchReturn5d = change(benchClose, benchWindow.at(-6)!.close);
  const stockReturn20d = change(close, stockWindow.at(-21)!.close);
  const benchReturn20d = change(benchClose, benchWindow.at(-21)!.close);
  const excess5d = stockReturn5d - benchReturn5d;
  const excess20d = stockReturn20d - benchReturn20d;
  const relativeStrength5d = signLabel(excess5d);
  const relativeStrength20d = signLabel(excess20d);
  const priceTrend = close > ma20 ? "above_ma20" : close < ma20 ? "below_ma20" : "at_ma20";
  const volumeTrend = volumeRatio5To20 === null
    ? null
    : volumeRatio5To20 > VOLUME_EXPAND ? "expanding" : volumeRatio5To20 < VOLUME_SHRINK ? "shrinking" : "neutral";
  const conflicts: string[] = [];
  if (relativeStrength5d !== "neutral" && relativeStrength20d !== "neutral" && relativeStrength5d !== relativeStrength20d) {
    conflicts.push("5日相对沪深300超额与20日超额方向相反");
  }
  const signals: BrainMarketSignals = { priceTrend, relativeStrength5d, relativeStrength20d, volumeTrend, conflicts };

  return {
    version: "market-v1",
    code,
    benchmarkCode: BENCHMARK_CODE,
    asOf: lastDate,
    generatedAt: now.toISOString(),
    dataStatus: "ok",
    missing: [],
    window: { start: windowDates[0]!, end: lastDate, bars: windowDates.length },
    close,
    prevClose,
    dayChangePct,
    volumeLots,
    prevVolumeLots,
    volumeChangePct,
    volumeRatio5To20,
    ma5,
    ma20,
    stockReturn5d,
    benchReturn5d,
    excess5d,
    stockReturn20d,
    benchReturn20d,
    excess20d,
    benchClose,
    benchDayChangePct,
    signals,
    basisBars: stockWindow.map((bar) => ({ date: bar.date, close: bar.close, volumeLots: volumeOf(bar) })),
    benchBars: benchWindow.map((bar) => ({ date: bar.date, close: bar.close, volumeLots: volumeOf(bar) })),
  };
}

/** 快照是否具备可核对的方向依据；缺数据、量价冲突或量价信号全部中性时不勉强给方向。 */
export function hasDirectionalEvidence(snapshot: BrainMarketView): boolean {
  if (snapshot.dataStatus !== "ok" || snapshot.signals.conflicts.length) return false;
  const relative = snapshot.signals.relativeStrength5d !== "neutral" || snapshot.signals.relativeStrength20d !== "neutral";
  const volumeMove = snapshot.signals.volumeTrend !== "neutral"
    && snapshot.dayChangePct !== null && Math.abs(snapshot.dayChangePct) >= RELATIVE_THRESHOLD;
  return relative || volumeMove;
}

/** 模型给出方向时，至少要有一条冻结量价指标同向；完全没有支持就弃权，避免沿袭旧观点或凭空给方向。 */
export function supportsDirection(direction: "bullish" | "bearish", snapshot: BrainMarketView): boolean {
  const day = snapshot.dayChangePct ?? 0;
  const volume = snapshot.volumeChangePct ?? 0;
  if (direction === "bullish") {
    return (snapshot.excess5d ?? 0) > 0 || (snapshot.excess20d ?? 0) > 0 || (day > 0 && volume > 0);
  }
  return (snapshot.excess5d ?? 0) < 0 || (snapshot.excess20d ?? 0) < 0 || (day < 0 && volume > 0);
}

/** 已实现相对强弱：5日与20日相对沪深300超额都明确且同向才展示，缺数据、中性或冲突都不展示。 */
export function realizedStrengthDirection(snapshot: BrainMarketView): "positive" | "negative" | null {
  if (snapshot.dataStatus !== "ok" || snapshot.signals.conflicts.length) return null;
  const short = snapshot.signals.relativeStrength5d;
  const medium = snapshot.signals.relativeStrength20d;
  if (short === "positive" && medium === "positive") return "positive";
  if (short === "negative" && medium === "negative") return "negative";
  return null;
}

/** 判断模型返回的文本是否是本版冻结的快照。 */
export function isMarketSnapshot(value: unknown): value is BrainMarketView {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<BrainMarketView>;
  return snapshot.version === "market-v1" && typeof snapshot.code === "string"
    && (snapshot.dataStatus === "ok" || snapshot.dataStatus === "insufficient");
}
