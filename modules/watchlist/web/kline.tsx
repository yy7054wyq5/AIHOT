// 主题页上的 K 线：最近 120 根前复权日线，蜡烛 + MA20 + 成交量，右侧单独一块筹码分布，并把这个主题下的新闻和公告按日期贴上去。
// 鼠标（或手指）划过看某一天：十字线 + 上方的当日数据与当天的事件标题。
// 自己画 SVG，不引图表库：一份静态图，跟着深浅色主题走，也不增加前端依赖。
import { useId, useState, type MouseEvent, type PointerEvent } from "react";
import type { ChartMarker, ChipDistribution, KLineBar } from "./api-types.ts";

const BASE_WIDTH = 720;
const PRICE_TOP = 26;
const PRICE_BOTTOM = 176;
const EVENT_LANE = 186;
const VOLUME_TOP = 200;
const VOLUME_BOTTOM = 246;
const DATE_LINE = 258;
const LEFT = 8;
const PLOT_WIDTH = 646;
const PLOT_RIGHT = LEFT + PLOT_WIDTH;
const PRICE_LABEL_X = PLOT_RIGHT + 58;
/** 筹码分布在 K 线右边单独一块，和蜡烛、价格刻度不重叠；它有自己覆盖 750 天的价格刻度。 */
const CHIP_LEFT = PRICE_LABEL_X + 8;
const CHIP_WIDTH = 110;
const CHIP_AXIS_WIDTH = 42;
const WIDTH = CHIP_LEFT + CHIP_WIDTH + CHIP_AXIS_WIDTH + 4;

/** 简单移动平均；不足 20 根的头部留空。 */
function movingAverage(bars: readonly KLineBar[], window = 20): Array<number | null> {
  let sum = 0;
  return bars.map((bar, i) => {
    sum += bar.close;
    if (i >= window) sum -= bars[i - window]!.close;
    return i >= window - 1 ? sum / window : null;
  });
}

function line(points: Array<[number, number]>): string {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
}

const percent = (value: number): string => `${value > 0 ? "+" : ""}${(value * 100).toFixed(2)}%`;
const money = (value: number): string => (value >= 1e8 ? `${(value / 1e8).toFixed(2)} 亿` : `${Math.round(value / 1e4)} 万`);

/** 一天的涨跌幅：和上一根收盘比，没有上一根就用开盘。 */
function dayChange(bars: readonly KLineBar[], index: number): number {
  const bar = bars[index]!;
  const base = bars[index - 1]?.close ?? bar.open ?? bar.close;
  return base ? bar.close / base - 1 : 0;
}

const valueTone = (value: number): string => (value > 0 ? "text-hot" : value < 0 ? "text-ok" : "text-ink-4");

/** 新闻点：事件让票涨了标红、跌了标绿，没有时刻或还没有日线时保持灰色。 */
function newsFill(marker: ChartMarker): string {
  if (marker.change === null || marker.change === 0) return "fill-ink-3";
  return marker.change > 0 ? "fill-hot" : "fill-ok";
}

export function KLine({ bars, markers, chips = null, label }: {
  bars: readonly KLineBar[];
  markers: readonly ChartMarker[];
  chips?: ChipDistribution | null;
  label: string;
}) {
  // 悬浮的那一天；点一下某天就固定看它的事件，再点一下取消；都没有时看最后一根。
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const clipId = `kline-price-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  if (bars.length < 2) return null;

  const highs = bars.map((bar) => bar.high ?? bar.close);
  const lows = bars.map((bar) => bar.low ?? bar.close);
  const high = Math.max(...highs);
  const low = Math.min(...lows);
  const span = high - low || high * 0.02 || 1;
  const top = high + span * 0.04;
  const bottom = low - span * 0.04;
  const priceY = (value: number) => PRICE_BOTTOM - ((value - bottom) / (top - bottom)) * (PRICE_BOTTOM - PRICE_TOP);

  const volumes = bars.map((bar) => bar.volumeLots ?? 0);
  const maxVolume = Math.max(...volumes, 1);
  const slot = PLOT_WIDTH / bars.length;
  const bodyWidth = Math.max(1.5, slot * 0.6);
  const center = (index: number) => LEFT + slot * (index + 0.5);

  const ma = movingAverage(bars);
  const maPoints: Array<[number, number]> = [];
  ma.forEach((value, index) => {
    if (value !== null) maPoints.push([center(index), priceY(value)]);
  });

  const first = bars[0]!.date;
  const last = bars.at(-1)!.date;
  // 只画落在图里的事件，按日期归拢。
  const byDate = new Map<string, ChartMarker[]>();
  for (const marker of markers) {
    if (marker.date < first || marker.date > last) continue;
    byDate.set(marker.date, [...(byDate.get(marker.date) ?? []), marker]);
  }
  const indexOfDate = new Map(bars.map((bar, index) => [bar.date, index]));

  // 固定了就一直看固定的那一天，划过别的日期也不变；取消固定后才回到跟着鼠标走。
  const active = pinned !== null && pinned < bars.length ? pinned : hovered ?? bars.length - 1;
  const activeBar = bars[active]!;
  const activeMarkers = byDate.get(activeBar.date) ?? [];
  const change = dayChange(bars, active);
  const ticks = [top, (top + bottom) / 2, bottom];
  const lastClose = bars.at(-1)!.close;
  const chipMax = chips ? Math.max(...chips.buckets.map((bucket) => bucket.weight), 0) : 0;
  const chipStep = chips && chips.buckets.length > 1
    ? Math.abs(chips.buckets[1]!.price - chips.buckets[0]!.price)
    : 0;
  const chipLow = chips && chips.buckets.length ? chips.buckets[0]!.price : 0;
  const chipHigh = chips && chips.buckets.length ? chips.buckets.at(-1)!.price : 0;
  const chipSpan = chipHigh - chipLow || 1;
  const chipY = (value: number) => PRICE_BOTTOM - ((value - chipLow) / chipSpan) * (PRICE_BOTTOM - PRICE_TOP);
  const chipHeight = chips && chipStep > 0
    ? Math.max(1, Math.min(4, Math.abs(chipY(chips.buckets[0]!.price - chipStep / 2) - chipY(chips.buckets[0]!.price + chipStep / 2))))
    : 2;

  const hasChips = chips !== null && chipMax > 0;
  const viewWidth = hasChips ? WIDTH : BASE_WIDTH;
  const indexAt = (event: PointerEvent<SVGSVGElement> | MouseEvent<SVGSVGElement>): number | null => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return null;
    const x = ((event.clientX - rect.left) / rect.width) * viewWidth;
    const index = Math.floor((x - LEFT) / slot);
    return index >= 0 && index < bars.length ? index : null;
  };
  const onPointer = (event: PointerEvent<SVGSVGElement>) => setHovered(indexAt(event));
  const onClick = (event: MouseEvent<SVGSVGElement>) => {
    const index = indexAt(event);
    if (index === null) return;
    setPinned((current) => (current === index ? null : index));
  };

  return (
    <figure className="mt-4">
      {/* 悬停信息固定两块：当日行情一行，当天的事件固定两行；换哪一天只换字，不挪动布局。 */}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-ui-caption">
        <span className="num font-bold text-ink">{activeBar.date}</span>
        <span className="num text-ink-2">
          开 {activeBar.open?.toFixed(2) ?? "—"} 高 {activeBar.high?.toFixed(2) ?? "—"} 低 {activeBar.low?.toFixed(2) ?? "—"} 收 {activeBar.close.toFixed(2)}
        </span>
        <span className={`num ${change > 0 ? "text-hot" : change < 0 ? "text-ok" : "text-ink-4"}`}>{percent(change)}</span>
        <span className="num text-ink-4">成交 {money(activeBar.volumeLots ?? 0)}</span>
        {pinned !== null && pinned < bars.length ? <span className="text-ui-micro-8 text-ink-4">已固定 · 再点一下取消</span> : null}
      </div>
      <div className="mt-1 h-11 space-y-1 text-ui-caption">
        {[0, 1].map((line) => {
          const marker = activeMarkers[line];
          return (
            <div key={line} className="flex h-5 min-w-0 items-baseline gap-2 whitespace-nowrap">
              {marker ? (
                <>
                  <span className={`shrink-0 ${marker.kind === "风险" ? "text-hot" : "text-accent"}`}>{marker.kind}</span>
                  {marker.url ? (
                    <a
                      href={marker.url} target="_blank" rel="noopener noreferrer"
                      className="min-w-0 truncate text-ink-3 hover:text-accent hover:underline"
                    >
                      {marker.title}
                    </a>
                  ) : (
                    <span className="min-w-0 truncate text-ink-3">{marker.title}</span>
                  )}
                  {marker.fiveDay ? (
                    <span className="num shrink-0 text-ink-4">
                      5 天后 <span className={valueTone(marker.fiveDay.ret)}>{percent(marker.fiveDay.ret)}</span>
                      （超额 <span className={valueTone(marker.fiveDay.excess)}>{percent(marker.fiveDay.excess)}</span>）
                    </span>
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-ui-micro-8 text-ink-4">
        <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-hot" />新闻涨</span>
        <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-ok" />新闻跌</span>
        <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-ink-3" />新闻无时间</span>
        <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-accent" />公告</span>
        <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-hot" />风险</span>
        <span className="flex items-center gap-1"><span className="h-px w-3 bg-accent" />MA20</span>
      </div>

      <svg
        viewBox={`0 0 ${viewWidth} 270`}
        className="mt-1 h-auto w-full"
        role="img"
        aria-label={`${label} 近 ${bars.length} 个交易日 K 线，最新收盘 ${last}`}
        onPointerMove={onPointer}
        onPointerLeave={() => setHovered(null)}
        onClick={onClick}
      >
        {ticks.map((value) => (
          <g key={`tick-${value}`}>
            <line x1={LEFT} x2={PLOT_RIGHT} y1={priceY(value)} y2={priceY(value)} className="stroke-line-soft" strokeWidth="1" />
            <text x={PRICE_LABEL_X} y={priceY(value) + 3} textAnchor="end" className="fill-ink-4 text-ui-micro-8">
              {value.toFixed(2)}
            </text>
          </g>
        ))}

        {bars.map((bar, index) => {
          const open = bar.open ?? bar.close;
          const rising = bar.close >= open;
          const x = center(index);
          const bodyTop = priceY(Math.max(open, bar.close));
          const bodyBottom = priceY(Math.min(open, bar.close));
          const volumeHeight = ((bar.volumeLots ?? 0) / maxVolume) * (VOLUME_BOTTOM - VOLUME_TOP);
          return (
            <g key={bar.date}>
              <line
                x1={x} x2={x} y1={priceY(bar.high ?? bar.close)} y2={priceY(bar.low ?? bar.close)}
                className={rising ? "stroke-hot" : "stroke-ok"} strokeWidth="1"
              />
              <rect
                x={x - bodyWidth / 2} y={bodyTop} width={bodyWidth}
                height={Math.max(0.8, bodyBottom - bodyTop)}
                className={rising ? "fill-hot" : "fill-ok"}
              />
              <rect
                x={x - bodyWidth / 2} y={VOLUME_BOTTOM - volumeHeight} width={bodyWidth}
                height={Math.max(0.5, volumeHeight)}
                className={rising ? "fill-hot/40" : "fill-ok/40"}
              />
            </g>
          );
        })}

        {maPoints.length > 1 ? (
          <path d={line(maPoints)} fill="none" className="stroke-accent" strokeWidth="1.4" strokeLinejoin="round" />
        ) : null}

        {/* 筹码分布在右侧单独一块：获利盘红、套牢盘绿，虚线是平均成本；超出当前价格区间的部分裁掉。 */}
        <defs>
          <clipPath id={clipId}>
            <rect x={CHIP_LEFT} y={PRICE_TOP} width={CHIP_WIDTH} height={PRICE_BOTTOM - PRICE_TOP} />
          </clipPath>
        </defs>
        {hasChips ? (
          <>
            <line
              x1={CHIP_LEFT - 6} x2={CHIP_LEFT - 6} y1={PRICE_TOP} y2={PRICE_BOTTOM}
              className="stroke-line" strokeWidth="1"
            />
            <text x={CHIP_LEFT} y={PRICE_TOP - 8} className="fill-ink-4 text-ui-micro-8">筹码分布</text>
            <g clipPath={`url(#${clipId})`} aria-hidden="true">
              {chips!.buckets.map((bucket) => {
                const width = (bucket.weight / chipMax) * CHIP_WIDTH;
                if (width < 0.1) return null;
                const y = chipY(bucket.price);
                return (
                  <rect
                    key={bucket.price}
                    x={CHIP_LEFT} y={y - chipHeight / 2} width={width} height={chipHeight}
                    className={bucket.price <= lastClose ? "fill-hot/50" : "fill-ok/50"}
                  />
                );
              })}
              <line
                x1={CHIP_LEFT} x2={CHIP_LEFT + CHIP_WIDTH} y1={chipY(chips!.avgCost)} y2={chipY(chips!.avgCost)}
                className="stroke-accent" strokeWidth="1" strokeDasharray="3 3"
              />
            </g>
            {[chipHigh, (chipHigh + chipLow) / 2, chipLow].map((value) => (
              <text
                key={`chip-tick-${value}`}
                x={CHIP_LEFT + CHIP_WIDTH + 4} y={chipY(value) + 3}
                className="fill-ink-4 text-ui-micro-8"
              >
                {value.toFixed(2)}
              </text>
            ))}
          </>
        ) : null}

        {/* 事件点：新闻在顶部一列，公告在成交量上方一列；风险类公告用红色。 */}
        {[...byDate].map(([date, list]) => {
          const index = indexOfDate.get(date);
          if (index === undefined) return null;
          const news = list.find((marker) => marker.type === "news");
          const announcement = list.find((marker) => marker.type === "announcement");
          return (
            <g key={`event-${date}`}>
              {news ? <circle cx={center(index)} cy={12} r={2.6} className={newsFill(news)} /> : null}
              {announcement ? (
                <circle
                  cx={center(index)} cy={EVENT_LANE} r={2.6}
                  className={announcement.kind === "风险" ? "fill-hot" : "fill-accent"}
                />
              ) : null}
            </g>
          );
        })}

        {hovered !== null || pinned !== null ? (
          <line
            x1={center(active)} x2={center(active)} y1={PRICE_TOP} y2={VOLUME_BOTTOM}
            className="stroke-line-strong" strokeWidth="1"
          />
        ) : null}

        <line x1={LEFT} x2={PLOT_RIGHT} y1={VOLUME_BOTTOM} y2={VOLUME_BOTTOM} className="stroke-line" strokeWidth="1" />
        <text x={LEFT} y={DATE_LINE} className="fill-ink-4 text-ui-micro-8">{first}</text>
        <text x={PLOT_RIGHT} y={DATE_LINE} textAnchor="end" className="fill-ink-4 text-ui-micro-8">{last}</text>
      </svg>
      {chips ? (
        <p className="mt-1 text-ui-caption text-ink-4">
          筹码分布（{chips.date}）：获利盘 <span className="num text-hot">{(chips.profitRatio * 100).toFixed(1)}%</span>
          ，平均成本 <span className="num text-ink-2">{chips.avgCost.toFixed(2)}</span>
          {chips.cost90 ? (
            <>，90% 成本区间 <span className="num text-ink-2">{chips.cost90.low.toFixed(2)}–{chips.cost90.high.toFixed(2)}</span></>
          ) : null}
        </p>
      ) : null}
      <figcaption className="mt-1 text-ui-micro-8 text-ink-4">
        近 {bars.length} 个交易日，前复权；红线为涨、绿线为跌，下方为成交量。右侧独立区域是最近一个交易日的筹码分布，使用自己的价格刻度覆盖近 750 个交易日，红色为获利盘、绿色为套牢盘，虚线为平均成本。圆点是这个主题的精选新闻（顶部）和自选股公告（成交量上方）：有发布时刻的新闻按它对应交易日的收盘涨跌标红或标绿（交易日 15:00 前看当天，之后看下一个交易日），只有日期的保持灰色。划过看当天的数据和标题，以及该股事件后 5 天相对沪深300 的涨跌与超额；点一下某一天把当天固定住（划过别的日期也不变），再点一下取消。数据可能延迟，不构成投资建议。
      </figcaption>
    </figure>
  );
}
