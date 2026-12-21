// 行情与公告的解析：接口把停牌字段写成 "-"，行情时间是秒，公告标题带高亮标签，程序性附件不该进精选。
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAnnouncements, PROGRAM_NOISE } from "../lib/announcements.ts";
import { inTradingHours, parseQuotes, quoteRequestUrl } from "../lib/quotes.ts";
import { mergeTurnover, parseDaily, parseTurnoverRates, turnoverRequestUrl } from "../lib/daily.ts";
import { WATCHLIST } from "../lib/watchlist.ts";

const NOW = Date.UTC(2026, 11, 10, 6, 30); // 2026-12-10 14:30 北京时间，周四

test("quotes parse numbers, keep '-' fields empty and read the market's own time", () => {
  const [quote, suspended] = parseQuotes({
    data: {
      diff: [
        { f2: 14.05, f3: 0.14, f4: 0.02, f5: 17022, f6: 23917565.44, f8: 0.03, f10: 0.6, f12: "001289", f14: "龙源电力", f15: 14.12, f16: 13.96, f17: 14.1, f18: 14.03, f124: Math.floor(NOW / 1000) },
        { f2: "-", f3: "-", f4: "-", f5: "-", f6: "-", f8: "-", f10: "-", f12: "600576", f14: "祥源文旅", f15: "-", f16: "-", f17: "-", f18: 4.91, f124: Math.floor((NOW - 30 * 86_400_000) / 1000) },
      ],
    },
  }, NOW);
  assert.equal(quote?.code, "001289");
  assert.equal(quote?.name, "龙源电力");
  assert.equal(quote?.price, 14.05);
  assert.equal(quote?.changePct, 0.14);
  assert.equal(quote?.turnover, 23917565.44);
  assert.equal(quote?.volumeRatio, 0.6);
  assert.equal(quote?.quotedAt.toISOString(), new Date(NOW).toISOString());
  // 停牌时接口给 "-"，不能变成 0：0 会被读成"没涨没跌"。
  assert.equal(suspended?.price, null);
  assert.equal(suspended?.changePct, null);
  assert.equal(suspended?.prevClose, 4.91);
  // 一周以前的行情时间不可信（休市、接口停更），用抓取时间兜底。
  assert.equal(suspended?.quotedAt.toISOString(), new Date(NOW).toISOString());
});

test("a closed market keeps yesterday's own time, not the fetch time", () => {
  const [quote] = parseQuotes({ data: { diff: [{ f2: 4.91, f12: "600576", f14: "祥源文旅", f124: Math.floor((NOW - 86_400_000) / 1000) }] } }, NOW);
  assert.equal(quote?.quotedAt.toISOString(), new Date(NOW - 86_400_000).toISOString());
});

test("quotes with no rows parse to nothing rather than throwing", () => {
  assert.deepEqual(parseQuotes({ data: null }, NOW), []);
  assert.deepEqual(parseQuotes({ data: { diff: [] } }, NOW), []);
  assert.deepEqual(parseQuotes(null, NOW), []);
});

test("the quote request names every watchlist secid", () => {
  const url = new URL(quoteRequestUrl());
  assert.equal(url.searchParams.get("secids"), WATCHLIST.map((stock) => stock.secid).join(","));
  assert.equal(url.searchParams.get("fltt"), "2");
  assert.match(url.searchParams.get("fields") ?? "", /f12/);
});

test("quotes are only fetched in the session, by Beijing time", () => {
  const at = (hour: number, minute: number, day = 10) => Date.UTC(2026, 11, day, hour - 8, minute);
  assert.equal(inTradingHours(at(9, 15)), true);
  assert.equal(inTradingHours(at(11, 35)), true);
  assert.equal(inTradingHours(at(13, 0)), true);
  assert.equal(inTradingHours(at(15, 5)), true);
  assert.equal(inTradingHours(at(8, 55)), false);
  assert.equal(inTradingHours(at(12, 10)), false);
  assert.equal(inTradingHours(at(15, 10)), false);
  // 2026-12-12 是周六。
  assert.equal(inTradingHours(at(10, 0, 12)), false);
});

test("announcements drop procedural attachments and keep the substantive ones", () => {
  const payload = {
    announcements: [
      { announcementId: "1", announcementTitle: "龙源电力关于召开2026年第3次临时股东会的通知", announcementTime: NOW, adjunctUrl: "/finalpage/2026-12-10/1.PDF" },
      { announcementId: "2", announcementTitle: "龙源电力<em>2026年11月发电量</em>完成情况公告", announcementTime: NOW, adjunctUrl: "finalpage/2026-12-10/2.PDF" },
      { announcementId: "3", announcementTitle: "龙源电力关于收到<em>立案告知书</em>的公告", announcementTime: NOW, adjunctUrl: "/finalpage/2026-12-10/3.PDF" },
      { announcementId: "4", announcementTitle: "龙源电力关于监事辞职的公告", announcementTime: NOW, adjunctUrl: "" },
    ],
  };
  const found = parseAnnouncements(payload);
  assert.deepEqual(found.map((item) => item.id), ["2", "3"]);
  assert.equal(found[0]?.title, "龙源电力2026年11月发电量完成情况公告");
  assert.equal(found[0]?.url, "https://static.cninfo.com.cn/finalpage/2026-12-10/2.PDF");
  assert.equal(found[1]?.url, "https://static.cninfo.com.cn/finalpage/2026-12-10/3.PDF");
  assert.equal(PROGRAM_NOISE.test("关于2026年第三次临时股东大会决议公告"), true);
  assert.equal(PROGRAM_NOISE.test("2026年11月发电量完成情况公告"), false);
});

test("an announcements answer without rows parses to nothing", () => {
  assert.deepEqual(parseAnnouncements({ announcements: null }), []);
  assert.deepEqual(parseAnnouncements({}), []);
});

test("turnover rates parse as date and percent, skipping bad rows", () => {
  const rates = parseTurnoverRates({
    data: { klines: ["2026-12-18,1.23", "2026-12-17,-", "2026-12-16,0.50", "bad", null] },
  });
  assert.equal(rates.get("2026-12-18"), 1.23);
  assert.equal(rates.get("2026-12-16"), 0.5);
  assert.equal(rates.has("2026-12-17"), false);
  assert.equal(rates.size, 2);
  assert.deepEqual(parseTurnoverRates({ data: null }), new Map());
});

test("the turnover request asks for date and turnover rate", () => {
  const url = new URL(turnoverRequestUrl("0.001289", 250));
  assert.equal(url.searchParams.get("secid"), "0.001289");
  assert.equal(url.searchParams.get("klt"), "101");
  assert.equal(url.searchParams.get("lmt"), "250");
  assert.match(url.searchParams.get("fields2") ?? "", /f51/);
  assert.match(url.searchParams.get("fields2") ?? "", /f61/);
});

test("turnover merges onto daily bars by date", () => {
  const bars = parseDaily({
    data: { sz001289: { qfqday: [["2026-12-18", 13, 14, 14.2, 12.9, 1000], ["2026-12-17", 12.5, 13, 13.1, 12.4, 900]] } },
  }, "sz001289");
  const merged = mergeTurnover(bars, new Map([["2026-12-18", 1.5]]));
  assert.equal(merged[0]?.turnoverRate, 1.5);
  assert.equal(merged[1]?.turnoverRate, null);
});
