// 事件后的表现：拿公告发布前最后一个交易日的收盘价作基准，算 D+1、D+3、D+5 的收益，
// 再减掉同期沪深300 的收益，得到超额。只做描述统计，不推断因果，也不给买卖结论。
import { beijingDate } from "@aihot/contracts/time";

export interface Bar {
  /** YYYY-MM-DD。 */
  date: string;
  close: number;
}

export const HORIZONS = [1, 3, 5] as const;
export type Horizon = (typeof HORIZONS)[number];

export interface EventOutcome {
  /** 基准日（事件前最后一个交易日）。 */
  base: string;
  /** 各期限的绝对收益，小数：0.012 是 +1.2%。 */
  ret: Record<Horizon, number | null>;
  /** 各期限相对沪深300 的超额收益，小数。 */
  excess: Record<Horizon, number | null>;
}

/** 严格早于 date 的最后一根 K 线的下标；没有就是 -1。 */
function lastIndexBefore(bars: readonly Bar[], date: string): number {
  let found = -1;
  for (let i = 0; i < bars.length; i++) {
    if (bars[i]!.date < date) found = i;
    else break;
  }
  return found;
}

export function eventOutcomes(bars: readonly Bar[], benchmark: readonly Bar[], eventDate: string): EventOutcome | null {
  const index = lastIndexBefore(bars, eventDate);
  const benchIndex = lastIndexBefore(benchmark, eventDate);
  if (index < 0 || benchIndex < 0) return null;
  const base = bars[index]!;
  const benchBase = benchmark[benchIndex]!;
  const ret = { 1: null, 3: null, 5: null } as Record<Horizon, number | null>;
  const excess = { 1: null, 3: null, 5: null } as Record<Horizon, number | null>;
  for (const horizon of HORIZONS) {
    const target = bars[index + horizon];
    const benchTarget = benchmark[benchIndex + horizon];
    if (!target || !benchTarget) continue;
    const value = target.close / base.close - 1;
    ret[horizon] = value;
    excess[horizon] = value - (benchTarget.close / benchBase.close - 1);
  }
  return { base: base.date, ret, excess };
}

const DAY_MS = 86_400_000;
const BEIJING_MS = 8 * 3600_000;
/** A 股 15:00 收盘（北京时间），按当天 0 点起的分钟数。 */
const CLOSE_MINUTES = 15 * 60;

/**
 * 一条带时刻的事件对应哪个交易日的收盘涨跌：交易日 15:00 前发布的落在当天，15:00 后或非交易日发布的落到下一个交易日，
 * 拿落到的交易日收盘和它前一个交易日收盘比。只有日期（北京时间整 0 点）或日线还没到那一天的，返回 null。
 */
export function eventMove(bars: readonly Bar[], at: Date | null): number | null {
  if (!at) return null;
  const sinceMidnight = (at.getTime() + BEIJING_MS) % DAY_MS;
  if (sinceMidnight === 0) return null;
  const day = beijingDate(at);
  let index = sinceMidnight < CLOSE_MINUTES * 60_000 ? bars.findIndex((bar) => bar.date === day) : -1;
  if (index < 0) index = bars.findIndex((bar) => bar.date > day);
  if (index <= 0) return null;
  const base = bars[index - 1]!.close;
  return base > 0 ? bars[index]!.close / base - 1 : null;
}

export interface Summary {
  /** 样本数（有该期限数据的才有）。 */
  n: number;
  /** 均值，小数。 */
  mean: number;
  /** 胜率（收益 > 0 的比例），0–1。 */
  winRate: number;
  worst: number;
  best: number;
}

export function summarize(values: readonly number[]): Summary | null {
  if (!values.length) return null;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    n: values.length,
    mean,
    winRate: values.filter((value) => value > 0).length / values.length,
    worst: Math.min(...values),
    best: Math.max(...values),
  };
}

export type EventKind = "业绩" | "订单中标" | "股权激励" | "回购注销" | "回购增持" | "风险" | "停复牌" | "其他";

// 顺序就是优先级：先认最硬的风险与停复牌，再认订单、业绩、回购。
const RULES: Array<[EventKind, RegExp]> = [
  ["停复牌", /停牌|复牌/],
  ["风险", /立案|处罚|警示函|问询|诉讼|仲裁|退市|风险提示|减值|计提|终止|失败|预亏|亏损/],
  ["订单中标", /中标|订单|合同|框架协议/],
  ["业绩", /业绩|年报|季报|半年报|快报|预告|经营数据|发电量|销量|产量/],
  // 限制性股票、股票期权的回购注销是激励对象离职或考核未达标，和用自有资金回购并注销不是一回事。
  ["股权激励", /限制性股票|股票期权|股权激励/],
  ["回购注销", /回购[^，。]{0,10}注销|注销[^，。]{0,10}回购/],
  ["回购增持", /回购|增持|减持|分红|权益分派/],
];

/** 只按标题粗分类，够用就好；分类本身写在页面上，读者能看到依据。 */
export function classifyAnnouncement(title: string): EventKind {
  for (const [kind, rule] of RULES) if (rule.test(title)) return kind;
  return "其他";
}

/**
 * 按时间切样本：前 share 作样本内，其余作样本外。样本外还要在同一个口径下再看一遍，
 * 样本内看起来有效的规律，样本外往往只剩噪声。
 */
export function splitByTime<T extends { date: string }>(entries: readonly T[], share = 0.7): { inside: T[]; outside: T[] } {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const cut = Math.floor(sorted.length * share);
  return { inside: sorted.slice(0, cut), outside: sorted.slice(cut) };
}

/**
 * 把公告整理成“事件”：按公告自己的标题分类，同一天同一类只算一次（同一天的多条同类公告走同一段价格）。
 * 同一天不同类的公告各算一次，各自对照自己那类的历史。
 */
export function eventDays(events: readonly { title: string; date: string }[]): Array<{ date: string; kind: EventKind }> {
  const seen = new Set<string>();
  const out: Array<{ date: string; kind: EventKind }> = [];
  for (const event of events) {
    if (!event.title) continue;
    const kind = classifyAnnouncement(event.title);
    const key = `${event.date}|${kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ date: event.date, kind });
  }
  return out;
}
