// 回购规模解析：金额上限、占总股本比例和分档。
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMetrics, sizeTier } from "../lib/metrics.ts";

test("a buyback plan yields its amount ceiling and share ratio", () => {
  const m = parseMetrics("本次回购资金总额不超过人民币 60,000 万元（含），不低于人民币 30,000 万元（含）。按回购价格上限测算，预计回购股份约占总股本的 0.5% 至 1.2%。");
  assert.equal(m.amountYuan, 6e8);
  assert.equal(m.ratioPct, 1.2);
  assert.equal(parseMetrics("公司拟以自有资金回购股份，回购金额不超过 3 亿元，用于注销。").amountYuan, 3e8);
  assert.deepEqual(parseMetrics("没有数字的公告"), { amountYuan: null, ratioPct: null });
});

test("size tiers come from the share ratio", () => {
  assert.equal(sizeTier(2.5), "大");
  assert.equal(sizeTier(1), "中");
  assert.equal(sizeTier(0.2), "小");
  assert.equal(sizeTier(null), "未知");
});
