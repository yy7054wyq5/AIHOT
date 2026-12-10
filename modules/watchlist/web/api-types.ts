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
