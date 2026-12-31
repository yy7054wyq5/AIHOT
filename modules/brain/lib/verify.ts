// 自动复盘：判断写完之后，用后续日线和沪深300对齐验证 D+1/D+3/D+5。起点严格在判断生成之后，
// 不使用公告前收盘价；缺数据记为缺数据或待验证，不算失败。
import { HORIZONS, evaluateHorizon } from "./outcomes.ts";
import type { BrainStock } from "./profile.ts";
import { readDailyCloses, readDirectionalJudgments, saveBrainCheck } from "./store.ts";

/** 和自选股模块用的同一只基准指数（沪深300）。 */
export const BENCHMARK_CODE = "000300";

export async function verifyBrainJudgments(
  stocks: readonly BrainStock[],
  now = new Date(),
): Promise<{ judgments: number; checks: number }> {
  const codes = stocks.map((stock) => stock.code);
  if (!codes.length) return { judgments: 0, checks: 0 };
  const judgments = await readDirectionalJudgments(codes);
  if (!judgments.length) return { judgments: 0, checks: 0 };
  const bars = await readDailyCloses([BENCHMARK_CODE, ...codes]);
  const benchmark = bars.get(BENCHMARK_CODE) ?? [];
  let checks = 0;
  for (const judgment of judgments) {
    const stockBars = bars.get(judgment.code) ?? [];
    for (const horizon of HORIZONS) {
      const outcome = evaluateHorizon({
        createdAt: judgment.createdAt,
        direction: judgment.direction,
        horizon,
        stockBars,
        benchmarkBars: benchmark,
        now,
      });
      await saveBrainCheck(judgment.id, outcome, now);
      checks++;
    }
  }
  return { judgments: judgments.length, checks };
}
