// 复盘口径：起点严格在判断生成之后，D+1/D+3/D+5 和沪深300对齐，缺数据不算失败。
import assert from "node:assert/strict";
import { test } from "node:test";
import { beijingAt } from "@aihot/contracts/time";
import { evaluateHorizon, summarizeChecks, type PriceBar } from "../lib/outcomes.ts";

const stock: PriceBar[] = [
  { date: "2026-12-17", close: 10 },
  { date: "2026-12-18", close: 11 },
  { date: "2026-12-21", close: 12 },
  { date: "2026-12-22", close: 12.6 },
  { date: "2026-12-23", close: 13 },
  { date: "2026-12-24", close: 13.5 },
  { date: "2026-12-25", close: 14 },
  { date: "2026-12-28", close: 15 },
];
const benchmark: PriceBar[] = [
  { date: "2026-12-17", close: 100 },
  { date: "2026-12-18", close: 101 },
  { date: "2026-12-21", close: 102 },
  { date: "2026-12-22", close: 103 },
  { date: "2026-12-23", close: 103.5 },
  { date: "2026-12-24", close: 104 },
  { date: "2026-12-25", close: 104.5 },
  { date: "2026-12-28", close: 105 },
];

test("base is the first close strictly after the judgment, never the pre-announcement close", () => {
  const outcome = evaluateHorizon({
    createdAt: beijingAt("2026-12-18", "20:00"),
    direction: "bullish",
    horizon: 1,
    stockBars: stock,
    benchmarkBars: benchmark,
    now: beijingAt("2026-12-22", "16:00"),
  });
  assert.equal(outcome.baseDate, "2026-12-21", "12-18's close is before the 20:00 judgment");
  assert.equal(outcome.targetDate, "2026-12-22");
  assert.ok(Math.abs(outcome.stockReturn! - (12.6 / 12 - 1)) < 1e-12);
  assert.ok(Math.abs(outcome.benchReturn! - (103 / 102 - 1)) < 1e-12);
  assert.ok(Math.abs(outcome.excess! - ((12.6 / 12 - 1) - (103 / 102 - 1))) < 1e-12);
  assert.equal(outcome.status, "correct");
});

test("an intraday judgment can use that day's close because the close is after generation", () => {
  const outcome = evaluateHorizon({
    createdAt: beijingAt("2026-12-18", "10:00"),
    direction: "bullish",
    horizon: 1,
    stockBars: stock,
    benchmarkBars: benchmark,
    now: beijingAt("2026-12-22", "16:00"),
  });
  assert.equal(outcome.baseDate, "2026-12-18");
  assert.equal(outcome.targetDate, "2026-12-21");
});

test("direction is scored on excess over CSI300 and D+3/D+5 use aligned dates", () => {
  const createdAt = beijingAt("2026-12-18", "20:00");
  const d3 = evaluateHorizon({ createdAt, direction: "bullish", horizon: 3, stockBars: stock, benchmarkBars: benchmark, now: beijingAt("2026-12-28", "16:00") });
  const d5 = evaluateHorizon({ createdAt, direction: "bullish", horizon: 5, stockBars: stock, benchmarkBars: benchmark, now: beijingAt("2026-12-28", "16:00") });
  assert.equal(d3.baseDate, "2026-12-21");
  assert.equal(d3.targetDate, "2026-12-24");
  assert.equal(d3.status, "correct");
  assert.equal(d5.targetDate, "2026-12-28");
  const bearish = evaluateHorizon({ createdAt, direction: "bearish", horizon: 1, stockBars: stock, benchmarkBars: benchmark, now: beijingAt("2026-12-22", "16:00") });
  assert.equal(bearish.status, "incorrect");
});

test("missing bars are pending or no_data, never failures", () => {
  const createdAt = beijingAt("2026-12-18", "20:00");
  const pending = evaluateHorizon({
    createdAt, direction: "bullish", horizon: 5, stockBars: stock.slice(0, 4), benchmarkBars: benchmark.slice(0, 4),
    now: beijingAt("2026-12-22", "16:00"),
  });
  assert.equal(pending.status, "pending");
  const stale = evaluateHorizon({
    createdAt, direction: "bullish", horizon: 5, stockBars: stock.slice(0, 4), benchmarkBars: benchmark.slice(0, 4),
    now: beijingAt("2027-01-20", "16:00"),
  });
  assert.equal(stale.status, "no_data");
  const suspended = evaluateHorizon({
    createdAt, direction: "bullish", horizon: 1,
    stockBars: stock.filter((bar) => bar.date !== "2026-12-22"),
    benchmarkBars: benchmark,
    now: beijingAt("2026-12-23", "16:00"),
  });
  assert.equal(suspended.status, "no_data");
  assert.equal(suspended.excess, null);
});

test("accuracy excludes pending and missing outcomes", () => {
  const summary = summarizeChecks([
    { horizon: 1, status: "correct" },
    { horizon: 1, status: "incorrect" },
    { horizon: 1, status: "pending" },
    { horizon: 3, status: "no_data" },
  ]);
  assert.equal(summary[0]?.accuracy, 0.5);
  assert.equal(summary[0]?.pending, 1);
  assert.equal(summary[1]?.accuracy, null);
  assert.equal(summary[1]?.noData, 1);
});

// 量价快照与身份匹配：真实日线数字、缺失/冲突判定、同名子串误匹配。
import { buildMarketSnapshot, hasDirectionalEvidence, realizedStrengthDirection, supportsDirection } from "../lib/market.ts";
import { articleMatchesCompany, stockIdentity } from "../lib/identity.ts";

const days = (end: string, count: number) => {
  const out: string[] = [];
  const cursor = new Date(`${end}T00:00:00Z`);
  while (out.length < count) {
    const day = cursor.getUTCDay();
    if (day >= 1 && day <= 5) out.unshift(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return out;
};

test("market snapshot computes same-day close, volume and CSI300 relative excess from aligned closed bars", () => {
  const dates = days("2026-12-18", 25);
  const stockBars = dates.map((date, i) => ({ date, close: 10 * (1 + i * 0.003), volumeLots: 1_000 + i * 100 }));
  const benchmarkBars = dates.map((date, i) => ({ date, close: 100 * (1 + i * 0.0005), volumeLots: 100_000 + i * 1_000 }));
  const now = beijingAt("2026-12-18", "20:00");
  const snapshot = buildMarketSnapshot({ code: "001289", stockBars, benchmarkBars, now });
  assert.equal(snapshot.dataStatus, "ok");
  assert.equal(snapshot.asOf, "2026-12-18");
  assert.equal(snapshot.window?.bars, 21);
  assert.ok(Math.abs(snapshot.stockReturn5d! - (stockBars.at(-1)!.close / stockBars.at(-6)!.close - 1)) < 1e-12);
  assert.ok(Math.abs(snapshot.excess20d! - ((stockBars.at(-1)!.close / stockBars.at(-21)!.close - 1) - (benchmarkBars.at(-1)!.close / benchmarkBars.at(-21)!.close - 1))) < 1e-12);
  assert.equal(snapshot.signals.conflicts.length, 0);
  assert.equal(hasDirectionalEvidence(snapshot), true);
  assert.equal(supportsDirection("bullish", snapshot), true);
  assert.equal(supportsDirection("bearish", snapshot), false);
  assert.equal(snapshot.basisBars.length, 21);
});

test("market snapshot ignores bars whose close is after the judgment time and abstains when data or conflict is present", () => {
  const dates = days("2026-12-18", 25);
  const stockBars = dates.map((date, i) => ({ date, close: 10 * (1 + i * 0.003), volumeLots: 1_000 + i * 100 }));
  const benchmarkBars = dates.map((date, i) => ({ date, close: 100 * (1 + i * 0.0005), volumeLots: 100_000 }));
  const intraday = buildMarketSnapshot({
    code: "001289", stockBars, benchmarkBars, now: beijingAt("2026-12-18", "10:00"),
  });
  assert.equal(intraday.asOf, "2026-12-17", "today's close has not happened yet");
  const missingVolume = buildMarketSnapshot({
    code: "001289", stockBars: stockBars.map((bar) => ({ ...bar, volumeLots: null })), benchmarkBars,
    now: beijingAt("2026-12-18", "20:00"),
  });
  assert.equal(missingVolume.dataStatus, "insufficient");
  assert.equal(hasDirectionalEvidence(missingVolume), false);
  const short = buildMarketSnapshot({
    code: "001289", stockBars: stockBars.slice(0, 5), benchmarkBars: benchmarkBars.slice(0, 5),
    now: beijingAt("2026-12-18", "20:00"),
  });
  assert.equal(short.dataStatus, "insufficient");
  const conflictStock = dates.map((date, i) => ({
    date,
    close: i < 15 ? 10 * (1 - i * 0.008) : 10 * (1 - 14 * 0.008) * (1 + (i - 14) * 0.006),
    volumeLots: 1_000 + i * 100,
  }));
  const conflict = buildMarketSnapshot({ code: "001289", stockBars: conflictStock, benchmarkBars, now: beijingAt("2026-12-18", "20:00") });
  assert.ok(conflict.signals.conflicts.length > 0);
  assert.equal(hasDirectionalEvidence(conflict), false);
});

test("company identity requires explicit title or summary mention, never tags, industry news or another company's similar name", () => {
  const stock = { code: "001289", name: "龙源电力", topicSlug: "longyuan-power", industry: "电力/新能源", concepts: [] };
  const identity = stockIdentity(stock);
  assert.equal(identity.entityId, "longyuan-power");
  assert.equal(articleMatchesCompany({ title: "龙源电力中标风电项目", tags: ["订单"] }, stock), true);
  assert.equal(articleMatchesCompany({ title: "某公司签署风电交易协议", summary: "龙源电子公司参与该项目", tags: ["订单", "entity:longyuan-power"] }, stock), false);
  assert.equal(articleMatchesCompany({ title: "某公司签署交易协议", summary: "龙源电力披露项目进展", tags: ["订单"] }, stock), true);
  assert.equal(articleMatchesCompany({ title: "某公司签署交易协议", summary: "代码001289披露项目进展", tags: ["订单"] }, stock), true);
  assert.equal(articleMatchesCompany({ title: "某公司签署交易协议", summary: "代码0012890披露项目进展", tags: ["订单"] }, stock), false);
  assert.equal(articleMatchesCompany({ title: "国产算力报道", summary: "产业链公司获订单", tags: ["entity:zongshen-power"] }, stock), false);
  assert.equal(articleMatchesCompany({ title: "某公司签署交易协议", tags: ["订单", "entity:longyuan-power"] }, stock), false, "entity tag alone is not a company event");
  assert.equal(articleMatchesCompany({ title: "烟台龙源电力技术股份有限公司获得专利", tags: ["产业催化"] }, stock), false);
  assert.equal(articleMatchesCompany({ title: "烟台龙源电力技术股份有限公司获得专利", tags: ["产业催化", "entity:longyuan-power"] }, stock), false);
  assert.equal(articleMatchesCompany({ title: "某公司动态", summary: "烟台龙源电力技术股份有限公司获得专利", tags: ["entity:longyuan-power"] }, stock), false);
  assert.equal(articleMatchesCompany({ title: "中广核新能源签署一笔交易协议", tags: ["订单"] }, stock), false);
  assert.equal(articleMatchesCompany({ title: "风电行业装机加速", tags: ["电力/新能源"] }, stock), false);
  assert.equal(articleMatchesCompany({ title: "龙源电力：001289 公告", tags: [] }, stock), true);
});

test("realized relative strength needs both 5d and 20d excess to agree and is hidden on conflict or missing data", () => {
  const dates = days("2026-12-18", 25);
  const benchmarkBars = dates.map((date, i) => ({ date, close: 100 * (1 + i * 0.0005), volumeLots: 100_000 + i * 1_000 }));
  const strongBars = dates.map((date, i) => ({ date, close: 10 * (1 + i * 0.003), volumeLots: 1_000 + i * 100 }));
  const now = beijingAt("2026-12-18", "20:00");
  const strong = buildMarketSnapshot({ code: "001289", stockBars: strongBars, benchmarkBars, now });
  assert.equal(realizedStrengthDirection(strong), "positive");
  const weakBars = dates.map((date, i) => ({ date, close: 10 * (1 - i * 0.001), volumeLots: 1_000 + i * 100 }));
  assert.equal(realizedStrengthDirection(buildMarketSnapshot({ code: "001289", stockBars: weakBars, benchmarkBars, now })), "negative");
  const conflictBars = dates.map((date, i) => ({
    date,
    close: i < 15 ? 10 * (1 - i * 0.008) : 10 * (1 - 14 * 0.008) * (1 + (i - 14) * 0.006),
    volumeLots: 1_000 + i * 100,
  }));
  const conflict = buildMarketSnapshot({ code: "001289", stockBars: conflictBars, benchmarkBars, now });
  assert.equal(realizedStrengthDirection(conflict), null);
  const neutralBars = dates.map((date, i) => ({ date, close: 10 * (1 + i * 0.0005), volumeLots: 1_000 + i * 100 }));
  assert.equal(realizedStrengthDirection(buildMarketSnapshot({ code: "001289", stockBars: neutralBars, benchmarkBars, now })), null);
  const missing = buildMarketSnapshot({
    code: "001289", stockBars: strongBars.map((bar) => ({ ...bar, volumeLots: null })), benchmarkBars, now,
  });
  assert.equal(realizedStrengthDirection(missing), null);
  const short = buildMarketSnapshot({
    code: "001289", stockBars: strongBars.slice(0, 5), benchmarkBars: benchmarkBars.slice(0, 5), now,
  });
  assert.equal(realizedStrengthDirection(short), null);
});
