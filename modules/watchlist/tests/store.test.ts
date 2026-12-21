// 两张表的行为：每只股票只留最新一份快照，同一条公告只有第一次算新的，太老的公告编号会被清掉。
import { tag } from "../../../tests/setup.ts";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { closeDb, sql } from "@aihot/backend/db";
import { markAnnouncementSeen, pruneAnnouncements, readQuotes, saveQuotes } from "../lib/store.ts";
import { readRecentDaily, saveDaily, saveTurnoverRates } from "../lib/daily.ts";
import type { Quote } from "../lib/quotes.ts";

after(closeDb);

const T = tag();

function quote(code: string, price: number, at: Date): Quote {
  return {
    code, name: `测试股票${code.slice(-4)}`, price, changePct: 1.23, changeAmount: 0.1, volumeLots: 1000, turnover: 1_000_000,
    turnoverRate: 0.5, volumeRatio: 1.1, dayHigh: price + 0.1, dayLow: price - 0.1, dayOpen: price, prevClose: price - 0.1, quotedAt: at,
  };
}

test("a quote is written once per code and the later snapshot replaces it", async () => {
  const code = `Q${T}`;
  const first = new Date(Date.UTC(2026, 11, 10, 1, 30));
  const second = new Date(Date.UTC(2026, 11, 10, 2, 30));
  await saveQuotes([quote(code, 10, first)], first);
  await saveQuotes([quote(code, 11.5, second)], second);

  const stored = (await readQuotes()).filter((row) => row.code === code);
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.price, 11.5);
  assert.equal(stored[0]?.quotedAt.toISOString(), second.toISOString());
  assert.equal(stored[0]?.savedAt.toISOString(), second.toISOString());
});

test("an announcement counts as new only the first time", async () => {
  const code = `N${T}`;
  const at = new Date(Date.UTC(2026, 11, 10, 1, 0));
  assert.equal(await markAnnouncementSeen(code, "announcement-1", at, "龙源电力关于收到立案告知书的公告"), true);
  assert.equal(await markAnnouncementSeen(code, "announcement-1", at, "龙源电力关于收到立案告知书的公告"), false);
  assert.equal(await markAnnouncementSeen(code, "announcement-2", at, "龙源电力2026年11月发电量完成情况公告"), true);
});

test("announcement ids older than the window are dropped, recent ones stay", async () => {
  const code = `P${T}`;
  const now = new Date();
  const old = new Date(now.getTime() - 90 * 86_400_000);
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, seen_at) VALUES (${code}, 'old-one', ${old}, ${old})`;
  await markAnnouncementSeen(code, "recent-one", now, "徐工机械关于回购股份的公告");

  await pruneAnnouncements(60);

  const rows = await sql<{ announcement_id: string }[]>`SELECT announcement_id FROM watchlist_announcements WHERE code = ${code} ORDER BY announcement_id`;
  assert.deepEqual(rows.map((row) => row.announcement_id), ["recent-one"]);
});

test("daily bars keep backfilled turnover when a later save has none", async () => {
  const code = `D${T}`;
  const day = "2026-12-18";
  const bar = { date: day, open: 13, high: 14.2, low: 12.9, close: 14, volumeLots: 1000, turnoverRate: 1.5 };
  await saveDaily(code, [bar]);
  assert.equal((await readRecentDaily(code, 5))[0]?.turnoverRate, 1.5);

  assert.equal(await saveTurnoverRates(code, new Map([[day, 2.5]])), 1);
  assert.equal((await readRecentDaily(code, 5))[0]?.turnoverRate, 2.5);

  await saveDaily(code, [{ ...bar, turnoverRate: null }]);
  assert.equal((await readRecentDaily(code, 5))[0]?.turnoverRate, 2.5);
});
