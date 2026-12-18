// 个股相关度的向量计算：余弦只看方向，长度不齐的两条向量不算相似。
import assert from "node:assert/strict";
import { test } from "node:test";
import { cosine, profileText } from "../lib/relevance.ts";
import { WATCHLIST } from "../lib/watchlist.ts";

test("cosine compares direction and ignores vector length", () => {
  assert.ok(Math.abs(cosine([1, 2, 3], [2, 4, 6]) - 1) < 1e-9);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([1, 0], [1, 0, 0]), 0);
  assert.equal(cosine([], []), 0);
});

test("stock profiles carry name, code, industry and concepts", () => {
  const stock = WATCHLIST.find((item) => item.code === "001289")!;
  const text = profileText(stock);
  assert.ok(text.includes("龙源电力") && text.includes("001289"));
  assert.ok(text.includes(stock.industry) && text.includes(stock.concepts[0]!));
});
