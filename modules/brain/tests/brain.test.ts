// 个股研判：公告和明确涉及公司的新闻转成带冻结量价快照的版本化判断，模型走回执与开关；
// 缺数据/冲突直接弃权，旧判断不混入公开列表与命中率，复盘从判断之后起算并对齐沪深300。
import { tag, stub } from "../../../tests/setup.ts";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import Fastify from "fastify";
import { closeDb, sql } from "@aihot/backend/db";
import { installModules } from "@aihot/backend/modules";
import { stopBoss } from "@aihot/backend/jobs/queue";
import { beijingAt } from "@aihot/contracts/time";
import type { BrainMarketView, BrainPageData } from "../web/api-types.ts";
import { runBrainJudgments } from "../lib/research.ts";
import { readBrainOverview, saveBrainProfile } from "../lib/store.ts";
import { verifyBrainJudgments } from "../lib/verify.ts";
import { brainServer } from "../server.ts";

const T = tag();
const CODE = `A${T}`;
const CODE2 = `B${T}`;
const VERIFY_STOCK = { code: `V${T}`, name: "验证股份", industry: "验证行业", concepts: ["验证概念"] };
const MISSING_STOCK = { code: `M${T}`, name: "缺数据股份", industry: "缺数据行业", concepts: [] };
const STOCK = { code: CODE, name: "测试股份", topicSlug: "test-stock", industry: "测试行业", concepts: ["回购", "测试概念"] };
const STOCK2 = { code: CODE2, name: "新闻股份", industry: "新闻行业", concepts: ["新闻概念"] };
const ALL_STOCKS = [STOCK, STOCK2, VERIFY_STOCK, MISSING_STOCK];

const requests: string[] = [];
let stubDirection: "bullish" | "bearish" | "abstain" = "bullish";
const provider = await stub((hit, req) => {
  requests.push(req.body);
  const content = {
    direction: stubDirection,
    thesis: "公告显示回购规模较大，且判断前量价相对沪深300偏强，可能带来支撑",
    counter_evidence: "规模仍取决于后续执行节奏，存在不达预期",
    conclusion: "相对沪深300偏强；若未按期执行或超额转负则证伪",
  };
  return {
    id: `brain-stub-${hit}`,
    choices: [{ message: { content: JSON.stringify(content) } }],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  };
});
Object.assign(process.env, {
  LLM_BASE_URL: `${provider.url}/v1`,
  LLM_API_KEY: "test-key",
  LLM_MODEL: "brain-test-model",
  BRAIN_MODEL: "default",
  MODEL_CALLS_ENABLED: "true",
});
installModules([brainServer(ALL_STOCKS)]);

after(async () => {
  installModules([]);
  await stopBoss();
  await closeDb();
  await provider.close();
});

function tradingDays(end: string, count: number): string[] {
  const out: string[] = [];
  const cursor = new Date(`${end}T00:00:00Z`);
  while (out.length < count) {
    const day = cursor.getUTCDay();
    if (day >= 1 && day <= 5) out.unshift(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return out;
}

async function upsertBar(code: string, date: string, close: number, volumeLots: number) {
  await sql`
    INSERT INTO watchlist_daily (code, trade_date, close, volume_lots)
    VALUES (${code}, ${date}, ${close}, ${volumeLots})
    ON CONFLICT (code, trade_date) DO UPDATE SET close = excluded.close, volume_lots = excluded.volume_lots`;
}

/** 真实日线形态：收盘价、成交量都是数字，个股相对沪深300有正超额，量能温和放大。 */
async function seedBullishBars(code: string, end = "2026-12-18", count = 35) {
  const dates = tradingDays(end, count);
  for (let i = 0; i < dates.length; i++) {
    await upsertBar("000300", dates[i]!, 100 * (1 + i * 0.0005), 100_000 + i * 1_000);
    await upsertBar(code, dates[i]!, 10 * (1 + i * 0.003), 1_000 + i * 100);
  }
}

/** 指标冲突：5日相对超额为正、20日相对超额为负。 */
async function seedConflictBars(code: string, end = "2026-12-18", count = 35) {
  const dates = tradingDays(end, count);
  for (let i = 0; i < dates.length; i++) {
    const bench = 100 * (1 + i * 0.002);
    // 前 25 根个股走弱，最后 10 根走强，制造 5 日与 20 日超额反向。
    const stock = i < count - 10 ? 10 * (1 - i * 0.005) : 10 * (1 - (count - 11) * 0.005) * (1 + (i - (count - 11)) * 0.006);
    await upsertBar("000300", dates[i]!, bench, 100_000 + i * 1_000);
    await upsertBar(code, dates[i]!, stock, 1_000 + i * 100);
  }
}

test("worker writes an append-only, versioned judgment with a frozen market snapshot for a new announcement", async () => {
  const now = beijingAt("2026-12-18", "20:00");
  await seedBullishBars(CODE);
  await saveBrainProfile(CODE, "关注回购规模与注销节奏", "admin:1", now);
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${CODE}, 'ann-1', ${beijingAt("2026-12-18", "19:00")}, '测试股份关于回购股份的公告')`;

  const first = await runBrainJudgments([STOCK], now, { limit: 1, clock: () => now });
  assert.equal(first.created, 1);

  const judgments = await sql<{
    id: number; version: number; direction: string; thesis: string; counter_evidence: string; conclusion: string;
    model: string; receipt_id: number | null; prompt_version: string;
  }[]>`SELECT id, version, direction, thesis, counter_evidence, conclusion, model, receipt_id, prompt_version
      FROM brain_judgments WHERE code = ${CODE}`;
  assert.equal(judgments.length, 1);
  assert.equal(judgments[0]!.version, 1);
  assert.equal(judgments[0]!.direction, "bullish");
  assert.equal(judgments[0]!.model, "default");
  assert.ok(judgments[0]!.receipt_id !== null);
  assert.ok(judgments[0]!.prompt_version.includes("brain-research"));

  const receipts = await sql<{ purpose: string; status: string }[]>`
    SELECT purpose, status FROM receipts WHERE id = ${judgments[0]!.receipt_id}`;
  assert.deepEqual(receipts.map((row) => ({ ...row })), [{ purpose: "brain_judgment", status: "completed" }]);

  const triggers = await sql<{
    id: number; kind: string; ref: string; profile_version: number | null; profile_text: string;
    history: unknown[]; processed_at: Date | null;
  }[]>`SELECT id, kind, ref, profile_version, profile_text, history, processed_at FROM brain_triggers WHERE code = ${CODE}`;
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0]!.kind, "announcement");
  assert.equal(triggers[0]!.ref, "v2:ann-1", "new research keys coexist with processed old triggers");
  assert.equal(triggers[0]!.profile_version, 1);
  assert.ok(triggers[0]!.profile_text.includes("关注回购规模与注销节奏"));
  assert.deepEqual(triggers[0]!.history, []);
  assert.ok(triggers[0]!.processed_at !== null);

  const evidence = await sql<{ source_kind: string; source_ref: string; snapshot: Record<string, unknown> }[]>`
    SELECT source_kind, source_ref, snapshot FROM brain_evidence WHERE trigger_id = ${triggers[0]!.id}`;
  assert.ok(evidence.some((row) => row.source_kind === "announcement" && row.source_ref === "ann-1"));
  assert.equal(evidence.find((row) => row.source_ref === "ann-1")?.snapshot.title, "测试股份关于回购股份的公告");
  const marketRow = evidence.find((row) => row.source_kind === "market");
  assert.ok(marketRow, "a frozen market snapshot is stored with the trigger");
  const market = marketRow!.snapshot as unknown as BrainMarketView;
  assert.equal(market.dataStatus, "ok");
  assert.equal(market.asOf, "2026-12-18");
  assert.ok((market.excess5d ?? 0) > 0);
  assert.ok((market.excess20d ?? 0) > 0);
  assert.equal(market.basisBars.length, 21);
  assert.equal(market.signals.conflicts.length, 0);
  assert.ok(requests[0]!.includes("测试股份关于回购股份的公告"));
  assert.ok(requests[0]!.includes("关注回购规模与注销节奏"));
  assert.ok(requests[0]!.includes("判断前已收盘的量价快照"));
  assert.ok(requests[0]!.includes(`+${((market.excess5d ?? 0) * 100).toFixed(2)}%`), "the model receives the computed relative strength");
  assert.ok(requests[0]!.includes(market.asOf!));

  const again = await runBrainJudgments([STOCK], now, { limit: 1, clock: () => now });
  assert.equal(again.created, 0);
  assert.equal(requests.length, 1, "the same trigger is not paid for twice");

  const later = new Date(now.getTime() + 3_600_000);
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${CODE}, 'ann-2', ${later}, '测试股份关于股票期权激励的公告')`;
  const second = await runBrainJudgments([STOCK], later, { limit: 1, clock: () => later });
  assert.equal(second.created, 1);
  assert.equal(requests.length, 2);
  assert.equal(requests[1]!.includes("公告显示回购规模较大，且判断前量价相对沪深300偏强"), false, "old views are not fed back as a conclusion");
  assert.equal(requests[1]!.includes("关注回购规模与注销节奏"), true);
  const versions = await sql<{ version: number }[]>`
    SELECT version FROM brain_judgments WHERE code = ${CODE} ORDER BY version`;
  assert.deepEqual(versions.map((row) => row.version), [1, 2]);
  const secondTrigger = await sql<{ history: Array<{ version: number }> }[]>`
    SELECT history FROM brain_triggers WHERE code = ${CODE} AND ref = 'v2:ann-2'`;
  assert.deepEqual(secondTrigger[0]!.history.map((entry) => entry.version), [1], "the second judgment keeps its history snapshot");

  const v2 = await saveBrainProfile(CODE, "第二版逻辑：现金流优先", "admin:1", later);
  assert.equal(v2, 2);
  const requestsBeforeOverview = requests.length;
  const overview = await readBrainOverview([STOCK], 10, later);
  assert.equal(requests.length, requestsBeforeOverview, "reading the public page does not call the model");
  const view = overview.stocks[0]!;
  assert.deepEqual(view.profileVersions.map((row) => row.version), [1, 2]);
  assert.ok(view.profileText.includes("第二版逻辑：现金流优先"));
  assert.deepEqual(view.judgments.map((row) => row.version), [2, 1]);
  assert.equal(view.stats.total, 2);
  assert.equal(view.stats.directional, 2);
  assert.equal(view.stats.abstain, 0);
  assert.deepEqual(view.judgments.map((row) => row.market?.asOf), ["2026-12-18", "2026-12-18"]);
  assert.equal(view.stats.horizons[0]!.pending, 2, "judgments without a verification run are pending, not failures");
  assert.ok(view.realizedStrength, "realized strength is shown separately when 5d and 20d excess agree with a recent event");
  assert.equal(view.realizedStrength!.direction, "positive");
  assert.equal(view.realizedStrength!.asOf, "2026-12-18");
  assert.ok((view.realizedStrength!.market.excess5d ?? 0) > 0);
  assert.ok((view.realizedStrength!.market.excess20d ?? 0) > 0);
  assert.ok((view.realizedStrength!.market.volumeChangePct ?? 0) > 0);
  assert.equal(view.realizedStrength!.event.kind, "announcement");
  assert.equal(view.realizedStrength!.event.title, "测试股份关于股票期权激励的公告");
  assert.ok(view.realizedStrength!.event.url?.startsWith("https://static.cninfo.com.cn/"));
  assert.equal(view.realizedStrength!.event.publishedAt, later.toISOString());
  assert.equal(view.stats.total, 2, "historical realized strength is not counted as a prediction or check");
  assert.equal("createdBy" in view.profileVersions[0]!, false, "public versions do not expose the audit actor");
  const publicText = JSON.stringify(overview);
  for (const hidden of ["receiptId", "promptVersion", "admin:1"]) assert.equal(publicText.includes(hidden), false, `public view omits ${hidden}`);
});

test("verification starts strictly after judgment generation, aligns with CSI300, and missing data is not a failure", async () => {
  const now = beijingAt("2026-12-18", "20:00");
  await seedBullishBars(VERIFY_STOCK.code);
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${VERIFY_STOCK.code}, 'verify-ann', ${beijingAt("2026-12-18", "19:00")}, '验证股份关于回购股份的公告')`;
  const run = await runBrainJudgments([VERIFY_STOCK], now, { limit: 1, clock: () => now });
  assert.equal(run.created, 1);
  const [judgment] = await sql<{ id: number; direction: string }[]>`
    SELECT id, direction FROM brain_judgments WHERE code = ${VERIFY_STOCK.code}`;
  assert.equal(judgment!.direction, "bullish");

  const benchmarkBars: Array<[string, number]> = [
    ["2026-12-21", 102], ["2026-12-22", 103], ["2026-12-23", 103.5], ["2026-12-24", 104],
    ["2026-12-25", 104.5], ["2026-12-28", 105],
  ];
  const stockBars: Array<[string, number]> = [
    ["2026-12-21", 12], ["2026-12-22", 12.6], ["2026-12-23", 13], ["2026-12-24", 13.9],
    ["2026-12-25", 14.2], ["2026-12-28", 15.6],
  ];
  for (const [date, close] of benchmarkBars) await upsertBar("000300", date, close, 120_000);
  for (const [date, close] of stockBars) await upsertBar(VERIFY_STOCK.code, date, close, 2_000);

  const verifyNow = beijingAt("2026-12-28", "16:00");
  const verified = await verifyBrainJudgments([VERIFY_STOCK], verifyNow);
  assert.deepEqual(verified, { judgments: 1, checks: 3 });
  const checks = await sql<{
    horizon: number; status: string; base_date: string; target_date: string; excess: number;
  }[]>`SELECT horizon, status, to_char(base_date, 'YYYY-MM-DD') AS base_date,
      to_char(target_date, 'YYYY-MM-DD') AS target_date, excess
    FROM brain_checks WHERE judgment_id = ${judgment!.id} ORDER BY horizon`;
  assert.deepEqual(checks.map((row) => [row.horizon, row.base_date, row.target_date, row.status]), [
    [1, "2026-12-21", "2026-12-22", "correct"],
    [3, "2026-12-21", "2026-12-24", "correct"],
    [5, "2026-12-21", "2026-12-28", "correct"],
  ]);
  assert.ok(Math.abs(checks[0]!.excess - ((12.6 / 12 - 1) - (103 / 102 - 1))) < 1e-4);

  // The final result is frozen: changing prices later does not rewrite a verified outcome.
  await sql`UPDATE watchlist_daily SET close = 1 WHERE code = ${VERIFY_STOCK.code} AND trade_date = '2026-12-22'`;
  await verifyBrainJudgments([VERIFY_STOCK], verifyNow);
  const [frozen] = await sql<{ status: string }[]>`
    SELECT status FROM brain_checks WHERE judgment_id = ${judgment!.id} AND horizon = 1`;
  assert.equal(frozen!.status, "correct");

  // A stock with no daily bars has no outcome to judge yet, and later is missing data — never incorrect.
  const [missingTrigger] = await sql<{ id: number }[]>`
    INSERT INTO brain_triggers (code, kind, ref, title, published_at, profile_text, discovered_at)
    VALUES (${MISSING_STOCK.code}, 'announcement', 'v2:m-old', '缺数据判断', ${now}, '档案', ${now})
    RETURNING id`;
  const [missingJudgment] = await sql<{ id: number }[]>`
    INSERT INTO brain_judgments
      (code, version, trigger_id, created_at, direction, thesis, counter_evidence, conclusion, model, prompt_version)
    VALUES (${MISSING_STOCK.code}, 1, ${missingTrigger!.id}, ${now}, 'bullish', '逻辑', '反证', '结论', 'test', 'brain-research@test')
    RETURNING id`;
  await verifyBrainJudgments([MISSING_STOCK], verifyNow);
  const pendingRows = await sql<{ status: string }[]>`
    SELECT status FROM brain_checks WHERE judgment_id = ${missingJudgment!.id}`;
  assert.deepEqual(pendingRows.map((row) => row.status), ["pending", "pending", "pending"]);
  await verifyBrainJudgments([MISSING_STOCK], new Date(verifyNow.getTime() + 30 * 86_400_000));
  const missingRows = await sql<{ status: string }[]>`
    SELECT status FROM brain_checks WHERE judgment_id = ${missingJudgment!.id}`;
  assert.deepEqual(missingRows.map((row) => row.status), ["no_data", "no_data", "no_data"]);
});

test("a clearly company-related article triggers, with computed market evidence actually sent to the model", async () => {
  const sourceId = `brain-source-${T}`;
  const articleId = `brain-article-${T}`;
  const at = beijingAt("2026-12-18", "15:00");
  const now = beijingAt("2026-12-18", "20:00");
  await seedBullishBars(CODE2);
  await sql`INSERT INTO sources (id, name, kind, tier) VALUES (${sourceId}, '研判测试源', 'rss', 'T1')`;
  await sql`INSERT INTO articles (id, source_id, identity_key, url, title, discovered_at, timeline_at)
    VALUES (${articleId}, ${sourceId}, ${articleId}, ${`https://example.org/${articleId}`}, '新闻股份中标大单', ${at}, ${at})`;
  await sql`INSERT INTO publications (article_id, title, summary, source_id, channel, url, tags, discovered_at, timeline_at, published_at, sort_at)
    VALUES (${articleId}, '新闻股份中标大单', '中标金额较大', ${sourceId}, 'news', ${`https://example.org/${articleId}`},
      ${["订单"]}, ${at}, ${at}, ${at}, ${at})`;
  await sql`INSERT INTO watchlist_relevance (article_id, code, score, model)
    VALUES (${articleId}, ${CODE2}, 0.72, 'test/model')`;

  const before = requests.length;
  const result = await runBrainJudgments([STOCK2], now, { limit: 1, clock: () => now });
  assert.equal(result.created, 1);
  assert.equal(requests.length, before + 1);
  const triggers = await sql<{ id: number; kind: string; ref: string }[]>`
    SELECT id, kind, ref FROM brain_triggers WHERE code = ${CODE2}`;
  assert.deepEqual(triggers.map((row) => [row.kind, row.ref]), [["article", `v2:${articleId}`]]);
  const evidence = await sql<{ source_kind: string; snapshot: { summary?: string; score?: number } }[]>`
    SELECT source_kind, snapshot FROM brain_evidence WHERE trigger_id = ${triggers[0]!.id}`;
  const item = evidence.find((row) => row.source_kind === "article");
  assert.equal(item?.snapshot.summary, "中标金额较大");
  assert.equal(item?.snapshot.score, 0.72);
  const market = evidence.find((row) => row.source_kind === "market")!.snapshot as unknown as BrainMarketView;
  assert.ok((market.excess20d ?? 0) > 0);
  assert.ok(requests.at(-1)!.includes("中标金额较大"));
  assert.ok(requests.at(-1)!.includes("20日收益"));
  assert.ok(requests.at(-1)!.includes(`+${((market.excess20d ?? 0) * 100).toFixed(2)}%`));

  const beforeWithdrawal = await readBrainOverview([STOCK2], 10, now);
  assert.equal(beforeWithdrawal.stocks[0]!.judgments.length, 1);
  assert.equal(beforeWithdrawal.stocks[0]!.judgments[0]!.evidence.some((row) => row.kind === "article"), true);
  assert.equal(beforeWithdrawal.stocks[0]!.realizedStrength?.event.kind, "article");
  assert.equal(beforeWithdrawal.stocks[0]!.realizedStrength?.event.ref, articleId);
  assert.equal(beforeWithdrawal.stocks[0]!.realizedStrength?.event.url, `https://example.org/${articleId}`);
  assert.equal(beforeWithdrawal.stocks[0]!.stats.total, 1, "realized strength stays outside prediction statistics");
  await sql`UPDATE publications SET visibility = 'withdrawn' WHERE article_id = ${articleId}`;
  const afterWithdrawal = await readBrainOverview([STOCK2], 10, now);
  assert.equal(afterWithdrawal.stocks[0]!.judgments.length, 0, "a withdrawn trigger article leaves the public page");
  assert.equal(afterWithdrawal.stocks[0]!.realizedStrength, null, "a withdrawn article can no longer support realized strength");
});

test("vector score, industry news and same-name substrings alone do not trigger", async () => {
  const stock = { code: "001289", name: "龙源电力", topicSlug: "longyuan-power", industry: "电力/新能源", concepts: ["风电"] };
  const sourceId = `brain-fp-source-${T}`;
  const now = beijingAt("2026-12-18", "20:00");
  await sql`INSERT INTO sources (id, name, kind, tier) VALUES (${sourceId}, '误匹配测试源', 'rss', 'T1')`;
  const fillers: Array<[string, string, string[]]> = [
    [`fp-industry-${T}`, "风电行业装机加速，新能源电价政策落地", ["电力/新能源"]],
    [`fp-substring-${T}`, "烟台龙源电力技术股份有限公司获得专利授权", ["产业催化"]],
    [`fp-cgn-${T}`, "中广核新能源签署一笔交易协议", ["订单"]],
  ];
  for (const [articleId, title, tags] of fillers) {
    const at = beijingAt("2026-12-18", "16:00");
    await sql`INSERT INTO articles (id, source_id, identity_key, url, title, discovered_at, timeline_at)
      VALUES (${articleId}, ${sourceId}, ${articleId}, ${`https://example.org/${articleId}`}, ${title}, ${at}, ${at})`;
    await sql`INSERT INTO publications (article_id, title, summary, source_id, channel, url, tags, discovered_at, timeline_at, published_at, sort_at)
      VALUES (${articleId}, ${title}, ${title}, ${sourceId}, 'news', ${`https://example.org/${articleId}`},
        ${tags}, ${at}, ${at}, ${at}, ${at})`;
    await sql`INSERT INTO watchlist_relevance (article_id, code, score, model)
      VALUES (${articleId}, ${stock.code}, 0.95, 'test/model')`;
  }
  const before = requests.length;
  const none = await runBrainJudgments([stock], now, { limit: 1, clock: () => now });
  assert.equal(none.created, 0);
  assert.equal(requests.length, before);
  const noTriggers = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM brain_triggers WHERE code = ${stock.code}`;
  assert.equal(noTriggers[0]!.n, 0);

  // 标题明确点名公司仍然能触发。
  const explicitId = `fp-explicit-${T}`;
  const at = beijingAt("2026-12-18", "23:00");
  await sql`INSERT INTO articles (id, source_id, identity_key, url, title, discovered_at, timeline_at)
    VALUES (${explicitId}, ${sourceId}, ${explicitId}, ${`https://example.org/${explicitId}`}, '龙源电力中标风电项目', ${at}, ${at})`;
  await sql`INSERT INTO publications (article_id, title, summary, source_id, channel, url, tags, discovered_at, timeline_at, published_at, sort_at)
    VALUES (${explicitId}, '龙源电力中标风电项目', '项目规模较大', ${sourceId}, 'news', ${`https://example.org/${explicitId}`},
      ${["订单"]}, ${at}, ${at}, ${at}, ${at})`;
  await seedBullishBars(stock.code);
  const afterAt = new Date(at.getTime() + 60_000);
  const after = await runBrainJudgments([stock], afterAt, { limit: 1, clock: () => afterAt });
  assert.equal(after.created, 1);

  // 错误主体标签、标题和摘要都没点名公司的新闻不能作为公司事件触发。
  const taggedId = `fp-tagged-${T}`;
  const taggedAt = beijingAt("2026-12-18", "23:30");
  await sql`INSERT INTO articles (id, source_id, identity_key, url, title, discovered_at, timeline_at)
    VALUES (${taggedId}, ${sourceId}, ${taggedId}, ${`https://example.org/${taggedId}`}, '南沙绿电项目签约落地', ${taggedAt}, ${taggedAt})`;
  await sql`INSERT INTO publications (article_id, title, summary, source_id, channel, url, tags, discovered_at, timeline_at, published_at, sort_at)
    VALUES (${taggedId}, '南沙绿电项目签约落地', '项目由多家企业参与', ${sourceId}, 'news', ${`https://example.org/${taggedId}`},
      ${["订单", "entity:longyuan-power"]}, ${taggedAt}, ${taggedAt}, ${taggedAt}, ${taggedAt})`;
  const requestsBeforeTagged = requests.length;
  const tagged = await runBrainJudgments([stock], new Date(taggedAt.getTime() + 60_000), {
    limit: 1, clock: () => new Date(taggedAt.getTime() + 60_000),
  });
  assert.equal(tagged.created, 0, "entity tag alone is not a company event");
  assert.equal(requests.length, requestsBeforeTagged);
  const taggedTriggers = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM brain_triggers WHERE code = ${stock.code} AND ref = ${`v2:${taggedId}`}`;
  assert.equal(taggedTriggers[0]!.n, 0);

  // 标题没点名但摘要明确点名（或代码整段匹配）的新闻仍能触发。
  const summaryId = `fp-summary-${T}`;
  const summaryAt = beijingAt("2026-12-18", "23:45");
  await sql`INSERT INTO articles (id, source_id, identity_key, url, title, discovered_at, timeline_at)
    VALUES (${summaryId}, ${sourceId}, ${summaryId}, ${`https://example.org/${summaryId}`}, '某新能源企业签署风电交易协议', ${summaryAt}, ${summaryAt})`;
  await sql`INSERT INTO publications (article_id, title, summary, source_id, channel, url, tags, discovered_at, timeline_at, published_at, sort_at)
    VALUES (${summaryId}, '某新能源企业签署风电交易协议', '龙源电力参与该项目并披露合同金额', ${sourceId}, 'news', ${`https://example.org/${summaryId}`},
      ${["订单"]}, ${summaryAt}, ${summaryAt}, ${summaryAt}, ${summaryAt})`;
  const summary = await runBrainJudgments([stock], new Date(summaryAt.getTime() + 60_000), {
    limit: 1, clock: () => new Date(summaryAt.getTime() + 60_000),
  });
  assert.equal(summary.created, 1);
  const summaryTriggers = await sql<{ ref: string }[]>`
    SELECT ref FROM brain_triggers WHERE code = ${stock.code} AND ref LIKE 'v2:%' ORDER BY id`;
  assert.deepEqual(summaryTriggers.map((row) => row.ref), [`v2:${explicitId}`, `v2:${summaryId}`]);
});

test("old abstain and old evidence-less judgments stay in the database but do not enter the public list or accuracy", async () => {
  const stock = { code: `H${T}`, name: "旧数据股份", industry: "测试行业", concepts: [] };
  const now = beijingAt("2026-12-18", "20:00");
  const oldAt = beijingAt("2026-12-15", "10:00");
  const [oldTrigger] = await sql<{ id: number }[]>`
    INSERT INTO brain_triggers (code, kind, ref, title, published_at, profile_text, discovered_at, processed_at)
    VALUES (${stock.code}, 'announcement', 'old-ann', '旧版公告', ${oldAt}, '旧档案', ${oldAt}, ${oldAt})
    RETURNING id`;
  await sql`INSERT INTO brain_judgments
    (code, version, trigger_id, created_at, direction, thesis, counter_evidence, conclusion, model, prompt_version)
    VALUES (${stock.code}, 1, ${oldTrigger!.id}, ${oldAt}, 'bearish', '旧版看空逻辑', '旧反证', '旧结论', 'old-model', 'brain-research@old')`;
  const [oldAbstainTrigger] = await sql<{ id: number }[]>`
    INSERT INTO brain_triggers (code, kind, ref, title, published_at, profile_text, discovered_at, processed_at)
    VALUES (${stock.code}, 'announcement', 'old-abstain', '旧弃权公告', ${oldAt}, '旧档案', ${oldAt}, ${oldAt})
    RETURNING id`;
  await sql`INSERT INTO brain_judgments
    (code, version, trigger_id, created_at, direction, thesis, counter_evidence, conclusion, model, prompt_version)
    VALUES (${stock.code}, 2, ${oldAbstainTrigger!.id}, ${oldAt}, 'abstain', '结论其实看多', '旧反证', '旧结论看多', 'old-model', 'brain-research@old')`;

  const onlyOld = await readBrainOverview([stock], 10, now);
  assert.equal(onlyOld.stocks[0]!.judgments.length, 0, "old records are hidden and the empty state is explicit");
  assert.equal(onlyOld.stocks[0]!.stats.total, 0);
  assert.equal(onlyOld.stocks[0]!.stats.horizons[0]!.accuracy, null);

  await seedBullishBars(stock.code);
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${stock.code}, 'new-ann', ${beijingAt("2026-12-18", "19:00")}, '旧数据股份关于回购的公告')`;
  const run = await runBrainJudgments([stock], now, { limit: 1, clock: () => now });
  assert.equal(run.created, 1);
  const overview = await readBrainOverview([stock], 10, now);
  assert.equal(overview.stocks[0]!.judgments.length, 1);
  assert.equal(overview.stocks[0]!.stats.total, 1);
  assert.equal(overview.stocks[0]!.stats.directional, 1);
  assert.equal(overview.stocks[0]!.stats.horizons[0]!.pending, 1);
  assert.equal(JSON.stringify(overview).includes("旧版看空逻辑"), false);
  const allRows = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM brain_judgments WHERE code = ${stock.code}`;
  assert.equal(allRows[0]!.n, 3, "old rows remain in the database");
});

test("missing data, conflicting signals and neutral price-volume evidence abstain without paying for a model call", async () => {
  const missing = { code: `N${T}`, name: "缺数据测试", industry: "测试", concepts: [] };
  const conflict = { code: `C${T}`, name: "冲突测试", industry: "测试", concepts: [] };
  const neutral = { code: `Z${T}`, name: "中性测试", industry: "测试", concepts: [] };
  const now = beijingAt("2026-12-18", "20:00");
  for (const [stock, id] of [[missing, "n-ann"], [conflict, "c-ann"], [neutral, "z-ann"]] as const) {
    await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
      VALUES (${stock.code}, ${id}, ${beijingAt("2026-12-18", "19:00")}, ${`${stock.name}关于回购的公告`})`;
  }
  await seedConflictBars(conflict.code);
  const dates = tradingDays("2026-12-18", 35);
  for (let i = 0; i < dates.length; i++) {
    const bench = 100 * (1 + i * 0.001);
    await upsertBar("000300", dates[i]!, bench, 100_000);
    await upsertBar(neutral.code, dates[i]!, 10 * (1 + i * 0.001), 1_000);
  }

  const before = requests.length;
  const run = await runBrainJudgments([missing, conflict, neutral], now, { limit: 3, clock: () => now });
  assert.equal(run.created, 3);
  assert.equal(requests.length, before, "a paid model call is not made when the frozen evidence cannot support a direction");
  const rows = await sql<{ code: string; direction: string; model: string; receipt_id: number | null }[]>`
    SELECT code, direction, model, receipt_id FROM brain_judgments
    WHERE code IN ${sql([missing.code, conflict.code, neutral.code])} ORDER BY code`;
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.direction === "abstain" && row.model === "rules:market-gate" && row.receipt_id === null));
  const market = await sql<{ code: string; snapshot: BrainMarketView }[]>`
    SELECT t.code, e.snapshot FROM brain_evidence e JOIN brain_triggers t ON t.id = e.trigger_id
    WHERE e.source_kind = 'market' AND t.code IN ${sql([missing.code, conflict.code, neutral.code])}`;
  assert.equal(market.find((row) => row.code === missing.code)!.snapshot.dataStatus, "insufficient");
  assert.ok(market.find((row) => row.code === conflict.code)!.snapshot.signals.conflicts.length > 0);
  assert.equal(market.find((row) => row.code === neutral.code)!.snapshot.dataStatus, "ok");
  const overview = await readBrainOverview([missing, conflict, neutral], 10, now);
  assert.ok(overview.stocks.every((stock) =>
    stock.judgments.length === 0 && stock.stats.total === 0 && stock.realizedStrength === null));
});

test("realized relative strength is recomputed from the latest closed bars with a recent public company event", async () => {
  const stock = { code: `L${T}`, name: "强弱股份", industry: "测试", concepts: [] };
  const now = beijingAt("2026-12-18", "20:00");
  await seedBullishBars(stock.code);
  const noEvent = await readBrainOverview([stock], 10, now);
  assert.equal(noEvent.stocks[0]!.realizedStrength, null, "no recent company event means no realized strength");
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${stock.code}, 'l-old', ${beijingAt("2026-11-30", "19:00")}, '强弱股份关于回购的旧公告')`;
  const stale = await readBrainOverview([stock], 10, now);
  assert.equal(stale.stocks[0]!.realizedStrength, null, "events older than 14 days are not used");
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${stock.code}, 'l-ann', ${beijingAt("2026-12-18", "19:00")}, '强弱股份关于回购股份的公告')`;
  const before = await readBrainOverview([stock], 10, now);
  const strength = before.stocks[0]!.realizedStrength;
  assert.ok(strength);
  assert.equal(strength.direction, "positive");
  assert.equal(strength.asOf, "2026-12-18");
  assert.equal(strength.market.dataStatus, "ok");
  assert.ok((strength.market.volumeChangePct ?? 0) > 0);
  assert.ok((strength.market.excess5d ?? 0) > 0);
  assert.ok((strength.market.excess20d ?? 0) > 0);
  assert.equal(strength.event.kind, "announcement");
  assert.equal(strength.event.title, "强弱股份关于回购股份的公告");
  assert.ok(strength.event.url?.endsWith(".PDF"));
  assert.equal(strength.event.publishedAt, beijingAt("2026-12-18", "19:00").toISOString());
  assert.equal(before.stocks[0]!.judgments.length, 0);
  assert.equal(before.stocks[0]!.stats.total, 0);
  const [counts] = await sql<{ triggers: number; judgments: number }[]>`
    SELECT (SELECT count(*)::int FROM brain_triggers WHERE code = ${stock.code}) AS triggers,
      (SELECT count(*)::int FROM brain_judgments WHERE code = ${stock.code}) AS judgments`;
  assert.deepEqual({ ...counts }, { triggers: 0, judgments: 0 }, "reading realized strength neither writes triggers nor predictions");

  const nextDate = "2026-12-21";
  await upsertBar("000300", nextDate, 100 * (1 + 35 * 0.0005), 130_000);
  await upsertBar(stock.code, nextDate, 10 * (1 + 35 * 0.003), 4_500);
  const intraday = await readBrainOverview([stock], 10, beijingAt("2026-12-21", "10:00"));
  assert.equal(intraday.stocks[0]!.realizedStrength?.asOf, "2026-12-18", "today's bar is only used after the close");
  const closed = await readBrainOverview([stock], 10, beijingAt("2026-12-21", "16:00"));
  assert.equal(closed.stocks[0]!.realizedStrength?.asOf, "2026-12-21", "the next read picks up the latest closed bar");
});

test("realized relative strength only uses articles that explicitly name the company, not entity tags alone", async () => {
  const stock = { code: `E${T}`, name: "徐工机械", topicSlug: "xcmg", industry: "工程机械", concepts: [] };
  const sourceId = `brain-realized-source-${T}`;
  const now = beijingAt("2026-12-18", "20:00");
  await seedBullishBars(stock.code);
  await sql`INSERT INTO sources (id, name, kind, tier) VALUES (${sourceId}, '强弱测试源', 'rss', 'T1')`;
  const addArticle = async (id: string, title: string, summary: string, tags: string[], at: Date) => {
    await sql`INSERT INTO articles (id, source_id, identity_key, url, title, discovered_at, timeline_at)
      VALUES (${id}, ${sourceId}, ${id}, ${`https://example.org/${id}`}, ${title}, ${at}, ${at})`;
    await sql`INSERT INTO publications (article_id, title, summary, source_id, channel, url, tags, discovered_at, timeline_at, published_at, sort_at)
      VALUES (${id}, ${title}, ${summary}, ${sourceId}, 'news', ${`https://example.org/${id}`}, ${tags}, ${at}, ${at}, ${at}, ${at})`;
  };
  const misTagged = `realized-tag-${T}`;
  await addArticle(misTagged, "国产算力报道", "产业链公司获订单", ["订单", "entity:xcmg"], beijingAt("2026-12-18", "16:00"));
  const withoutMention = await readBrainOverview([stock], 10, now);
  assert.equal(withoutMention.stocks[0]!.realizedStrength, null, "an entity tag without a title or summary mention is not a company event");
  const mentioned = `realized-mention-${T}`;
  await addArticle(mentioned, "工程机械企业获订单", "徐工机械披露中标金额", ["订单"], beijingAt("2026-12-18", "18:00"));
  const withMention = await readBrainOverview([stock], 10, now);
  assert.equal(withMention.stocks[0]!.realizedStrength?.event.ref, mentioned);
  assert.equal(withMention.stocks[0]!.realizedStrength?.event.url, `https://example.org/${mentioned}`);
});

test("each stock gets one baseline judgment for its latest valid event and older processed events are not rerun", async () => {
  const stock = { code: `R${T}`, name: "基线段股份", industry: "测试", concepts: [] };
  const now = beijingAt("2026-12-18", "20:00");
  await seedBullishBars(stock.code);
  const oldAt = beijingAt("2026-12-17", "10:00");
  const latestAt = beijingAt("2026-12-18", "19:00");
  await sql`INSERT INTO brain_triggers (code, kind, ref, title, published_at, profile_text, discovered_at, processed_at)
    VALUES (${stock.code}, 'announcement', 'old-processed', '旧版已处理公告', ${oldAt}, '档案', ${oldAt}, ${oldAt}), 
           (${stock.code}, 'announcement', 'old-processed-2', '旧版已处理公告2', ${oldAt}, '档案', ${oldAt}, ${oldAt})`;
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title) VALUES
    (${stock.code}, 'r-older', ${oldAt}, '基线段股份旧公告'),
    (${stock.code}, 'r-latest', ${latestAt}, '基线段股份最新公告')`;

  const first = await runBrainJudgments([stock], now, { limit: 1, clock: () => now });
  assert.equal(first.created, 1);
  const refs = await sql<{ ref: string }[]>`
    SELECT ref FROM brain_triggers WHERE code = ${stock.code} AND ref LIKE 'v2:%' ORDER BY id`;
  assert.deepEqual(refs.map((row) => row.ref), ["v2:r-latest"], "only the latest valid event is re-judged once");

  const repeat = await runBrainJudgments([stock], now, { limit: 1, clock: () => now });
  assert.equal(repeat.created, 0, "repeated runs do not pay again");

  const newerAt = beijingAt("2026-12-18", "21:00");
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${stock.code}, 'r-newer', ${newerAt}, '基线段股份新增公告')`;
  const next = await runBrainJudgments([stock], new Date(newerAt.getTime() + 60_000), { limit: 1, clock: () => new Date(newerAt.getTime() + 60_000) });
  assert.equal(next.created, 1);
  const refsAfter = await sql<{ ref: string }[]>`
    SELECT ref FROM brain_triggers WHERE code = ${stock.code} AND ref LIKE 'v2:%' ORDER BY id`;
  assert.deepEqual(refsAfter.map((row) => row.ref), ["v2:r-latest", "v2:r-newer"]);
});

test("a model direction with no supporting frozen metric is converted to abstain and hidden", async () => {
  const stock = { code: `U${T}`, name: "反向股份", industry: "测试", concepts: [] };
  const now = beijingAt("2026-12-18", "20:00");
  const dates = tradingDays("2026-12-18", 35);
  for (let i = 0; i < dates.length; i++) {
    await upsertBar("000300", dates[i]!, 100 * (1 + i * 0.002), 100_000);
    await upsertBar(stock.code, dates[i]!, 10 * (1 - i * 0.001), 1_000);
  }
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${stock.code}, 'u-ann', ${beijingAt("2026-12-18", "19:00")}, '反向股份关于回购的公告')`;
  stubDirection = "bullish";
  try {
    const run = await runBrainJudgments([stock], now, { limit: 1, clock: () => now });
    assert.equal(run.created, 1);
  } finally {
    stubDirection = "bullish";
  }
  const [judgment] = await sql<{ direction: string; thesis: string }[]>`
    SELECT direction, thesis FROM brain_judgments WHERE code = ${stock.code}`;
  assert.equal(judgment!.direction, "abstain");
  assert.ok(judgment!.thesis.includes("没有同向支持"));
  const overview = await readBrainOverview([stock], 10, now);
  assert.equal(overview.stocks[0]!.judgments.length, 0);
});

test("withdrawn context evidence leaves public judgments without dropping their announcement trigger", async () => {
  const stock = { code: `W${T}`, name: "撤回股份", industry: "测试行业", concepts: ["测试概念"] };
  const sourceId = `brain-ctx-source-${T}`;
  const articleId = `brain-ctx-article-${T}`;
  const at = beijingAt("2026-12-18", "15:00");
  const now = beijingAt("2026-12-18", "20:00");
  await seedBullishBars(stock.code);
  await sql`INSERT INTO sources (id, name, kind, tier) VALUES (${sourceId}, '研判上下文源', 'rss', 'T1')`;
  await sql`INSERT INTO articles (id, source_id, identity_key, url, title, discovered_at, timeline_at)
    VALUES (${articleId}, ${sourceId}, ${articleId}, ${`https://example.org/${articleId}`}, '撤回股份拿到大单', ${at}, ${at})`;
  await sql`INSERT INTO publications (article_id, title, summary, source_id, channel, url, tags, discovered_at, timeline_at, published_at, sort_at)
    VALUES (${articleId}, '撤回股份拿到大单', '大单摘要', ${sourceId}, 'news', ${`https://example.org/${articleId}`},
      ${["订单"]}, ${at}, ${at}, ${at}, ${at})`;
  await sql`INSERT INTO watchlist_relevance (article_id, code, score, model)
    VALUES (${articleId}, ${stock.code}, 0.7, 'test/model')`;
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${stock.code}, 'ctx-ann', ${beijingAt("2026-12-18", "19:00")}, '撤回股份关于回购的公告')`;
  const run = await runBrainJudgments([stock], now, { limit: 1, clock: () => now });
  assert.equal(run.created, 1);
  const before = await readBrainOverview([stock], 10, now);
  assert.equal(before.stocks[0]!.judgments[0]!.triggerKind, "announcement");
  assert.ok(before.stocks[0]!.judgments[0]!.evidence.some((row) => row.kind === "article" && row.ref === articleId));
  await sql`UPDATE publications SET visibility = 'withdrawn' WHERE article_id = ${articleId}`;
  const after = await readBrainOverview([stock], 10, now);
  assert.equal(after.stocks[0]!.judgments.length, 1);
  assert.equal(after.stocks[0]!.judgments[0]!.evidence.some((row) => row.kind === "article"), false);
  assert.equal(JSON.stringify(after).includes("撤回股份拿到大单"), false);
});

test("model calls stay off when MODEL_CALLS_ENABLED is false", async () => {
  const stock = { code: `O${T}`, name: "关闭股份", industry: "测试", concepts: [] };
  const now = beijingAt("2026-12-18", "20:00");
  await sql`INSERT INTO watchlist_announcements (code, announcement_id, published_at, title)
    VALUES (${stock.code}, 'off-ann', ${beijingAt("2026-12-18", "19:00")}, '关闭股份关于回购的公告')`;
  const before = requests.length;
  const previous = process.env.MODEL_CALLS_ENABLED;
  process.env.MODEL_CALLS_ENABLED = "false";
  try {
    const result = await runBrainJudgments([stock], now, { limit: 1, clock: () => now });
    assert.deepEqual(result, { created: 0, skipped: "model-calls-off" });
    assert.equal(requests.length, before);
    const triggers = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM brain_triggers WHERE code = ${stock.code}`;
    assert.equal(triggers[0]!.n, 0);
  } finally {
    process.env.MODEL_CALLS_ENABLED = previous;
  }
});

test("public API reads without login, requires CSRF and same-origin JSON for writes, and keeps versions with audit", async () => {
  const app = Fastify();
  brainServer(ALL_STOCKS).http?.(app);
  try {
    const oldAdmin = await app.inject("/api/admin/brain");
    assert.equal(oldAdmin.statusCode, 404, "the old brain admin endpoint is gone");

    const ok = await app.inject("/api/site/brain");
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers["cache-control"], "private, no-store");
    const body = ok.json() as BrainPageData;
    assert.ok(body.stocks.some((stock) => stock.code === CODE));
    assert.ok(typeof body.csrf === "string" && body.csrf.length > 20);
    assert.equal(JSON.stringify(body).includes("receipt"), false);

    const topic = await app.inject("/api/site/brain/test-stock");
    assert.equal(topic.statusCode, 200);
    assert.equal(topic.headers["cache-control"], "private, no-store");
    const topicBody = topic.json() as { stock: { code: string }; csrf: string };
    assert.equal(topicBody.stock.code, CODE);
    assert.ok(typeof topicBody.csrf === "string" && topicBody.csrf.length > 20);
    assert.equal(JSON.stringify(topicBody).includes(CODE2), false, "topic read only returns the matched stock");
    assert.equal((await app.inject("/api/site/brain/unknown-topic")).statusCode, 404);

    const noCsrf = await app.inject({
      method: "POST", url: "/api/site/brain/profiles",
      payload: { code: CODE, logic: "没有令牌的逻辑" },
    });
    assert.equal(noCsrf.statusCode, 403);

    const crossSite = await app.inject({
      method: "POST", url: "/api/site/brain/profiles",
      headers: { "x-csrf-token": body.csrf, origin: "https://evil.example" },
      payload: { code: CODE, logic: "跨站提交的逻辑" },
    });
    assert.equal(crossSite.statusCode, 403);

    const invalid = await app.inject({
      method: "POST", url: "/api/site/brain/profiles",
      headers: { "x-csrf-token": body.csrf },
      payload: { code: CODE, logic: "   " },
    });
    assert.equal(invalid.statusCode, 400);

    const unknown = await app.inject({
      method: "POST", url: "/api/site/brain/profiles",
      headers: { "x-csrf-token": body.csrf },
      payload: { code: "000000", logic: "未知股票的逻辑" },
    });
    assert.equal(unknown.statusCode, 404);

    const saved = await app.inject({
      method: "POST", url: "/api/site/brain/profiles",
      headers: { "x-csrf-token": body.csrf },
      payload: { code: CODE, logic: "通过公开接口追加的逻辑" },
    });
    assert.equal(saved.statusCode, 200);
    const version = (saved.json() as { version: number }).version;
    assert.ok(version >= 3);
    const rows = await sql<{ logic: string; created_by: string }[]>`
      SELECT logic, created_by FROM brain_profiles WHERE code = ${CODE} ORDER BY version DESC LIMIT 1`;
    assert.equal(rows[0]!.logic, "通过公开接口追加的逻辑");
    assert.equal(rows[0]!.created_by, "public");
    const auditRows = await sql<{ actor: string }[]>`
      SELECT actor FROM audit_log WHERE action = 'brain.profile' AND subject = ${`brain:${CODE}`} ORDER BY id DESC LIMIT 1`;
    assert.equal(auditRows[0]!.actor, "public");

    const refreshed = await app.inject("/api/site/brain");
    const next = refreshed.json() as BrainPageData;
    assert.ok(next.stocks.find((stock) => stock.code === CODE)?.profileText.includes("通过公开接口追加的逻辑"));
    const second = await app.inject({
      method: "POST", url: "/api/site/brain/profiles",
      headers: { "x-csrf-token": next.csrf },
      payload: { code: CODE, logic: "公开接口第二版" },
    });
    assert.equal(second.statusCode, 200);
  } finally {
    await app.close();
  }
});
