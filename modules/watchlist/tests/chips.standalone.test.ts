// 筹码分布：按换手率衰减旧筹码，新筹码落在当日价格区间；没有换手率或样本不够时不画。
import assert from "node:assert/strict";
import { test } from "node:test";
import { chipDistribution } from "../lib/chips.ts";
import type { DailyBar } from "../lib/daily.ts";

function bar(date: string, close: number, turnoverRate: number | null, range = 0): DailyBar {
  return { date, open: close, high: close + range, low: close - range, close, volumeLots: 1000, turnoverRate };
}

function flat(count: number, close: number, turnoverRate: number | null, startDay = 1): DailyBar[] {
  return Array.from({ length: count }, (_, index) => {
    const day = String(startDay + index).padStart(2, "0");
    return bar(`2026-01-${day}`, close, turnoverRate);
  });
}

test("a full turnover day wipes older chips and puts them at that day's price", () => {
  const bars = [...flat(19, 10, 1), bar("2026-01-20", 20, 100)];
  const chips = chipDistribution(bars);
  assert.ok(chips);
  assert.equal(chips!.date, "2026-01-20");
  assert.ok(chips!.avgCost > 19.5 && chips!.avgCost <= 20);
  assert.equal(chips!.profitRatio, 1);
  assert.ok(Math.abs(chips!.buckets.reduce((sum, bucket) => sum + bucket.weight, 0) - 1) < 1e-9);
});

test("partial turnover keeps a matching part of the older chips", () => {
  const full = chipDistribution([...flat(19, 10, 5), bar("2026-01-20", 20, 100)])!;
  const half = chipDistribution([...flat(19, 10, 5), bar("2026-01-20", 20, 50)])!;
  assert.ok(half.avgCost < full.avgCost - 2);
  assert.ok(half.avgCost > 10);
});

test("profit ratio counts chips whose cost is below the latest close", () => {
  const chips = chipDistribution([...flat(19, 20, 2), bar("2026-01-20", 10, 5)])!;
  assert.ok(chips.profitRatio < 0.2);
  assert.ok(chips.cost90 && chips.cost90.low <= chips.avgCost && chips.avgCost <= chips.cost90.high);
  const above = chipDistribution([...flat(19, 10, 2), bar("2026-01-20", 20, 5)])!;
  assert.equal(above.profitRatio, 1);
});

test("no turnover history or too few bars means no distribution", () => {
  assert.equal(chipDistribution(flat(30, 10, null)), null);
  assert.equal(chipDistribution(flat(5, 10, 2)), null);
  assert.equal(chipDistribution([]), null);
});

test("only the lookback window is used", () => {
  const old = flat(30, 10, 2, 1).map((item) => ({ ...item, high: 11, low: 9 }));
  const recent = Array.from({ length: 30 }, (_, index) => bar(`2026-02-${String(index + 1).padStart(2, "0")}`, 20, 2, 1));
  const chips = chipDistribution([...old, ...recent], 30)!;
  assert.ok(chips.avgCost > 18.5 && chips.avgCost <= 21);
});
