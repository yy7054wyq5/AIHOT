// 行情快照对外的样子：接口、主题页的部件和网页共用一份（类型在 web/api-types.ts），时间统一成 ISO 字符串。
import type { WatchlistQuoteView, WatchlistQuotesResponse } from "../web/api-types.ts";
import type { StoredQuote } from "./store.ts";
import { stockByCode } from "./watchlist.ts";

export type { WatchlistQuoteView, WatchlistQuotesResponse };

export function toQuoteView(quote: StoredQuote): WatchlistQuoteView {
  return {
    code: quote.code,
    name: quote.name,
    price: quote.price,
    changePct: quote.changePct,
    changeAmount: quote.changeAmount,
    volumeLots: quote.volumeLots,
    turnover: quote.turnover,
    turnoverRate: quote.turnoverRate,
    volumeRatio: quote.volumeRatio,
    dayHigh: quote.dayHigh,
    dayLow: quote.dayLow,
    dayOpen: quote.dayOpen,
    prevClose: quote.prevClose,
    quotedAt: quote.quotedAt.toISOString(),
    savedAt: quote.savedAt.toISOString(),
    topicSlug: stockByCode(quote.code)?.topicSlug ?? null,
  };
}
