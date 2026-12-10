// 自选股看板：四只股票的最新行情快照。数据来自 api 的 /api/site/watchlist/quotes，
// 交易时段每五分钟更新一次；收盘后到下一个交易日开盘前，这里是当日收盘价。
import { useLoaderData } from "react-router";
import { beijingStamp } from "@aihot/contracts/time";
import { cachedPage, loadOr404, pageHeaders } from "@aihot/web/lib/api.server";
import { pageReuse } from "@aihot/web/lib/page-reuse";
import { pageMeta } from "@aihot/web/lib/seo";
import type { WatchlistQuotesResponse, WatchlistQuoteView } from "./api-types.ts";

export async function loader({ request }: { request: Request }) {
  return cachedPage(60, { quotes: await loadOr404<WatchlistQuotesResponse>("/api/site/watchlist/quotes", { signal: request.signal }) });
}

export { pageHeaders as headers };
export const { clientLoader, shouldRevalidate } = pageReuse<typeof loader>();

export function meta() {
  return pageMeta({
    locale: "zh",
    path: "/watchlist",
    title: "自选股看板",
    description: "自选股的最新价、涨跌幅、成交额与量比；交易时段每五分钟更新，收盘后为当日收盘价。",
  });
}

const price = (value: number | null): string => (value === null ? "—" : value.toFixed(2));
const percent = (value: number | null): string => (value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`);
const amount = (value: number | null): string =>
  value === null ? "—" : Math.abs(value) >= 1e8 ? `${(value / 1e8).toFixed(2)} 亿` : `${Math.round(value / 1e4)} 万`;

/** 涨红跌绿：用站内已有的两个颜色。 */
const tone = (value: number | null): string => (value === null || value === 0 ? "text-ink-4" : value > 0 ? "text-hot" : "text-ok");

function Row({ quote }: { quote: WatchlistQuoteView }) {
  return (
    <tr className="border-t border-line align-baseline">
      <td className="py-3 pr-4">
        <span className="block font-bold text-ink">{quote.name}</span>
        <span className="num block text-ui-caption text-ink-4">{quote.code}</span>
      </td>
      <td className={`num py-3 pr-4 text-right text-ui-body font-bold ${tone(quote.changePct)}`}>{price(quote.price)}</td>
      <td className={`num py-3 pr-4 text-right text-ui-body-sm ${tone(quote.changePct)}`}>{percent(quote.changePct)}</td>
      <td className="num py-3 pr-4 text-right text-ui-body-sm text-ink-2">{amount(quote.turnover)}</td>
      <td className="num py-3 pr-4 text-right text-ui-body-sm text-ink-2">{quote.volumeRatio === null ? "—" : quote.volumeRatio.toFixed(2)}</td>
      <td className="num py-3 pr-4 text-right text-ui-body-sm text-ink-2">{percent(quote.turnoverRate)}</td>
      <td className="num py-3 pr-4 text-right text-ui-body-sm text-ink-2">{price(quote.dayHigh)} / {price(quote.dayLow)}</td>
      <td className="py-3 text-right text-ui-caption whitespace-nowrap">
        {quote.topicSlug ? <a className="text-accent hover:underline" href={`/topics/${quote.topicSlug}`}>主题页</a> : "—"}
      </td>
    </tr>
  );
}

export default function WatchlistPage() {
  const { quotes } = useLoaderData() as { quotes: WatchlistQuotesResponse };
  const updatedAt = quotes.updatedAt;
  return (
    <div className="@container">
      <header className="pt-5 lg:pt-0">
        <h1 className="text-ui-title-2 font-black text-ink">自选股看板</h1>
        <p className="mt-2 text-ui-caption text-ink-4">
          {updatedAt ? `最近一次快照 ${beijingStamp(updatedAt)}（北京时间）` : "还没有行情快照，交易时段里每五分钟抓一次"}
          <span className="mx-2">·</span>
          行情可能延迟，不构成投资建议
        </p>
      </header>
      {quotes.quotes.length ? (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-ui-caption text-ink-4">
              <tr>
                <th className="pb-2 pr-4 font-normal">股票</th>
                <th className="pb-2 pr-4 text-right font-normal">最新价</th>
                <th className="pb-2 pr-4 text-right font-normal">涨跌幅</th>
                <th className="pb-2 pr-4 text-right font-normal">成交额</th>
                <th className="pb-2 pr-4 text-right font-normal">量比</th>
                <th className="pb-2 pr-4 text-right font-normal">换手率</th>
                <th className="pb-2 pr-4 text-right font-normal">最高 / 最低</th>
                <th className="pb-2 text-right font-normal"> </th>
              </tr>
            </thead>
            <tbody>
              {quotes.quotes.map((quote) => <Row key={quote.code} quote={quote} />)}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-6 text-ui-body-sm text-ink-2">
          还没有行情快照。交易日的 9:15–11:30、13:00–15:00 里每五分钟抓一次；第一次抓取要等下一个五分钟。公告不受影响，照常在精选和主题页里看。
        </p>
      )}
    </div>
  );
}
