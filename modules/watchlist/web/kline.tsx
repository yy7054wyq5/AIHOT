// 主题页上的 K 线：最近 120 根前复权日线，蜡烛 + MA20 + 成交量。
// 自己画 SVG，不引图表库：一份静态图，跟着深浅色主题走，也不增加前端依赖。
import type { KLineBar } from "./api-types.ts";

const WIDTH = 720;
const PRICE_TOP = 12;
const PRICE_BOTTOM = 176;
const VOLUME_TOP = 196;
const VOLUME_BOTTOM = 248;
const LEFT = 8;
const RIGHT = 66;
const PLOT_WIDTH = WIDTH - LEFT - RIGHT;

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

export function KLine({ bars, label }: { bars: readonly KLineBar[]; label: string }) {
  if (bars.length < 2) return null;
  const highs = bars.map((bar) => bar.high ?? bar.close);
  const lows = bars.map((bar) => bar.low ?? bar.close);
  const high = Math.max(...highs);
  const low = Math.min(...lows);
  const span = high - low || high * 0.02 || 1;
  const top = high + span * 0.04;
  const bottom = low - span * 0.04;
  const priceY = (value: number) =>
    PRICE_BOTTOM - ((value - bottom) / (top - bottom)) * (PRICE_BOTTOM - PRICE_TOP);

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

  const ticks = [top, (top + bottom) / 2, bottom];
  const last = bars.at(-1)!;

  return (
    <figure className="mt-4">
      <svg
        viewBox={`0 0 ${WIDTH} 260`}
        className="h-auto w-full"
        role="img"
        aria-label={`${label} 近 ${bars.length} 个交易日 K 线，最新收盘 ${last.close.toFixed(2)}`}
      >
        {ticks.map((value) => (
          <g key={`tick-${value}`}>
            <line x1={LEFT} x2={LEFT + PLOT_WIDTH} y1={priceY(value)} y2={priceY(value)} className="stroke-line-soft" strokeWidth="1" />
            <text x={WIDTH - 4} y={priceY(value) + 3} textAnchor="end" className="fill-ink-4 text-ui-micro-8">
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

        <line x1={LEFT} x2={LEFT + PLOT_WIDTH} y1={VOLUME_BOTTOM} y2={VOLUME_BOTTOM} className="stroke-line" strokeWidth="1" />
        <text x={LEFT} y={VOLUME_TOP - 6} className="fill-accent text-ui-micro-8">MA20</text>
        <text x={LEFT} y={VOLUME_BOTTOM + 10} className="fill-ink-4 text-ui-micro-8">{bars[0]!.date}</text>
        <text x={LEFT + PLOT_WIDTH} y={VOLUME_BOTTOM + 10} textAnchor="end" className="fill-ink-4 text-ui-micro-8">{last.date}</text>
      </svg>
      <figcaption className="mt-1 text-ui-micro-8 text-ink-4">
        近 {bars.length} 个交易日，前复权；红线为涨、绿线为跌，下方为成交量。数据可能延迟，不构成投资建议。
      </figcaption>
    </figure>
  );
}
