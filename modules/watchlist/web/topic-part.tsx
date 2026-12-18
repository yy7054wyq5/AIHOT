// 自选股主题页上的行情：这只股票现在什么价位、今天涨跌多少、成交和量比多大，附一张近 120 日的 K 线。
// 既没有行情也没有日线时不占位置（shows 返回 false），页面和以前一样。
import type { TopicPagePart } from "@aihot/web/modules";
import type { ChartMarker, KLineBar, TopicWatchData, WatchlistQuoteView } from "./api-types.ts";
import { KLine } from "./kline.tsx";

function dataOf(data: unknown): TopicWatchData | null {
  if (!data || typeof data !== "object") return null;
  const value = data as { quote?: unknown; bars?: unknown; markers?: unknown; industry?: unknown; concepts?: unknown };
  const quote = value.quote && typeof (value.quote as WatchlistQuoteView).code === "string"
    ? (value.quote as WatchlistQuoteView)
    : null;
  const bars = Array.isArray(value.bars) ? (value.bars as KLineBar[]).filter((bar) => typeof bar?.date === "string" && typeof bar?.close === "number") : [];
  const markers = Array.isArray(value.markers)
    ? (value.markers as ChartMarker[]).filter((marker) => typeof marker?.date === "string" && typeof marker?.title === "string")
    : [];
  const industry = typeof value.industry === "string" ? value.industry : "";
  const concepts = Array.isArray(value.concepts) ? value.concepts.filter((item): item is string => typeof item === "string") : [];
  return quote || bars.length ? { quote, bars, markers, industry, concepts } : null;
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
  shows: (data) => dataOf(data) !== null,
  Block: ({ data, topic }: { data: unknown; topic: { name: string } }) => {
    const value = dataOf(data);
    if (!value) return null;
    return (
      <div>
        {value.quote ? <Quote quote={value.quote} /> : null}
        {value.industry || value.concepts.length ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-ui-caption text-ink-4">
            {value.industry ? (
              <span className="flex items-center gap-1.5">
                <span>行业</span>
                <span className="chip">{value.industry}</span>
              </span>
            ) : null}
            {value.concepts.length ? (
              <span className="flex flex-wrap items-center gap-1.5">
                <span>概念</span>
                {value.concepts.map((concept) => <span key={concept} className="chip">{concept}</span>)}
              </span>
            ) : null}
          </div>
        ) : null}
        <KLine bars={value.bars} markers={value.markers} label={topic.name} />
      </div>
    );
  },
  // 行情不是一条内容：不参与页面的结构化数据和搜索摘要。
  entries: () => [],
  news: () => [],
} satisfies TopicPagePart;
