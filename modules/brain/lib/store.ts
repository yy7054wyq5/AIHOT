// 个股研判的存储：长期档案按版本追加，触发和证据快照只写不改，判断按股票版本号追加，复盘结果单独存。
import { sql } from "@aihot/backend/db";
import { audit } from "@aihot/backend/audit";
import { completeReceipt } from "@aihot/backend/providers/receipts";
import { itemAvailability } from "@aihot/backend/publication/availability";
import { beijingDate } from "@aihot/contracts/time";
import { HORIZONS, summarizeChecks, type PriceBar } from "./outcomes.ts";
import { composeProfileText, latestProfile, type BrainStock, type ProfileVersion } from "./profile.ts";
import { articleMatchesCompany, stockIdentity } from "./identity.ts";
import {
  BENCHMARK_CODE, buildMarketSnapshot, hasDirectionalEvidence, isMarketSnapshot, realizedStrengthDirection,
  type MarketBar,
} from "./market.ts";
import type {
  BrainCheckStatus, BrainCheckView, BrainDirection, BrainEvidenceView, BrainHorizon,
  BrainHorizonStats, BrainJudgmentView, BrainMarketView, BrainOverview, BrainRealizedStrengthView, BrainStockView,
} from "../web/api-types.ts";

export const EVIDENCE_RELATED_MIN_SCORE = 0.55;
const EVIDENCE_WINDOW_DAYS = 30;
const BACKGROUND_EVIDENCE_LIMIT = 3;
/** 已实现相对强弱必须搭配最近 14 天内的可公开公司事件。 */
export const COMPANY_EVENT_WINDOW_DAYS = 14;
/** 新版研判的触发键前缀：不删旧记录，用一套新的键给每股最近一个有效事件做一次新研判。 */
export const RESEARCH_REF_PREFIX = "v2:";
export const researchRef = (ref: string): string =>
  ref.startsWith(RESEARCH_REF_PREFIX) ? ref : `${RESEARCH_REF_PREFIX}${ref}`;
export const originalRef = (ref: string): string =>
  ref.startsWith(RESEARCH_REF_PREFIX) ? ref.slice(RESEARCH_REF_PREFIX.length) : ref;

export interface HistoryEntry {
  version: number;
  createdAt: string;
  direction: BrainDirection;
  thesis: string;
  counterEvidence: string;
  conclusion: string;
  checks: Array<{ horizon: number; status: string; excess: number | null }>;
}

export interface EvidenceInput {
  kind: string;
  ref: string;
  title: string;
  url: string | null;
  publishedAt: Date;
  snapshot: Record<string, unknown>;
}

export interface TriggerRow {
  id: number;
  code: string;
  kind: string;
  ref: string;
  title: string;
  url: string | null;
  publishedAt: Date;
  profileText: string;
  profileVersion: number | null;
  history: HistoryEntry[];
  discoveredAt: Date;
  processedAt: Date | null;
  judgmentId: number | null;
}

export function announcementEvidenceUrl(id: string, at: Date): string {
  return `https://static.cninfo.com.cn/finalpage/${beijingDate(at)}/${id}.PDF`;
}

export function triggerKey(code: string, kind: string, ref: string): string {
  return `${code}|${kind}|${ref}`;
}

export async function readProfileVersions(codes: readonly string[]): Promise<Map<string, ProfileVersion[]>> {
  const out = new Map<string, ProfileVersion[]>();
  if (!codes.length) return out;
  const rows = await sql<{ code: string; version: number; logic: string; created_by: string; created_at: Date }[]>`
    SELECT code, version, logic, created_by, created_at
    FROM brain_profiles WHERE code IN ${sql(codes)} ORDER BY code, version`;
  for (const row of rows) {
    const list = out.get(row.code) ?? [];
    list.push({
      version: row.version,
      logic: row.logic,
      createdBy: row.created_by,
      createdAt: new Date(row.created_at).toISOString(),
    });
    out.set(row.code, list);
  }
  return out;
}

/** 追加一版投资逻辑；旧版本不覆盖，同时写审计记录。 */
export async function saveBrainProfile(code: string, logic: string, actor: string, now = new Date()): Promise<number> {
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`brain-profile:${code}`}))`;
    const [latest] = await tx<{ version: number | null }[]>`
      SELECT max(version) AS version FROM brain_profiles WHERE code = ${code}`;
    const version = (latest?.version ?? 0) + 1;
    await tx`
      INSERT INTO brain_profiles (code, version, logic, created_by, created_at)
      VALUES (${code}, ${version}, ${logic}, ${actor}, ${now})`;
    await audit(actor, "brain.profile", `brain:${code}`, null,
      latest?.version ? { version: latest.version } : null, { version, logic }, { db: tx });
    return version;
  });
}

export async function existingTriggerKeys(codes: readonly string[]): Promise<Set<string>> {
  if (!codes.length) return new Set();
  const rows = await sql<{ code: string; kind: string; ref: string }[]>`
    SELECT code, kind, ref FROM brain_triggers WHERE code IN ${sql(codes)}`;
  return new Set(rows.map((row) => triggerKey(row.code, row.kind, row.ref)));
}

export async function countPendingTriggers(codes: readonly string[]): Promise<number> {
  if (!codes.length) return 0;
  const [row] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM brain_triggers
    WHERE code IN ${sql(codes)} AND processed_at IS NULL AND ref LIKE ${`${RESEARCH_REF_PREFIX}%`}`;
  return row?.n ?? 0;
}

export async function readPendingTriggers(codes: readonly string[], limit: number): Promise<TriggerRow[]> {
  if (!codes.length || limit <= 0) return [];
  const rows = await sql<{
    id: number; code: string; kind: string; ref: string; title: string; url: string | null; published_at: Date;
    profile_text: string; profile_version: number | null; history: HistoryEntry[]; discovered_at: Date;
    processed_at: Date | null; judgment_id: number | null;
  }[]>`
    SELECT id, code, kind, ref, title, url, published_at, profile_text, profile_version, history,
      discovered_at, processed_at, judgment_id
    FROM brain_triggers
    WHERE code IN ${sql(codes)} AND processed_at IS NULL AND ref LIKE ${`${RESEARCH_REF_PREFIX}%`}
    ORDER BY id DESC LIMIT ${limit}`;
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    kind: row.kind,
    ref: row.ref,
    title: row.title,
    url: row.url,
    publishedAt: row.published_at,
    profileText: row.profile_text,
    profileVersion: row.profile_version,
    history: row.history ?? [],
    discoveredAt: row.discovered_at,
    processedAt: row.processed_at,
    judgmentId: row.judgment_id,
  }));
}

export async function insertTriggerWithEvidence(input: {
  stock: BrainStock;
  candidate: EvidenceInput;
  evidence: readonly EvidenceInput[];
  profileText: string;
  profileVersion: number | null;
  history: readonly HistoryEntry[];
  now: Date;
}): Promise<number | null> {
  const { candidate, stock, now } = input;
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`
      INSERT INTO brain_triggers
        (code, kind, ref, title, url, published_at, profile_text, profile_version, history, discovered_at)
      VALUES (${stock.code}, ${candidate.kind}, ${researchRef(candidate.ref)}, ${candidate.title}, ${candidate.url},
        ${candidate.publishedAt}, ${input.profileText}, ${input.profileVersion}, ${sql.json(input.history as never)}, ${now})
      ON CONFLICT (code, kind, ref) DO NOTHING
      RETURNING id`;
    if (!row) return null;
    for (const item of input.evidence) {
      await tx`
        INSERT INTO brain_evidence
          (trigger_id, source_kind, source_ref, title, url, published_at, snapshot, captured_at)
        VALUES (${row.id}, ${item.kind}, ${item.ref}, ${item.title}, ${item.url}, ${item.publishedAt},
          ${sql.json(item.snapshot as never)}, ${now})
        ON CONFLICT (trigger_id, source_kind, source_ref) DO NOTHING`;
    }
    return row.id;
  });
}

export async function readTriggerEvidence(triggerId: number): Promise<BrainEvidenceView[]> {
  const rows = await sql<{
    source_kind: string; source_ref: string; title: string; url: string | null; published_at: Date | null;
    snapshot: unknown; captured_at: Date;
  }[]>`
    SELECT source_kind, source_ref, title, url, published_at, snapshot, captured_at
    FROM brain_evidence WHERE trigger_id = ${triggerId}
    ORDER BY published_at DESC NULLS LAST, id`;
  return rows.map((row) => ({
    kind: row.source_kind,
    ref: row.source_ref,
    title: row.title,
    url: row.url,
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
    snapshot: row.snapshot,
    capturedAt: new Date(row.captured_at).toISOString(),
  }));
}

export async function readJudgmentHistory(code: string, limit = 5): Promise<HistoryEntry[]> {
  const rows = await sql<{
    id: number; version: number; created_at: Date; direction: BrainDirection; thesis: string;
    counter_evidence: string; conclusion: string;
  }[]>`
    SELECT j.id, j.version, j.created_at, j.direction, j.thesis, j.counter_evidence, j.conclusion
    FROM brain_judgments j
    WHERE j.code = ${code}
      AND EXISTS (SELECT 1 FROM brain_evidence e WHERE e.trigger_id = j.trigger_id AND e.source_kind = 'market')
    ORDER BY j.version DESC LIMIT ${limit}`;
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const checks = await sql<{ judgment_id: number; horizon: number; status: string; excess: number | null }[]>`
    SELECT judgment_id, horizon, status, excess FROM brain_checks
    WHERE judgment_id IN ${sql(ids)} ORDER BY judgment_id, horizon`;
  return rows.map((row) => ({
    version: row.version,
    createdAt: new Date(row.created_at).toISOString(),
    direction: row.direction,
    thesis: row.thesis,
    counterEvidence: row.counter_evidence,
    conclusion: row.conclusion,
    checks: checks.filter((check) => check.judgment_id === row.id).map((check) => ({
      horizon: check.horizon,
      status: check.status,
      excess: check.excess,
    })),
  }));
}

export interface ArticleEvidenceRow {
  article_id: string; title: string; summary: string | null; url: string; tags: string[]; score: number | null; published_at: Date;
}

function articleEvidence(row: ArticleEvidenceRow, kind: "article" | "industry"): EvidenceInput {
  return {
    kind,
    ref: row.article_id,
    title: row.title,
    url: row.url,
    publishedAt: row.published_at,
    snapshot: {
      articleId: row.article_id,
      title: row.title,
      summary: row.summary,
      url: row.url,
      tags: row.tags,
      score: row.score,
      publishedAt: row.published_at.toISOString(),
      background: kind === "industry",
    },
  };
}

/** 标题或摘要明确点名这只自选股的近期公开新闻；entity 标签不单独作为依据。 */
export async function readRecentCompanyArticles(
  stock: BrainStock,
  since: Date,
  now: Date,
  limit: number,
): Promise<ArticleEvidenceRow[]> {
  const identity = stockIdentity(stock);
  const patterns = [...new Set([...identity.names, ...identity.codes])].map((name) => `%${name}%`);
  const mentionCondition = patterns.length
    ? sql`(coalesce(p.title, a.title) ILIKE ANY(${patterns}::text[]) OR coalesce(p.summary, '') ILIKE ANY(${patterns}::text[]))`
    : sql`false`;
  const rows = await sql<ArticleEvidenceRow[]>`
    SELECT p.article_id, coalesce(p.title, a.title) AS title, p.summary, p.url, p.tags,
      (SELECT max(r.score) FROM watchlist_relevance r WHERE r.article_id = p.article_id AND r.code = ${stock.code}) AS score,
      coalesce(p.published_at, p.timeline_at) AS published_at
    FROM publications p
    JOIN articles a ON a.id = p.article_id
    WHERE p.visibility = 'public'
      AND coalesce(p.published_at, p.timeline_at) >= ${since}
      AND coalesce(p.published_at, p.timeline_at) <= ${now}
      AND ${mentionCondition}
    ORDER BY published_at DESC, p.article_id DESC
    LIMIT ${Math.max(limit * 3, 10)}`;
  return rows.filter((row) => articleMatchesCompany(row, identity)).slice(0, limit);
}

/** 最近两周内的公开公司事件：公司公告，或标题/摘要明确点名公司的新闻，新的在前。 */
export async function readRecentCompanyEvents(
  stock: BrainStock,
  now: Date,
  limit = 5,
): Promise<Array<{ kind: "announcement" | "article"; ref: string; title: string; url: string | null; publishedAt: Date }>> {
  const since = new Date(now.getTime() - COMPANY_EVENT_WINDOW_DAYS * 86_400_000);
  const announcements = await sql<{ announcement_id: string; title: string; published_at: Date }[]>`
    SELECT announcement_id, title, published_at FROM watchlist_announcements
    WHERE code = ${stock.code} AND title IS NOT NULL AND title <> ''
      AND published_at >= ${since} AND published_at <= ${now}
    ORDER BY published_at DESC, announcement_id DESC LIMIT ${limit}`;
  const articles = await readRecentCompanyArticles(stock, since, now, limit);
  return [
    ...announcements.map((row) => ({
      kind: "announcement" as const,
      ref: row.announcement_id,
      title: row.title,
      url: announcementEvidenceUrl(row.announcement_id, row.published_at),
      publishedAt: row.published_at,
    })),
    ...articles.map((row) => ({
      kind: "article" as const,
      ref: row.article_id,
      title: row.title,
      url: row.url,
      publishedAt: row.published_at,
    })),
  ].sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()
    || (a.kind === "announcement" ? -1 : 1) - (b.kind === "announcement" ? -1 : 1));
}

/** 和这次触发同股的近期公告、明确相关新闻，以及只作背景的行业报道；快照会连同来源一起留存。 */
export async function readRecentEvidence(stock: BrainStock, now: Date, limit = 5): Promise<EvidenceInput[]> {
  const since = new Date(now.getTime() - EVIDENCE_WINDOW_DAYS * 86_400_000);
  const announcements = await sql<{
    announcement_id: string; title: string; published_at: Date; metrics: Record<string, unknown> | null;
  }[]>`
    SELECT announcement_id, title, published_at, metrics FROM watchlist_announcements
    WHERE code = ${stock.code} AND title IS NOT NULL AND title <> ''
      AND published_at >= ${since} AND published_at <= ${now}
    ORDER BY published_at DESC LIMIT ${limit}`;
  const companyArticles = await readRecentCompanyArticles(stock, since, now, limit);
  const companyIds = new Set(companyArticles.map((row) => row.article_id));
  const backgroundRows = await sql<ArticleEvidenceRow[]>`
    WITH scored AS (
      SELECT article_id, max(score) AS score FROM watchlist_relevance
      WHERE code = ${stock.code} AND score >= ${EVIDENCE_RELATED_MIN_SCORE}
      GROUP BY article_id
    )
    SELECT s.article_id, coalesce(p.title, a.title) AS title, p.summary, p.url, p.tags, s.score,
      coalesce(p.published_at, p.timeline_at) AS published_at
    FROM scored s
    JOIN publications p ON p.article_id = s.article_id
    JOIN articles a ON a.id = s.article_id
    WHERE p.visibility = 'public'
      AND coalesce(p.published_at, p.timeline_at) >= ${since}
      AND coalesce(p.published_at, p.timeline_at) <= ${now}
    ORDER BY published_at DESC LIMIT ${limit * 2}`;
  const identity = stockIdentity(stock);
  const background = backgroundRows
    .filter((row) => !companyIds.has(row.article_id) && !articleMatchesCompany(row, identity))
    .slice(0, BACKGROUND_EVIDENCE_LIMIT);
  const evidence: EvidenceInput[] = [
    ...announcements.map((row) => ({
      kind: "announcement",
      ref: row.announcement_id,
      title: row.title,
      url: announcementEvidenceUrl(row.announcement_id, row.published_at),
      publishedAt: row.published_at,
      snapshot: {
        announcementId: row.announcement_id,
        title: row.title,
        publishedAt: row.published_at.toISOString(),
        metrics: row.metrics,
      },
    })),
    ...companyArticles.map((row) => articleEvidence(row, "article")),
    ...background.map((row) => articleEvidence(row, "industry")),
  ];
  return evidence.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
}

export interface JudgmentInput {
  triggerId: number;
  code: string;
  direction: BrainDirection;
  thesis: string;
  counterEvidence: string;
  conclusion: string;
  model: string;
  receiptId: number | null;
  promptVersion: string;
  createdAt: Date;
}

/** 追加一条判断，版本号按股票递增，并记下触发已处理；同一个触发只写一次。 */
export async function insertBrainJudgment(input: JudgmentInput): Promise<{ id: number; version: number } | null> {
  return sql.begin(async (tx) => {
    const [trigger] = await tx<{ id: number; processed_at: Date | null }[]>`
      SELECT id, processed_at FROM brain_triggers WHERE id = ${input.triggerId} FOR UPDATE`;
    if (!trigger || trigger.processed_at) return null;
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`brain-judgment:${input.code}`}))`;
    const [latest] = await tx<{ version: number | null }[]>`
      SELECT max(version) AS version FROM brain_judgments WHERE code = ${input.code}`;
    const version = (latest?.version ?? 0) + 1;
    const [row] = await tx<{ id: number; version: number }[]>`
      INSERT INTO brain_judgments
        (code, version, trigger_id, created_at, direction, thesis, counter_evidence, conclusion, model, receipt_id, prompt_version)
      VALUES (${input.code}, ${version}, ${input.triggerId}, ${input.createdAt}, ${input.direction}, ${input.thesis},
        ${input.counterEvidence}, ${input.conclusion}, ${input.model}, ${input.receiptId}, ${input.promptVersion})
      RETURNING id, version`;
    await tx`UPDATE brain_triggers SET processed_at = ${input.createdAt}, judgment_id = ${row!.id} WHERE id = ${input.triggerId}`;
    if (input.receiptId !== null) await completeReceipt(tx, input.receiptId);
    return row!;
  });
}

export async function readDirectionalJudgments(codes: readonly string[]): Promise<Array<{
  id: number; code: string; createdAt: Date; direction: Exclude<BrainDirection, "abstain">;
}>> {
  if (!codes.length) return [];
  const rows = await sql<{ id: number; code: string; created_at: Date; direction: Exclude<BrainDirection, "abstain"> }[]>`
    SELECT id, code, created_at, direction FROM brain_judgments
    WHERE code IN ${sql(codes)} AND direction <> 'abstain' ORDER BY id`;
  return rows.map((row) => ({ id: row.id, code: row.code, createdAt: row.created_at, direction: row.direction }));
}

export async function saveBrainCheck(judgmentId: number, check: BrainCheckView, now: Date): Promise<void> {
  await sql`
    INSERT INTO brain_checks
      (judgment_id, horizon, status, base_date, target_date, base_close, target_close, bench_base_close,
       bench_target_close, stock_return, bench_return, excess, evaluated_at)
    VALUES (${judgmentId}, ${check.horizon}, ${check.status}, ${check.baseDate}, ${check.targetDate}, ${check.baseClose},
      ${check.targetClose}, ${check.benchBaseClose}, ${check.benchTargetClose}, ${check.stockReturn}, ${check.benchReturn},
      ${check.excess}, ${now})
    ON CONFLICT (judgment_id, horizon) DO UPDATE SET
      status = excluded.status, base_date = excluded.base_date, target_date = excluded.target_date,
      base_close = excluded.base_close, target_close = excluded.target_close,
      bench_base_close = excluded.bench_base_close, bench_target_close = excluded.bench_target_close,
      stock_return = excluded.stock_return, bench_return = excluded.bench_return, excess = excluded.excess,
      evaluated_at = excluded.evaluated_at
    WHERE brain_checks.status IN ('pending', 'no_data')`;
}

export async function readDailyCloses(codes: readonly string[]): Promise<Map<string, PriceBar[]>> {
  const out = new Map<string, PriceBar[]>();
  if (!codes.length) return out;
  const rows = await sql<{ code: string; trade_date: string; close: number }[]>`
    SELECT code, to_char(trade_date, 'YYYY-MM-DD') AS trade_date, close
    FROM watchlist_daily WHERE code IN ${sql(codes)} ORDER BY code, trade_date`;
  for (const row of rows) {
    const list = out.get(row.code) ?? [];
    list.push({ date: row.trade_date, close: row.close });
    out.set(row.code, list);
  }
  return out;
}

/** 判断前的量价快照要用到成交量，和复盘用的收盘价读取分开。 */
export async function readMarketBars(codes: readonly string[]): Promise<Map<string, MarketBar[]>> {
  const out = new Map<string, MarketBar[]>();
  if (!codes.length) return out;
  const rows = await sql<{
    code: string; trade_date: string; close: number; volume_lots: number | null; turnover_rate: number | null;
  }[]>`
    SELECT code, to_char(trade_date, 'YYYY-MM-DD') AS trade_date, close, volume_lots, turnover_rate
    FROM watchlist_daily WHERE code IN ${sql(codes)} ORDER BY code, trade_date`;
  for (const row of rows) {
    const list = out.get(row.code) ?? [];
    list.push({
      date: row.trade_date, close: row.close, volumeLots: row.volume_lots, turnoverRate: row.turnover_rate,
    });
    out.set(row.code, list);
  }
  return out;
}

const emptyCheck = (horizon: BrainHorizon): BrainCheckView => ({
  horizon, status: "pending", baseDate: null, targetDate: null, baseClose: null, targetClose: null,
  benchBaseClose: null, benchTargetClose: null, stockReturn: null, benchReturn: null, excess: null, evaluatedAt: null,
});

interface OverviewJudgmentRow {
  id: number; code: string; version: number; created_at: Date; direction: BrainDirection;
  thesis: string; counter_evidence: string; conclusion: string; trigger_id: number; trigger_kind: string;
  trigger_ref: string; trigger_title: string; trigger_url: string | null; trigger_published_at: Date;
}

/** 公开页要的全部数据：每只自选股的档案、最近判断、证据快照和复盘结果。 */
export async function readBrainOverview(stocks: readonly BrainStock[], limitPerStock = 100, now = new Date()): Promise<BrainOverview> {
  const codes = stocks.map((stock) => stock.code);
  const profiles = await readProfileVersions(codes);
  const judgments: OverviewJudgmentRow[] = codes.length ? await sql<OverviewJudgmentRow[]>`
    SELECT * FROM (
      SELECT j.id, j.code, j.version, j.created_at, j.direction, j.thesis, j.counter_evidence, j.conclusion,
        j.trigger_id,
        t.kind AS trigger_kind, t.ref AS trigger_ref, t.title AS trigger_title, t.url AS trigger_url,
        t.published_at AS trigger_published_at,
        row_number() OVER (PARTITION BY j.code ORDER BY j.version DESC) AS rn
      FROM brain_judgments j JOIN brain_triggers t ON t.id = j.trigger_id
      WHERE j.code IN ${sql(codes)}
    ) ranked WHERE rn <= ${limitPerStock}
    ORDER BY code, version DESC` : [];
  const triggerIds = [...new Set(judgments.map((judgment) => judgment.trigger_id))];
  const judgmentIds = judgments.map((judgment) => judgment.id);
  const evidenceRows = triggerIds.length ? await sql<{
    trigger_id: number; source_kind: string; source_ref: string; title: string; url: string | null;
    published_at: Date | null; snapshot: unknown; captured_at: Date;
  }[]>`
    SELECT trigger_id, source_kind, source_ref, title, url, published_at, snapshot, captured_at
    FROM brain_evidence WHERE trigger_id IN ${sql(triggerIds)}
    ORDER BY trigger_id, published_at DESC NULLS LAST, id` : [];
  const checkRows = judgmentIds.length ? await sql<{
    judgment_id: number; horizon: number; status: BrainCheckStatus;
    base_date: string | null; target_date: string | null; base_close: number | null; target_close: number | null;
    bench_base_close: number | null; bench_target_close: number | null; stock_return: number | null;
    bench_return: number | null; excess: number | null; evaluated_at: Date;
  }[]>`
    SELECT judgment_id, horizon, status,
      to_char(base_date, 'YYYY-MM-DD') AS base_date, to_char(target_date, 'YYYY-MM-DD') AS target_date,
      base_close, target_close, bench_base_close, bench_target_close, stock_return, bench_return, excess, evaluated_at
    FROM brain_checks WHERE judgment_id IN ${sql(judgmentIds)}
    ORDER BY judgment_id, horizon` : [];

  // 冻结快照里的文章引用按当前公开状态过滤：撤回或下架的文章不再出现在公开研判里。
  const isArticleEvidence = (kind: string) => kind === "article" || kind === "industry";
  const articleRefs = new Set<string>();
  for (const judgment of judgments) {
    if (judgment.trigger_kind === "article") articleRefs.add(originalRef(judgment.trigger_ref));
  }
  for (const row of evidenceRows) if (isArticleEvidence(row.source_kind)) articleRefs.add(row.source_ref);

  // 已实现相对强弱不读旧判断，只用最新已收盘日线和最近 14 天的可公开公司事件在本次读取时重新计算。
  const marketBars = codes.length ? await readMarketBars([BENCHMARK_CODE, ...codes]) : new Map<string, MarketBar[]>();
  const benchmarkBars = marketBars.get(BENCHMARK_CODE) ?? [];
  const realizedCandidates = new Map<string, BrainRealizedStrengthView>();
  for (const stock of stocks) {
    const snapshot = buildMarketSnapshot({
      code: stock.code,
      stockBars: marketBars.get(stock.code) ?? [],
      benchmarkBars,
      now,
    });
    const direction = realizedStrengthDirection(snapshot);
    if (!direction || !snapshot.asOf) continue;
    const [event] = await readRecentCompanyEvents(stock, now, 1);
    if (!event) continue;
    if (event.kind === "article") articleRefs.add(event.ref);
    realizedCandidates.set(stock.code, {
      direction,
      asOf: snapshot.asOf,
      market: snapshot,
      event: {
        kind: event.kind,
        ref: event.ref,
        title: event.title,
        url: event.url,
        publishedAt: event.publishedAt.toISOString(),
      },
      computedAt: now.toISOString(),
    });
  }
  const publicArticles = await publicArticleIds([...articleRefs]);
  for (const [code, candidate] of realizedCandidates) {
    if (candidate.event.kind === "article" && !publicArticles.has(candidate.event.ref)) realizedCandidates.delete(code);
  }

  const evidenceByTrigger = new Map<number, BrainEvidenceView[]>();
  const marketByTrigger = new Map<number, BrainMarketView>();
  for (const row of evidenceRows) {
    if (isArticleEvidence(row.source_kind) && !publicArticles.has(row.source_ref)) continue;
    if (row.source_kind === "market" && isMarketSnapshot(row.snapshot)) marketByTrigger.set(row.trigger_id, row.snapshot);
    const list = evidenceByTrigger.get(row.trigger_id) ?? [];
    list.push({
      kind: row.source_kind,
      ref: row.source_ref,
      title: row.title,
      url: row.url,
      publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
      snapshot: row.snapshot,
      capturedAt: new Date(row.captured_at).toISOString(),
    });
    evidenceByTrigger.set(row.trigger_id, list);
  }
  // 公开页只保留有冻结量价快照、且快照支持方向的新版判断；旧判断和弃权留在库里，不进入列表和命中率。
  const visibleJudgments = judgments.filter((judgment) => {
    if (judgment.direction === "abstain") return false;
    if (judgment.trigger_kind === "article" && !publicArticles.has(originalRef(judgment.trigger_ref))) return false;
    const market = marketByTrigger.get(judgment.trigger_id);
    return !!market && market.dataStatus === "ok" && hasDirectionalEvidence(market);
  });
  const checksByJudgment = new Map<number, Map<number, BrainCheckView>>();
  for (const row of checkRows) {
    const map = checksByJudgment.get(row.judgment_id) ?? new Map<number, BrainCheckView>();
    map.set(row.horizon, {
      horizon: row.horizon as BrainHorizon,
      status: row.status,
      baseDate: row.base_date,
      targetDate: row.target_date,
      baseClose: row.base_close,
      targetClose: row.target_close,
      benchBaseClose: row.bench_base_close,
      benchTargetClose: row.bench_target_close,
      stockReturn: row.stock_return,
      benchReturn: row.bench_return,
      excess: row.excess,
      evaluatedAt: new Date(row.evaluated_at).toISOString(),
    });
    checksByJudgment.set(row.judgment_id, map);
  }

  const stockViews: BrainStockView[] = stocks.map((stock) => {
    const versions = profiles.get(stock.code) ?? [];
    const latest = latestProfile(versions);
    const mine = visibleJudgments.filter((judgment) => judgment.code === stock.code);
    const judgmentViews: BrainJudgmentView[] = mine.map((judgment) => {
      const checks = HORIZONS.map((horizon) => checksByJudgment.get(judgment.id)?.get(horizon) ?? emptyCheck(horizon));
      return {
        id: judgment.id,
        version: judgment.version,
        createdAt: new Date(judgment.created_at).toISOString(),
        triggerKind: judgment.trigger_kind,
        triggerTitle: judgment.trigger_title,
        triggerUrl: judgment.trigger_url,
        triggerPublishedAt: new Date(judgment.trigger_published_at).toISOString(),
        direction: judgment.direction,
        thesis: judgment.thesis,
        counterEvidence: judgment.counter_evidence,
        conclusion: judgment.conclusion,
        market: marketByTrigger.get(judgment.trigger_id) ?? null,
        evidence: evidenceByTrigger.get(judgment.trigger_id) ?? [],
        checks,
      };
    });
    const directionalChecks = judgmentViews.flatMap((judgment) => judgment.checks);
    const horizons: BrainHorizonStats[] = summarizeChecks(directionalChecks);
    return {
      code: stock.code,
      name: stock.name,
      industry: stock.industry ?? "",
      concepts: [...(stock.concepts ?? [])],
      profileText: composeProfileText(stock, latest),
      profileVersions: versions.map(({ version, logic, createdAt }) => ({ version, logic, createdAt })),
      realizedStrength: realizedCandidates.get(stock.code) ?? null,
      judgments: judgmentViews,
      stats: {
        total: judgmentViews.length,
        directional: judgmentViews.length,
        abstain: 0,
        horizons,
      },
    };
  });
  return { stocks: stockViews, generatedAt: now.toISOString() };
}

/** 当前仍可公开阅读的文章编号（走公开读取层，撤回的不算）。 */
async function publicArticleIds(ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  const out = new Set<string>();
  for (let i = 0; i < unique.length; i += 400) {
    const batch = unique.slice(i, i + 400);
    const availability = await itemAvailability(batch);
    for (const [id, value] of Object.entries(availability)) if (value.status !== "unavailable") out.add(id);
  }
  return out;
}
