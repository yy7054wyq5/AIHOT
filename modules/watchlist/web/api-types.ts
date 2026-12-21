// 行情快照对外的样子：接口、主题页的行情块和看板共用一份，时间统一成 ISO 字符串。
// 纯类型，不带任何依赖：api、worker 和网页三边都要编译它。
export interface WatchlistQuoteView {
  code: string;
  name: string;
  price: number | null;
  changePct: number | null;
  changeAmount: number | null;
  volumeLots: number | null;
  turnover: number | null;
  turnoverRate: number | null;
  volumeRatio: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  dayOpen: number | null;
  prevClose: number | null;
  /** 行情自己的时间（ISO）。 */
  quotedAt: string;
  /** 这份快照写进库的时间（ISO）。 */
  savedAt: string;
  /** 这只股票的主题页（industry/topics.json）；没配主题页时是 null。 */
  topicSlug: string | null;
}

export interface WatchlistQuotesResponse {
  quotes: WatchlistQuoteView[];
  /** 最新一份快照的时间（ISO）；还没有行情时是 null。 */
  updatedAt: string | null;
}

/** 公告的粗分类，和 lib/stats.ts 的 EventKind 一致。 */
export type AnnouncementKind = "业绩" | "订单中标" | "股权激励" | "回购注销" | "回购增持" | "风险" | "停复牌" | "其他";

export interface HistorySummary {
  n: number;
  mean: number;
  winRate: number;
  worst: number;
  best: number;
}

/** 同类公告之后的表现；样本不足时为 null。 */
export interface HistoryNote {
  stats: HistorySummary | null;
  scope: "same" | "cohort" | null;
}

export interface AnnouncementWithHistory {
  id: string;
  title: string;
  publishedAt: string;
  kind: AnnouncementKind;
  note: HistoryNote;
}

export interface WatchlistAnnouncementsResponse {
  stocks: Array<{ code: string; name: string; announcements: AnnouncementWithHistory[] }>;
  generatedAt: string;
}

/** K 线用的一根日线（前复权）。 */
export interface KLineBar {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  volumeLots: number | null;
}

/** 筹码分布里的一个价位。 */
export interface ChipBucket {
  price: number;
  /** 落在这一档的筹码占比，0–1。 */
  weight: number;
}

/** 主题页 K 线右侧叠加的筹码分布（最新交易日）。 */
export interface ChipDistribution {
  date: string;
  buckets: ChipBucket[];
  /** 平均成本。 */
  avgCost: number;
  /** 获利盘比例（成本低于最新收盘价的筹码占比），0–1。 */
  profitRatio: number;
  /** 90% 成本区间。 */
  cost90: { low: number; high: number } | null;
}

/** K 线上的一件事：公告或这个主题下的精选新闻，按日期贴在图上。 */
export interface ChartMarker {
  date: string;
  title: string;
  /** 公告用它的类型（业绩、风险…），新闻是“新闻”。 */
  kind: string;
  type: "announcement" | "news";
  /** 点开去哪：公告是巨潮的 PDF，新闻是站内的条目页；没有时是 null。 */
  url: string | null;
  /** 事件有发布时刻时，它对应交易日的收盘涨跌（小数：0.012 是 +1.2%）；没有时刻或还没有日线时是 null。 */
  change: number | null;
  /** 事件后 5 天该股自己的涨跌和相对沪深300 的超额（小数）；日线还没到 5 天后时是 null。 */
  fiveDay: { ret: number; excess: number } | null;
}

/** 主题页上这只股票的行情与 K 线。 */
/** 主题页“相关动态”里的一条：还没进精选的相关内容，可能带向量相关度。 */
export interface RelatedArticle {
  id: string;
  title: string;
  date: string;
  /** 向量相关度；只按行业标签或关键词命中的内容没有分数。 */
  score: number | null;
}

export interface TopicWatchData {
  quote: WatchlistQuoteView | null;
  bars: KLineBar[];
  markers: ChartMarker[];
  /** 最新交易日的筹码分布；日线还没有换手率时为 null。 */
  chips: ChipDistribution | null;
  /** 这只股票的行业和概念词（topic-part 显示）。 */
  industry: string;
  concepts: string[];
  related: RelatedArticle[];
}
