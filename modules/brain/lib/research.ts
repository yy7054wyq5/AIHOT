// 发现自选股的新公告和明确涉及该公司的新闻，给每条触发留一份不可改的证据快照和历史判断，再用一次结构化模型调用
// 做研究和反证。判断前先由代码算好已收盘的量价快照；缺数据、量价冲突或没有方向依据时直接弃权，不调用模型。
import { z } from "zod";
import { sql } from "@aihot/backend/db";
import { beijingAt } from "@aihot/contracts/time";
import { modelCallsEnabled } from "@aihot/backend/config";
import { modelRoute } from "@aihot/backend/editorial/models";
import { promptText, promptVersion } from "@aihot/backend/editorial/prompts";
import { chatJson } from "@aihot/backend/providers/llm";
import { failureKind, stopsBatchRun } from "@aihot/backend/providers/receipts";
import { composeProfileText, latestProfile, type BrainStock } from "./profile.ts";
import { BENCHMARK_CODE, buildMarketSnapshot, hasDirectionalEvidence, isMarketSnapshot, supportsDirection } from "./market.ts";
import { HORIZONS } from "./outcomes.ts";
import {
  announcementEvidenceUrl, COMPANY_EVENT_WINDOW_DAYS, countPendingTriggers, existingTriggerKeys, insertBrainJudgment, insertTriggerWithEvidence,
  originalRef, readJudgmentHistory, readMarketBars, readPendingTriggers, readProfileVersions, readRecentCompanyArticles,
  readRecentEvidence, readTriggerEvidence, researchRef, triggerKey, type EvidenceInput, type TriggerRow,
} from "./store.ts";
import type { BrainEvidenceView, BrainMarketView } from "../web/api-types.ts";

/** 只给最近两周内的新公告、明确涉及公司的新闻做判断；更早的不补。 */
export const TRIGGER_WINDOW_DAYS = COMPANY_EVENT_WINDOW_DAYS;
/** 一次调度最多做几条新判断，避免把模型额度和队列堵住。 */
export const MAX_PER_RUN = 3;
const MAX_CANDIDATES = 200;
const HISTORY_LIMIT = 5;
const CONTEXT_EVIDENCE_LIMIT = 5;

export const BRAIN_PROMPT_VERSION = promptVersion("brain-research");

const DirectionSchema = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const text = value.trim().toLowerCase();
  if (["bullish", "up", "long", "看多", "偏强"].includes(text)) return "bullish";
  if (["bearish", "down", "short", "看空", "偏弱"].includes(text)) return "bearish";
  if (["abstain", "neutral", "弃权", "观望", "中性"].includes(text)) return "abstain";
  return text;
}, z.enum(["bullish", "bearish", "abstain"]));

const BrainJudgmentSchema = z.object({
  direction: DirectionSchema,
  thesis: z.string().trim().min(1).max(8000),
  counter_evidence: z.string().trim().min(1).max(8000),
  conclusion: z.string().trim().min(1).max(4000),
});

const kindLabel = (kind: string) =>
  kind === "announcement" ? "公司公告"
    : kind === "article" ? "公司相关新闻"
      : kind === "industry" ? "行业背景（仅作背景，不能单独支撑方向）"
        : kind === "market" ? "量价快照" : kind;

interface TriggerCandidate {
  stock: BrainStock;
  evidence: EvidenceInput;
}

const candidateKey = (candidate: TriggerCandidate) =>
  `${candidate.stock.code}|${candidate.evidence.kind}|${candidate.evidence.ref}`;

/**
 * 最近两周里还没做过新版判断的有效事件，新的在前。
 * 旧版事件都已处理完：每只股票第一次只取最近一个有效事件做一次新研判，之后只接比它更新的事件，
 * 避免把两周前的一堆旧事件重复跑一遍，也避免陈旧事件刷屏。
 */
export async function discoverCandidates(stocks: readonly BrainStock[], now = new Date()): Promise<TriggerCandidate[]> {
  const codes = stocks.map((stock) => stock.code);
  if (!codes.length) return [];
  const byCode = new Map(stocks.map((stock) => [stock.code, stock]));
  const since = new Date(now.getTime() - TRIGGER_WINDOW_DAYS * 86_400_000);
  const announcements = await sql<{
    code: string; announcement_id: string; title: string; published_at: Date; metrics: Record<string, unknown> | null;
  }[]>`
    SELECT code, announcement_id, title, published_at, metrics FROM watchlist_announcements
    WHERE code IN ${sql(codes)} AND title IS NOT NULL AND title <> ''
      AND published_at >= ${since} AND published_at <= ${now}
    ORDER BY published_at DESC, announcement_id DESC LIMIT ${MAX_CANDIDATES}`;

  const candidatesByCode = new Map<string, TriggerCandidate[]>();
  const push = (candidate: TriggerCandidate) => {
    const list = candidatesByCode.get(candidate.stock.code) ?? [];
    list.push(candidate);
    candidatesByCode.set(candidate.stock.code, list);
  };
  for (const row of announcements) {
    const stock = byCode.get(row.code);
    if (!stock) continue;
    push({
      stock,
      evidence: {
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
      },
    });
  }
  const companyArticles = await Promise.all(stocks.map((stock) =>
    readRecentCompanyArticles(stock, since, now, MAX_CANDIDATES).then((rows) => [stock, rows] as const)));
  for (const [stock, rows] of companyArticles) {
    for (const row of rows) {
      push({
        stock,
        evidence: {
          kind: "article",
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
          },
        },
      });
    }
  }

  const v2Rows = await sql<{ code: string; ref: string; published_at: Date }[]>`
    SELECT code, ref, published_at FROM brain_triggers
    WHERE code IN ${sql(codes)} AND ref LIKE ${`v2:%`}`;
  const v2State = new Map<string, { refs: Set<string>; cutoff: Date }>();
  for (const row of v2Rows) {
    const existing = v2State.get(row.code) ?? { refs: new Set<string>(), cutoff: new Date(row.published_at) };
    existing.refs.add(row.ref);
    if (new Date(row.published_at).getTime() < existing.cutoff.getTime()) existing.cutoff = new Date(row.published_at);
    v2State.set(row.code, existing);
  }

  const selected: TriggerCandidate[] = [];
  const seen = new Set<string>();
  for (const stock of stocks) {
    const list = (candidatesByCode.get(stock.code) ?? [])
      .sort((a, b) => b.evidence.publishedAt.getTime() - a.evidence.publishedAt.getTime()
        || (a.evidence.kind === "announcement" ? -1 : 1) - (b.evidence.kind === "announcement" ? -1 : 1)
        || b.evidence.ref.localeCompare(a.evidence.ref));
    const state = v2State.get(stock.code);
    if (!state || state.refs.size === 0) {
      // 新版基线：每股只取最近一个有效事件，旧事件不重跑。
      const latest = list.find((candidate) => !seen.has(candidateKey(candidate)));
      if (latest) {
        seen.add(candidateKey(latest));
        selected.push(latest);
      }
      continue;
    }
    for (const candidate of list) {
      if (candidate.evidence.publishedAt.getTime() <= state.cutoff.getTime()) continue;
      if (state.refs.has(researchRef(candidate.evidence.ref))) continue;
      if (seen.has(candidateKey(candidate))) continue;
      seen.add(candidateKey(candidate));
      selected.push(candidate);
    }
  }
  return selected.sort((a, b) => b.evidence.publishedAt.getTime() - a.evidence.publishedAt.getTime());
}

const pct = (value: number | null | undefined): string =>
  typeof value === "number" && Number.isFinite(value) ? `${value > 0 ? "+" : ""}${(value * 100).toFixed(2)}%` : "缺失";
const num = (value: number | null | undefined, digits = 2): string =>
  typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "缺失";

/** 把冻结的量价快照明确写给模型：日期、收盘、成交量变化、均线和相对沪深300同期超额。 */
export function formatMarketSnapshot(market: BrainMarketView): string {
  const lines = [
    `快照版本：${market.version}；数据来源：watchlist_daily（判断前已收盘日线，沪深300同步对齐）`,
    `截至交易日：${market.asOf ?? "缺失"}（15:00 收盘）；生成时间：${market.generatedAt}`,
    `数据状态：${market.dataStatus}${market.missing.length ? `；缺失：${market.missing.join("、")}` : ""}`,
  ];
  if (market.dataStatus === "ok") {
    lines.push(`窗口：${market.window?.start ?? "?"} 至 ${market.window?.end ?? market.asOf}，共 ${market.window?.bars ?? 0} 根对齐日线`);
    lines.push(`个股收盘：${num(market.close, 3)}（前收 ${num(market.prevClose, 3)}，当日 ${pct(market.dayChangePct)}）；沪深300收盘：${num(market.benchClose, 3)}（当日 ${pct(market.benchDayChangePct)}）`);
    lines.push(`成交量：${num(market.volumeLots, 0)} 手（前日 ${num(market.prevVolumeLots, 0)}，变化 ${pct(market.volumeChangePct)}）；5日均量/20日均量：${num(market.volumeRatio5To20, 3)}（${market.signals.volumeTrend ?? "缺失"}）`);
    lines.push(`均线：MA5 ${num(market.ma5, 3)}，MA20 ${num(market.ma20, 3)}（收盘位置 ${market.signals.priceTrend ?? "缺失"}）`);
    lines.push(`5日收益：个股 ${pct(market.stockReturn5d)}，沪深300 ${pct(market.benchReturn5d)}，超额 ${pct(market.excess5d)}（${market.signals.relativeStrength5d ?? "缺失"}）`);
    lines.push(`20日收益：个股 ${pct(market.stockReturn20d)}，沪深300 ${pct(market.benchReturn20d)}，超额 ${pct(market.excess20d)}（${market.signals.relativeStrength20d ?? "缺失"}）`);
    lines.push(`量价冲突：${market.signals.conflicts.length ? market.signals.conflicts.join("；") : "无"}`);
    const bars = market.basisBars.slice(-21);
    if (bars.length) {
      lines.push(`快照明细（最近${bars.length}根收盘价与成交量）：${bars.map((bar) => `${bar.date} 收${num(bar.close, 3)} 量${num(bar.volumeLots, 0)}`).join("；")}`);
    }
  }
  return lines.join("\n");
}

function formatEvidence(item: BrainEvidenceView): string {
  const snapshot = JSON.stringify(item.snapshot).slice(0, 1200);
  const link = item.url ? ` ${item.url}` : "";
  return `- [${kindLabel(item.kind)}] ${item.publishedAt ?? "时间未知"} ${item.title}${link}\n  快照：${snapshot}`;
}

/** 只提供历史复盘的统计口径，不把旧方向、旧理由继续塞给模型，避免旧观点自动沿袭。 */
function formatHistory(history: readonly TriggerRow["history"][number][]): string {
  if (!history.length) return "暂无新版研判的复盘统计；不要参考旧版判断。";
  const lines = HORIZONS.map((horizon) => {
    const checks = history.flatMap((entry) => entry.checks.filter((check) => check.horizon === horizon));
    const count = (status: string) => checks.filter((check) => check.status === status).length;
    return `D+${horizon} 正确 ${count("correct")}、错误 ${count("incorrect")}、待验证 ${count("pending")}、缺数据 ${count("no_data")}`;
  });
  return `仅提供新版历史判断的复盘统计（不提供旧方向与理由，不得沿袭旧观点）：${lines.join("；")}。`;
}

function ruleAbstain(trigger: TriggerRow, market: BrainMarketView | null, reason: string, now: Date) {
  const snapshot = market ? formatMarketSnapshot(market) : "缺少量价快照。";
  return insertBrainJudgment({
    triggerId: trigger.id,
    code: trigger.code,
    direction: "abstain",
    thesis: `${reason}。${snapshot}`,
    counterEvidence: `公司事件：${trigger.title}；可核对的方向依据不足，按规则弃权，不勉强给方向。`,
    conclusion: "本次弃权：缺少判断前已收盘的量价数据、数据不足或指标冲突，不作为方向判断展示。",
    model: "rules:market-gate",
    receiptId: null,
    promptVersion: BRAIN_PROMPT_VERSION,
    createdAt: now,
  }).then((saved) => saved !== null);
}

function contradictionAbstain(
  trigger: TriggerRow,
  market: BrainMarketView,
  result: { model: string; receiptId: number | null; data: { direction: string; thesis: string; counter_evidence: string; conclusion: string } },
  now: Date,
) {
  const intended = result.data.direction === "bullish" ? "看多" : "看空";
  return insertBrainJudgment({
    triggerId: trigger.id,
    code: trigger.code,
    direction: "abstain",
    thesis: `模型倾向${intended}，但冻结的量价证据没有同向支持（${formatMarketSnapshot(market)}），按规则弃权。模型原始理由：${result.data.thesis}`,
    counterEvidence: `方向缺少可核对依据。${result.data.counter_evidence}`,
    conclusion: "本次弃权：模型方向与判断前的量价快照不一致，不作为方向判断展示。",
    model: result.model,
    receiptId: result.receiptId,
    promptVersion: BRAIN_PROMPT_VERSION,
    createdAt: now,
  }).then((saved) => saved !== null);
}

/** 给一个候选触发留快照：档案、历史判断、触发本身、同股近期证据和量价快照都在此时冻结，重试不会再变。 */
async function prepareTrigger(candidate: TriggerCandidate, now: Date): Promise<number | null> {
  const { stock, evidence } = candidate;
  const profiles = await readProfileVersions([stock.code]);
  const latest = latestProfile(profiles.get(stock.code) ?? []);
  const profileText = composeProfileText(stock, latest);
  const history = await readJudgmentHistory(stock.code, HISTORY_LIMIT);
  const context = await readRecentEvidence(stock, now, CONTEXT_EVIDENCE_LIMIT);
  const bars = await readMarketBars([BENCHMARK_CODE, stock.code]);
  const market = buildMarketSnapshot({
    code: stock.code,
    stockBars: bars.get(stock.code) ?? [],
    benchmarkBars: bars.get(BENCHMARK_CODE) ?? [],
    now,
  });
  const marketEvidence: EvidenceInput = {
    kind: "market",
    ref: market.asOf ? `watchlist_daily:${stock.code}:${market.asOf}` : `watchlist_daily:${stock.code}:missing`,
    title: market.asOf ? `量价快照（截至 ${market.asOf} 收盘）` : "量价快照（缺数据）",
    url: null,
    publishedAt: market.asOf ? beijingAt(market.asOf, "15:00") : now,
    snapshot: market as unknown as Record<string, unknown>,
  };
  const seen = new Set<string>();
  const all: EvidenceInput[] = [];
  for (const item of [evidence, ...context, marketEvidence]) {
    const key = `${item.kind}|${item.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(item);
  }
  return insertTriggerWithEvidence({
    stock,
    candidate: evidence,
    evidence: all,
    profileText,
    profileVersion: latest?.version ?? null,
    history,
    now,
  });
}

async function judgeTrigger(stock: BrainStock, trigger: TriggerRow, clock: () => Date): Promise<boolean> {
  const evidence = await readTriggerEvidence(trigger.id);
  const marketEvidence = evidence.find((item) => item.kind === "market");
  const market = marketEvidence && isMarketSnapshot(marketEvidence.snapshot) ? marketEvidence.snapshot : null;
  if (!market || market.dataStatus !== "ok" || !hasDirectionalEvidence(market)) {
    const missing = market ? (market.missing.length ? market.missing.join("、") : "量价信号中性或互相冲突") : "缺少冻结的量价快照";
    return ruleAbstain(trigger, market, `缺数据或方向证据不足：${missing}`, clock());
  }

  const stockText = [
    `${stock.name}（${stock.code}）`,
    `行业：${stock.industry || "未配置"}`,
    `概念：${stock.concepts?.length ? stock.concepts.join("、") : "未配置"}`,
  ].join("\n");
  const triggerText = `[${kindLabel(trigger.kind)}] ${trigger.publishedAt.toISOString()} ${trigger.title}${trigger.url ? `\n${trigger.url}` : ""}`;
  const user = promptText("brain-research", {
    stock: stockText,
    profile: trigger.profileText,
    trigger: triggerText,
    market: formatMarketSnapshot(market),
    evidence: evidence.filter((item) => item.kind !== "market").map(formatEvidence).join("\n") || "无",
    history: formatHistory(trigger.history),
  });
  const result = await chatJson({
    ...await modelRoute("brainJudge"),
    purpose: "brain_judgment",
    subject: `brain:${trigger.code}:${trigger.kind}:${originalRef(trigger.ref)}`,
    promptVersion: BRAIN_PROMPT_VERSION,
    system: "",
    user,
    schema: BrainJudgmentSchema,
    temperature: 0.2,
    maxTokens: 2400,
  });
  if (result.data.direction !== "abstain" && !supportsDirection(result.data.direction, market)) {
    return contradictionAbstain(trigger, market, result, clock());
  }
  const saved = await insertBrainJudgment({
    triggerId: trigger.id,
    code: trigger.code,
    direction: result.data.direction,
    thesis: result.data.thesis,
    counterEvidence: result.data.counter_evidence,
    conclusion: result.data.conclusion,
    model: result.model,
    receiptId: result.receiptId,
    promptVersion: BRAIN_PROMPT_VERSION,
    createdAt: clock(),
  });
  return saved !== null;
}

export interface BrainRunResult {
  created: number;
  skipped?: string;
  failed?: string[];
}

/** 一次研判调度：给新触发建快照，再逐条调用模型写判断。 */
export async function runBrainJudgments(
  stocks: readonly BrainStock[],
  now = new Date(),
  opts: { limit?: number; clock?: () => Date } = {},
): Promise<BrainRunResult> {
  if (!modelCallsEnabled()) return { created: 0, skipped: "model-calls-off" };
  if (!stocks.length) return { created: 0, skipped: "no-stocks" };
  const limit = Math.max(1, opts.limit ?? MAX_PER_RUN);
  const clock = opts.clock ?? (() => new Date());
  const codes = stocks.map((stock) => stock.code);

  const pending = await countPendingTriggers(codes);
  if (pending < limit) {
    const existing = await existingTriggerKeys(codes);
    const candidates = (await discoverCandidates(stocks, now))
      .filter((candidate) => !existing.has(triggerKey(candidate.stock.code, candidate.evidence.kind, researchRef(candidate.evidence.ref))));
    let createdTriggers = 0;
    for (const candidate of candidates) {
      if (pending + createdTriggers >= limit) break;
      if (await prepareTrigger(candidate, now) !== null) createdTriggers++;
    }
  }

  const triggers = await readPendingTriggers(codes, limit);
  if (!triggers.length) return { created: 0 };
  const byCode = new Map(stocks.map((stock) => [stock.code, stock]));
  let created = 0;
  const failed: string[] = [];
  for (const trigger of triggers) {
    const stock = byCode.get(trigger.code);
    if (!stock) continue;
    try {
      if (await judgeTrigger(stock, trigger, clock)) created++;
    } catch (error) {
      const kind = failureKind(error);
      if (stopsBatchRun(error)) {
        return failed.length ? { created, skipped: kind, failed } : { created, skipped: kind };
      }
      failed.push(`trigger ${trigger.id}: ${error instanceof Error ? error.message : String(error)}`);
      break;
    }
  }
  return failed.length ? { created, failed } : { created };
}
