// 判断的复盘：用判断生成之后的第一个收盘价作起点，和沪深300按同一个交易日对齐，看 D+1/D+3/D+5 的超额。
// 缺数据不算失败：还没到时间算待验证，数据缺失或停牌算缺数据，只有真的有价格才判对错。
import { beijingAt } from "@aihot/contracts/time";
import type {
  BrainCheckStatus, BrainCheckView, BrainDirection, BrainHorizon, BrainHorizonStats,
} from "../web/api-types.ts";

export const HORIZONS: readonly BrainHorizon[] = [1, 3, 5];
/** A 股 15:00 收盘；一个交易日的收盘价只有在判断生成之后才算起点。 */
export const MARKET_CLOSE = "15:00";
/** 行情超过这么久没更新，缺的数据就不再等，记为缺数据（仍不算失败）。 */
export const STALE_MS = 14 * 86_400_000;

export interface PriceBar {
  /** YYYY-MM-DD。 */
  date: string;
  close: number;
}

export interface HorizonInput {
  createdAt: Date;
  direction: Exclude<BrainDirection, "abstain">;
  horizon: BrainHorizon;
  stockBars: readonly PriceBar[];
  benchmarkBars: readonly PriceBar[];
  now: Date;
}

const closeAt = (date: string) => beijingAt(date, MARKET_CLOSE).getTime();

function result(
  horizon: BrainHorizon,
  status: BrainCheckStatus,
  base: { date: string; close: number; benchClose: number } | null,
  target: { date: string; close: number; benchClose: number } | null,
): BrainCheckView {
  const stockReturn = base && target ? target.close / base.close - 1 : null;
  const benchReturn = base && target ? target.benchClose / base.benchClose - 1 : null;
  return {
    horizon,
    status,
    baseDate: base?.date ?? null,
    targetDate: target?.date ?? null,
    baseClose: base?.close ?? null,
    targetClose: target?.close ?? null,
    benchBaseClose: base?.benchClose ?? null,
    benchTargetClose: target?.benchClose ?? null,
    stockReturn,
    benchReturn,
    excess: stockReturn === null || benchReturn === null ? null : stockReturn - benchReturn,
    evaluatedAt: null,
  };
}

/**
 * 复盘一个方向在一个期限上的结果。沪深300 的交易日作日历：
 * - 起点是判断生成之后（15:00 收盘晚于 createdAt）第一个有该股日线的交易日，不会用公告前的收盘价；
 * - D+N 取起点之后第 N 个交易日，个股和沪深300 必须是同一天；
 * - 个股当天没有日线（停牌或数据缺）记缺数据，不判错。
 */
export function evaluateHorizon(input: HorizonInput): BrainCheckView {
  const bench = input.benchmarkBars
    .filter((bar) => Number.isFinite(bar.close) && bar.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const stock = new Map(
    input.stockBars.filter((bar) => Number.isFinite(bar.close) && bar.close > 0).map((bar) => [bar.date, bar]),
  );

  const firstAfter = bench.findIndex((bar) => closeAt(bar.date) > input.createdAt.getTime());
  if (firstAfter < 0) {
    const stale = input.now.getTime() - input.createdAt.getTime() > STALE_MS;
    return result(input.horizon, stale ? "no_data" : "pending", null, null);
  }

  let baseIndex = -1;
  for (let i = firstAfter; i < bench.length; i++) {
    if (stock.has(bench[i]!.date)) {
      baseIndex = i;
      break;
    }
  }
  if (baseIndex < 0) {
    const last = bench.at(-1)!;
    const stale = input.now.getTime() - closeAt(last.date) > STALE_MS;
    return result(input.horizon, stale ? "no_data" : "pending", null, null);
  }

  const baseBench = bench[baseIndex]!;
  const baseStock = stock.get(baseBench.date)!;
  const base = { date: baseBench.date, close: baseStock.close, benchClose: baseBench.close };
  const targetIndex = baseIndex + input.horizon;
  if (targetIndex >= bench.length) {
    const last = bench.at(-1)!;
    const stale = input.now.getTime() - closeAt(last.date) > STALE_MS;
    return result(input.horizon, stale ? "no_data" : "pending", base, null);
  }

  const targetDate = bench[targetIndex]!.date;
  const targetStock = stock.get(targetDate);
  if (!targetStock) return result(input.horizon, "no_data", base, null);

  const target = { date: targetDate, close: targetStock.close, benchClose: bench[targetIndex]!.close };
  const outcome = result(input.horizon, "pending", base, target);
  const excess = outcome.excess ?? 0;
  const correct = input.direction === "bullish" ? excess > 0 : excess < 0;
  return { ...outcome, status: correct ? "correct" : "incorrect" };
}

/** 汇总各期限：只把正确和错误计入准确率，待验证与缺数据单独计数。 */
export function summarizeChecks(checks: readonly Pick<BrainCheckView, "horizon" | "status">[]): BrainHorizonStats[] {
  return HORIZONS.map((horizon) => {
    const list = checks.filter((check) => check.horizon === horizon);
    const correct = list.filter((check) => check.status === "correct").length;
    const incorrect = list.filter((check) => check.status === "incorrect").length;
    const evaluated = correct + incorrect;
    return {
      horizon,
      correct,
      incorrect,
      pending: list.filter((check) => check.status === "pending").length,
      noData: list.filter((check) => check.status === "no_data").length,
      accuracy: evaluated ? correct / evaluated : null,
    };
  });
}
