// 个股研判对外的样子：公开页面和 api 共用一份。纯类型，不带任何依赖：api、worker 和网页三边都要编译它。
// 公开响应不带回执、模型、提示词和审计操作者；这些只留在库里。
export type BrainDirection = "bullish" | "bearish" | "abstain";
export type BrainHorizon = 1 | 3 | 5;
export type BrainCheckStatus = "pending" | "no_data" | "correct" | "incorrect";

export interface BrainCheckView {
  horizon: BrainHorizon;
  status: BrainCheckStatus;
  baseDate: string | null;
  targetDate: string | null;
  baseClose: number | null;
  targetClose: number | null;
  benchBaseClose: number | null;
  benchTargetClose: number | null;
  stockReturn: number | null;
  benchReturn: number | null;
  excess: number | null;
  evaluatedAt: string | null;
}

export interface BrainEvidenceView {
  kind: string;
  ref: string;
  title: string;
  url: string | null;
  publishedAt: string | null;
  snapshot: unknown;
  capturedAt: string;
}

/** 判断前已收盘的日线快照：用代码算好并冻结，模型和公开页看到的是同一份。 */
export interface BrainMarketBar {
  date: string;
  close: number;
  volumeLots: number | null;
}

export interface BrainMarketSignals {
  priceTrend: "above_ma20" | "below_ma20" | "at_ma20" | null;
  relativeStrength5d: "positive" | "negative" | "neutral" | null;
  relativeStrength20d: "positive" | "negative" | "neutral" | null;
  volumeTrend: "expanding" | "shrinking" | "neutral" | null;
  conflicts: string[];
}

export interface BrainMarketView {
  version: "market-v1";
  code: string;
  benchmarkCode: string;
  asOf: string | null;
  generatedAt: string;
  dataStatus: "ok" | "insufficient";
  missing: string[];
  window: { start: string; end: string; bars: number } | null;
  close: number | null;
  prevClose: number | null;
  dayChangePct: number | null;
  volumeLots: number | null;
  prevVolumeLots: number | null;
  volumeChangePct: number | null;
  volumeRatio5To20: number | null;
  ma5: number | null;
  ma20: number | null;
  stockReturn5d: number | null;
  benchReturn5d: number | null;
  excess5d: number | null;
  stockReturn20d: number | null;
  benchReturn20d: number | null;
  excess20d: number | null;
  benchClose: number | null;
  benchDayChangePct: number | null;
  signals: BrainMarketSignals;
  basisBars: BrainMarketBar[];
  benchBars: BrainMarketBar[];
}

export interface BrainJudgmentView {
  id: number;
  version: number;
  createdAt: string;
  triggerKind: string;
  triggerTitle: string;
  triggerUrl: string | null;
  triggerPublishedAt: string;
  direction: BrainDirection;
  thesis: string;
  counterEvidence: string;
  conclusion: string;
  /** 公开页只展示带冻结量价快照的方向判断；旧记录和弃权在这里是 null，也不会出现在 judgments 里。 */
  market: BrainMarketView | null;
  evidence: BrainEvidenceView[];
  checks: BrainCheckView[];
}

/** 最近14日内可公开的真正公司事件（公司公告，或标题/摘要明确点名公司的新闻）。 */
export interface BrainCompanyEventView {
  kind: "announcement" | "article";
  ref: string;
  title: string;
  url: string | null;
  publishedAt: string;
}

/** 已实现相对强弱：基于最新已收盘日线实时计算，是历史表现而不是预测，也不计入判断和复盘。 */
export interface BrainRealizedStrengthView {
  direction: "positive" | "negative";
  asOf: string;
  /** 本次读取时由最新已收盘日线重新计算的快照；不是冻结的预测依据。 */
  market: BrainMarketView;
  event: BrainCompanyEventView;
  computedAt: string;
}

export interface BrainProfileVersionView {
  version: number;
  logic: string;
  createdAt: string;
}

export interface BrainHorizonStats {
  horizon: BrainHorizon;
  correct: number;
  incorrect: number;
  pending: number;
  noData: number;
  /** 只算已判定的（正确 + 错误）；待验证和缺数据不算失败。 */
  accuracy: number | null;
}

export interface BrainStockStats {
  total: number;
  directional: number;
  abstain: number;
  horizons: BrainHorizonStats[];
}

export interface BrainStockView {
  code: string;
  name: string;
  industry: string;
  concepts: string[];
  /** 默认档案加上最新一版追加的投资逻辑，和提示词里看到的一致。 */
  profileText: string;
  profileVersions: BrainProfileVersionView[];
  /** 与预测列表分开展示的已实现相对强弱；没有足够同向证据或近期公司事件时为 null。 */
  realizedStrength: BrainRealizedStrengthView | null;
  judgments: BrainJudgmentView[];
  stats: BrainStockStats;
}

export interface BrainOverview {
  stocks: BrainStockView[];
  generatedAt: string;
}

/** 公开页面的数据：研判汇总和追加投资逻辑时要带上的防跨站令牌。 */
export interface BrainPageData extends BrainOverview {
  csrf: string;
}

/** One stock's research data and a no-store token for the topic-page editor. */
export interface BrainStockPageData {
  stock: BrainStockView;
  csrf: string;
}
