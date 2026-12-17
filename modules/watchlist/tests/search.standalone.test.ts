// DeepSeek 搜索的结果：丢掉行情页和没有日期的条目，48 小时内、按网址去重、权威高的在前。
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSearchHits, searchQueries, selectHits } from "../lib/search.ts";

const NOW = new Date(Date.UTC(2026, 11, 17, 14, 0)); // 2026-12-17 22:00 北京时间

test("search queries cover every watchlist stock and the theme keywords", () => {
  const queries = searchQueries();
  assert.ok(queries.some((q) => q.includes("龙源电力") && q.includes("001289")));
  assert.ok(queries.some((q) => q.includes("海南机场")));
  assert.ok(queries.some((q) => q.includes("低空经济")));
});

test("search results drop quote pages and rows without a usable title or date", () => {
  const hits = parseSearchHits({
    results: [
      { title: "龙源电力（sz001289）行情走势", url: "https://www.stcn.com/quotes/index/sz001289.html", date: "2026-12-16T16:00:00+00:00" },
      { title: "浙江祥源文旅股份有限公司 600576", url: "https://www.sse.com.cn/assortment/stock/list/info/company/index.shtml", date: "2026-12-16T16:00:00+00:00" },
      { title: "（上接1版）政策落地见效", url: "https://paper.cnstock.com/html/2026-12/16/content_2302910.htm", date: "2026-12-16T16:00:00+00:00" },
      { title: "龙源电力拟增资控股子公司 4.26 亿元", url: "https://emweb.securities.eastmoney.com/BusinessAnalysis/x", date: "2026-12-16T16:00:00+00:00" },
      { title: "   ", url: "https://example.com/a", date: "2026-12-16T16:00:00+00:00" },
      { title: "没有日期的报道标题", url: "https://example.com/b" },
      { title: "龙源电力拟向控股子公司增资4.26亿元", url: "https://www.chnfund.com/article/1", date: "2026-12-15T16:00:00+00:00", site_name: "中国基金报", summary: "摘要", content: "正文", authority: 3 },
    ],
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.title, "龙源电力拟向控股子公司增资4.26亿元");
  assert.equal(hits[0]?.publishedAt.toISOString(), "2026-12-15T16:00:00.000Z");
  assert.equal(hits[0]?.siteName, "中国基金报");
  assert.equal(hits[0]?.authority, 3);
});

test("only the last 48 hours are taken, deduplicated by url, higher authority first", () => {
  const hit = (title: string, url: string, hoursAgo: number, authority: number) => ({
    title, url, publishedAt: new Date(NOW.getTime() - hoursAgo * 3600_000), siteName: null, summary: null, content: null, authority,
  });
  const picked = selectHits([
    hit("旧闻标题 ABCDEF", "https://example.com/old", 72, 4),
    hit("新闻一 ABCDEF", "https://example.com/1", 2, 2),
    hit("新闻二 ABCDEF", "https://example.com/2", 3, 4),
    hit("新闻一重复 ABCDEF", "https://example.com/1?utm_source=x", 2, 4),
  ], NOW);
  assert.deepEqual(picked.map((item) => item.url), ["https://example.com/2", "https://example.com/1"]);
  assert.equal(selectHits([hit("新闻一 ABCDEF", "https://example.com/1", 2, 2)], NOW, 1).length, 1);
});
