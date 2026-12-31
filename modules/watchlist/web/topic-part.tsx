// 自选股主题页上的行情与个股研判：行情存在时展示近 120 日 K 线；个股研判按 topicSlug 读取。
import type { TopicPagePart } from "@aihot/web/modules";
import type { ChartMarker, ChipBucket, ChipDistribution, KLineBar, RelatedArticle, TopicWatchData, WatchlistQuoteView } from "./api-types.ts";
import { KLine } from "./kline.tsx";
import { BrainTopicSection } from "../../brain/web/topic-section.tsx";

function chipsOf(value: unknown): ChipDistribution | null {
  if (!value || typeof value !== "object") return null;
  const chip = value as Partial<ChipDistribution>;
  if (typeof chip.date !== "string" || typeof chip.avgCost !== "number" || typeof chip.profitRatio !== "number" || !Array.isArray(chip.buckets)) return null;
  const buckets = (chip.buckets as unknown[]).filter((bucket): bucket is ChipBucket => {
    const item = bucket as ChipBucket | null;
    return !!item && typeof item.price === "number" && typeof item.weight === "number";
  });
  if (!buckets.length) return null;
  const cost90 = chip.cost90 && typeof chip.cost90.low === "number" && typeof chip.cost90.high === "number"
    ? { low: chip.cost90.low, high: chip.cost90.high }
    : null;
  return { date: chip.date, buckets, avgCost: chip.avgCost, profitRatio: chip.profitRatio, cost90 };
}

function dataOf(data: unknown): TopicWatchData | null {
  if (!data || typeof data !== "object") return null;
  const value = data as { quote?: unknown; bars?: unknown; markers?: unknown; chips?: unknown; industry?: unknown; concepts?: unknown; related?: unknown };
  const quote = value.quote && typeof (value.quote as WatchlistQuoteView).code === "string"
    ? (value.quote as WatchlistQuoteView)
    : null;
  const bars = Array.isArray(value.bars) ? (value.bars as KLineBar[]).filter((bar) => typeof bar?.date === "string" && typeof bar?.close === "number") : [];
  const markers = Array.isArray(value.markers)
    ? (value.markers as ChartMarker[]).filter((marker) => typeof marker?.date === "string" && typeof marker?.title === "string")
    : [];
  const chips = chipsOf(value.chips);
  const industry = typeof value.industry === "string" ? value.industry : "";
  const concepts = Array.isArray(value.concepts) ? value.concepts.filter((item): item is string => typeof item === "string") : [];
  const related = Array.isArray(value.related)
    ? (value.related as RelatedArticle[]).filter((item) => typeof item?.id === "string" && typeof item?.title === "string")
    : [];
  return { quote, bars, markers, chips, industry, concepts, related };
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
  name: "行情与个股研判",
  shows: (data) => dataOf(data) !== null,
  Block: ({ data, topic }: { data: unknown; topic: { name: string; slug: string } }) => {
    const value = dataOf(data);
    if (!value) return null;
    const hasMarketData = !!value.quote || value.bars.length > 0;
    return (
      <div>
        {value.quote ? <Quote quote={value.quote} /> : null}
        {hasMarketData && (value.industry || value.concepts.length) ? (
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
        {hasMarketData ? <KLine bars={value.bars} markers={value.markers} chips={value.chips} label={topic.name} /> : null}
        <h2 className="mb-2 mt-5 text-ui-title-3 font-bold text-ink">个股研判</h2>
        <BrainTopicSection topicSlug={topic.slug} />
        {value.related.length ? (
          <section className="mt-6">
            <h2 className="text-ui-title-3 font-black text-ink">相关动态</h2>
            <p className="mt-1 text-ui-caption text-ink-4">按行业标签与向量相关度筛出来的近期新闻和公告，还没进精选，先放在这里观察。</p>
            <ul className="mt-3 space-y-2">
              {value.related.map((item) => (
                <li key={item.id} className="flex items-baseline gap-2 text-ui-body-sm">
                  <span className="num shrink-0 text-ui-caption text-ink-4">{item.date.slice(0, 10)}</span>
                  <a href={`/items/${item.id}`} className="min-w-0 truncate text-ink hover:text-accent hover:underline">{item.title}</a>
                  {item.score === null ? null : <span className="num shrink-0 text-ui-caption text-ink-4">{item.score.toFixed(2)}</span>}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    );
  },
  // 行情不是一条内容：不参与页面的结构化数据和搜索摘要。
  entries: () => [],
  news: () => [],
} satisfies TopicPagePart;
