// 自选股主题页上的行情：这只股票现在什么价位、今天涨跌多少、成交和量比多大。
// 没有行情快照时不占位置（shows 返回 false），页面和以前一样。
import type { TopicPagePart } from "@aihot/web/modules";
import type { WatchlistQuoteView } from "./api-types.ts";

function quoteOf(data: unknown): WatchlistQuoteView | null {
  if (!data || typeof data !== "object") return null;
  const quote = data as Partial<WatchlistQuoteView>;
  return typeof quote.code === "string" && typeof quote.name === "string" ? (quote as WatchlistQuoteView) : null;
}

const price = (value: number | null): string => (value === null ? "—" : value.toFixed(2));
const percent = (value: number | null): string => (value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`);
const amount = (value: number | null): string =>
  value === null ? "—" : Math.abs(value) >= 1e8 ? `${(value / 1e8).toFixed(2)} 亿` : `${Math.round(value / 1e4)} 万`;

/** 涨红跌绿：用站内已有的两个颜色，不新造。 */
const tone = (value: number | null): string => (value === null || value === 0 ? "text-ink-4" : value > 0 ? "text-hot" : "text-ok");

function Quote({ quote }: { quote: WatchlistQuoteView }) {
  const saved = new Date(quote.savedAt);
  const time = `${String(saved.getHours()).padStart(2, "0")}:${String(saved.getMinutes()).padStart(2, "0")}`;
  return (
    <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-2 rounded-card border border-line bg-surface-2 px-4 py-3">
      <div className="flex items-baseline gap-2">
        <dt className="text-ui-caption text-ink-4">最新价</dt>
        <dd className={`num text-ui-title-2 font-black ${tone(quote.changePct)}`}>{price(quote.price)}</dd>
        <dd className={`num text-ui-label ${tone(quote.changePct)}`}>{percent(quote.changePct)}</dd>
      </div>
      <div className="flex items-baseline gap-2">
        <dt className="text-ui-caption text-ink-4">成交额</dt>
        <dd className="num text-ui-label text-ink-2">{amount(quote.turnover)}</dd>
      </div>
      <div className="flex items-baseline gap-2">
        <dt className="text-ui-caption text-ink-4">量比</dt>
        <dd className="num text-ui-label text-ink-2">{quote.volumeRatio === null ? "—" : quote.volumeRatio.toFixed(2)}</dd>
      </div>
      <div className="flex items-baseline gap-2">
        <dt className="text-ui-caption text-ink-4">换手</dt>
        <dd className="num text-ui-label text-ink-2">{percent(quote.turnoverRate)}</dd>
      </div>
      <p className="w-full text-ui-micro-8 text-ink-4">快照 {time}，行情可能延迟</p>
    </dl>
  );
}

export default {
  name: "行情",
  shows: (data) => quoteOf(data) !== null,
  Block: ({ data }: { data: unknown }) => {
    const quote = quoteOf(data);
    return quote ? <Quote quote={quote} /> : null;
  },
  // 行情不是一条内容：不参与页面的结构化数据和搜索摘要。
  entries: () => [],
  news: () => [],
} satisfies TopicPagePart;
