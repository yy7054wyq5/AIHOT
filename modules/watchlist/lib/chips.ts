// 主题页右侧的筹码分布：按换手率逐日衰减旧筹码，再把当日成交量按三角分布铺到当日价格区间，
// 从最近 750 根日线（约三年）滚动算到最新一天。只描述成本分布，不预测，也不构成投资建议。
import type { ChipBucket, ChipDistribution } from "../web/api-types.ts";
import type { DailyBar } from "./daily.ts";

export const CHIP_LOOKBACK = 750;
const BUCKETS = 300;
/** 少于这么多根带换手率的日线算不出有意义的分布，宁可不显示。 */
const MIN_BARS = 20;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** 三角分布的概率密度，峰值在 avg，支撑是 [low, high]。 */
function triangular(price: number, low: number, high: number, avg: number): number {
  const span = high - low;
  if (span <= 0) return 0;
  if (avg <= low) return (2 * (high - price)) / (span * span);
  if (avg >= high) return (2 * (price - low)) / (span * span);
  if (price < avg) return (2 * (price - low)) / (span * (avg - low));
  return (2 * (high - price)) / (span * (high - avg));
}

/**
 * 从日线算最新一天的筹码分布；没有换手率或样本不够时返回 null，页面上就不画。
 * 每一天：旧筹码 ×（1 − 换手率），新筹码按当日高低价区间的三角分布加入，峰值取当日均价。
 */
export function chipDistribution(bars: readonly DailyBar[], lookback = CHIP_LOOKBACK): ChipDistribution | null {
  const recent = bars.slice(-lookback).filter((bar) => bar.turnoverRate !== null && Number.isFinite(bar.turnoverRate));
  if (recent.length < MIN_BARS) return null;

  let min = Infinity;
  let max = -Infinity;
  for (const bar of recent) {
    const low = bar.low ?? Math.min(bar.open ?? bar.close, bar.close);
    const high = bar.high ?? Math.max(bar.open ?? bar.close, bar.close);
    min = Math.min(min, low);
    max = Math.max(max, high);
  }
  if (!(max > min)) return null;
  const width = max - min;
  const step = width / BUCKETS;
  const prices = Array.from({ length: BUCKETS }, (_, index) => min + (index + 0.5) * step);
  const chips = new Array<number>(BUCKETS).fill(0);

  for (const bar of recent) {
    const turnover = clamp01((bar.turnoverRate ?? 0) / 100);
    if (turnover > 0) for (let i = 0; i < BUCKETS; i++) chips[i]! *= 1 - turnover;

    const close = bar.close;
    const low = bar.low ?? Math.min(bar.open ?? close, close);
    const high = bar.high ?? Math.max(bar.open ?? close, close);
    const spanLow = Math.min(low, high);
    const spanHigh = Math.max(low, high);
    if (turnover <= 0 || !(spanHigh > 0)) continue;
    const avg = ((bar.open ?? close) + (bar.high ?? close) + (bar.low ?? close) + close) / 4;

    const first = Math.max(0, Math.floor((spanLow - min) / step));
    const last = Math.min(BUCKETS - 1, Math.floor((spanHigh - min) / step));
    const raw: Array<[number, number]> = [];
    let sum = 0;
    for (let i = first; i <= last; i++) {
      if (prices[i]! < spanLow || prices[i]! > spanHigh) continue;
      const density = spanHigh === spanLow ? 1 : triangular(prices[i]!, spanLow, spanHigh, avg);
      raw.push([i, density]);
      sum += density;
    }
    if (sum > 0) {
      for (const [index, density] of raw) chips[index]! += (density / sum) * turnover;
    } else {
      const nearest = Math.min(BUCKETS - 1, Math.max(0, Math.floor(((avg || close) - min) / step)));
      chips[nearest]! += turnover;
    }
  }

  const total = chips.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return null;

  const lastClose = recent.at(-1)!.close;
  let avgCost = 0;
  let profit = 0;
  for (let i = 0; i < BUCKETS; i++) {
    const weight = chips[i]! / total;
    avgCost += prices[i]! * weight;
    if (prices[i]! <= lastClose) profit += weight;
  }

  // 90% 成本区间：按价位从低到高累计，去掉两端各 5% 的筹码。
  let cumulative = 0;
  let low90: number | null = null;
  let high90: number | null = null;
  for (let i = 0; i < BUCKETS; i++) {
    cumulative += chips[i]! / total;
    if (low90 === null && cumulative >= 0.05) low90 = prices[i]!;
    if (high90 === null && cumulative >= 0.95) high90 = prices[i]!;
  }

  const buckets: ChipBucket[] = prices.map((price, i) => ({
    price: Math.round(price * 1000) / 1000,
    weight: Math.round((chips[i]! / total) * 1e5) / 1e5,
  }));
  return {
    date: recent.at(-1)!.date,
    buckets,
    avgCost,
    profitRatio: clamp01(profit),
    cost90: low90 !== null && high90 !== null ? { low: low90, high: high90 } : null,
  };
}
