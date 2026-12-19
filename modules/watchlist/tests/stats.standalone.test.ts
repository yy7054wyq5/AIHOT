// 事件研究的算法：基准价取事件前最后一个交易日，收益要减掉同期沪深300，样本不足时不能假装有结论。
import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyAnnouncement, eventDays, eventMove, eventOutcomes, splitByTime, summarize } from "../lib/stats.ts";

const bars = [
  { date: "2026-12-01", close: 10 },
  { date: "2026-12-02", close: 10.5 },
  { date: "2026-12-03", close: 11 },
  { date: "2026-12-04", close: 10.45 },
  { date: "2026-12-07", close: 11.55 },
  { date: "2026-12-08", close: 12 },
  { date: "2026-12-09", close: 12.24 },
];
const benchmark = [
  { date: "2026-12-01", close: 100 },
  { date: "2026-12-02", close: 100 },
  { date: "2026-12-03", close: 101 },
  { date: "2026-12-04", close: 101 },
  { date: "2026-12-07", close: 102 },
  { date: "2026-12-08", close: 102 },
  { date: "2026-12-09", close: 102.5 },
];

test("the baseline is the last close before the event, so a same-day reaction is not counted as no news", () => {
  const outcome = eventOutcomes(bars, benchmark, "2026-12-03");
  assert.equal(outcome?.base, "2026-12-02");
  assert.equal(outcome?.ret[1], 11 / 10.5 - 1);
  assert.equal(outcome?.ret[3], 11.55 / 10.5 - 1);
  assert.equal(outcome?.ret[5], 12.24 / 10.5 - 1);
});

test("returns are excess over the benchmark, not absolute moves", () => {
  const outcome = eventOutcomes(bars, benchmark, "2026-12-03");
  // 基准 100 → 101 是 +1%，个股 +4.76%，超额应约为 3.76%。
  assert.ok(Math.abs((outcome!.excess[1]!) - (11 / 10.5 - 1 - (101 / 100 - 1))) < 1e-12);
  assert.ok(Math.abs((outcome!.excess[5]!) - (12.24 / 10.5 - 1 - (102.5 / 100 - 1))) < 1e-12);
});

test("a horizon the data does not reach stays empty instead of borrowing a later close", () => {
  const short = bars.slice(0, 3);
  const outcome = eventOutcomes(short, benchmark.slice(0, 3), "2026-12-04");
  assert.equal(outcome?.ret[1], null);
  assert.equal(outcome?.ret[3], null);
  assert.equal(outcome?.ret[5], null);
});

test("an event with no trading day before it has no outcome", () => {
  assert.equal(eventOutcomes(bars, benchmark, "2026-12-01"), null);
  assert.equal(eventOutcomes([], benchmark, "2026-12-03"), null);
});

test("a timed event moves the trading day it lands on: before 15:00 that day, after or on a closed day the next", () => {
  assert.equal(eventMove(bars, new Date("2026-12-03T14:59:00+08:00")), 11 / 10.5 - 1);
  assert.equal(eventMove(bars, new Date("2026-12-03T15:00:00+08:00")), 10.45 / 11 - 1);
  // 2026-12-05 是周六，落到周一 12-07。
  assert.equal(eventMove(bars, new Date("2026-12-05T10:00:00+08:00")), 11.55 / 10.45 - 1);
  // 只有日期（北京时间整 0 点）、没有下一个交易日，都不给涨跌。
  assert.equal(eventMove(bars, new Date("2026-12-03T00:00:00+08:00")), null);
  assert.equal(eventMove(bars, new Date("2026-12-09T15:30:00+08:00")), null);
  assert.equal(eventMove(bars, null), null);
});

test("summaries describe the sample they were given", () => {
  const summary = summarize([0.02, -0.01, 0.03, -0.04, 0.01]);
  assert.equal(summary?.n, 5);
  assert.ok(Math.abs(summary!.mean - 0.002) < 1e-12);
  assert.equal(summary?.winRate, 3 / 5);
  assert.equal(summary?.worst, -0.04);
  assert.equal(summary?.best, 0.03);
  assert.equal(summarize([]), null);
});

test("announcement titles fall into a few kinds by what they say", () => {
  assert.equal(classifyAnnouncement("龙源电力2026年11月发电量完成情况公告"), "业绩");
  assert.equal(classifyAnnouncement("龙源电力关于收到立案告知书的公告"), "风险");
  assert.equal(classifyAnnouncement("徐工机械关于回购股份的公告"), "回购增持");
  assert.equal(classifyAnnouncement("关于回购公司股份并用于注销的进展公告"), "回购注销");
  assert.equal(classifyAnnouncement("关于回购股份注销完成暨股份变动公告"), "回购注销");
  assert.equal(classifyAnnouncement("关于回购注销部分限制性股票通知债权人的公告"), "股权激励");
  assert.equal(classifyAnnouncement("关于控股股东增持公司股份计划的进展公告"), "回购增持");
  assert.equal(classifyAnnouncement("关于召开2026年第3次临时股东会的通知"), "其他");
});

test("the sample is split by date, not by list order", () => {
  const entries = ["2026-03-02", "2026-01-05", "2026-02-10", "2026-01-20", "2026-03-20", "2026-02-01", "2026-01-01", "2026-02-20", "2026-03-10", "2026-04-01"]
    .map((date) => ({ date }));
  const { inside, outside } = splitByTime(entries, 0.7);
  assert.equal(inside.length, 7);
  assert.equal(outside.length, 3);
  assert.equal(inside[0]?.date, "2026-01-01");
  assert.equal(outside[0]?.date, "2026-03-10");
  assert.deepEqual(splitByTime([]), { inside: [], outside: [] });
});

test("one event day per kind: same-day announcements of one kind count once, of another kind separately", () => {
  const days = eventDays([
    { date: "2026-12-03", title: "关于回购公司股份的进展公告" },
    { date: "2026-12-03", title: "关于控股股东增持公司股份的公告" },
    { date: "2026-12-03", title: "2026年11月发电量完成情况公告" },
    { date: "2026-12-04", title: "" },
  ]);
  assert.deepEqual(days, [
    { date: "2026-12-03", kind: "回购增持" },
    { date: "2026-12-03", kind: "业绩" },
  ]);
});
