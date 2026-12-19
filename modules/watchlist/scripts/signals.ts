// 自选股公告事件后的表现：只统计历史，不给买卖结论，也不构成投资建议。
// 用法：node --env-file=.env modules/watchlist/scripts/signals.ts [--refresh] [--days 800] [--json]
//   --refresh  先抓一次日线（自选股 + 沪深300）
//   --days     看多少天内的公告事件（默认 800）
//   --json     输出 JSON，便于再加工
import { closeDb } from "@aihot/backend/db";
import { BENCHMARK, fetchDaily, readDaily, saveDaily } from "../lib/daily.ts";
import { classifyAnnouncement, eventOutcomes, HORIZONS, splitByTime, summarize, type Horizon, type Summary } from "../lib/stats.ts";
import { BUYBACK_KINDS, ensureMetrics, fetchTotalShares, sizeTier, type AnnouncementMetrics } from "../lib/metrics.ts";
import { readEvents, type WatchEvent } from "../lib/store.ts";
import { WATCHLIST } from "../lib/watchlist.ts";

const args = new Set(process.argv.slice(2));
const daysArg = process.argv.indexOf("--days");
const days = daysArg > 0 ? Number(process.argv[daysArg + 1]) || 800 : 800;
const json = args.has("--json");

const pct = (value: number) => `${value >= 0 ? "+" : ""}${(value * 100).toFixed(2)}%`;

interface Row {
  kind: string;
  horizons: Record<Horizon, Summary | null>;
  /** 每条事件的日期与 D+5 超额，样本外检验用。 */
  sample: Array<{ date: string; value: number | null }>;
}

interface StockReport {
  code: string;
  name: string;
  bars: number;
  firstBar: string | null;
  lastBar: string | null;
  events: number;
  rows: Row[];
}

/** 回购/增持公告的规模比例：公告写了占总股本就用它，只写金额的用“金额 ÷（事件前收盘 × 总股本）”折算。 */
function ratioOf(metrics: AnnouncementMetrics | null, close: number | null, shares: number | undefined): number | null {
  if (metrics?.ratioPct != null) return metrics.ratioPct;
  if (metrics?.amountYuan != null && shares && shares > 0 && close && close > 0) return (metrics.amountYuan / (close * shares)) * 100;
  return null;
}

function closeBefore(bars: readonly { date: string; close: number }[], date: string): number | null {
  let close: number | null = null;
  for (const bar of bars) { if (bar.date < date) close = bar.close; else break; }
  return close;
}

/** 窗口里的事件按类型（回购类再按规模档）汇总成 D+1/D+3/D+5 的超额收益。 */
async function report(events: readonly WatchEvent[], shares: Record<string, number>): Promise<StockReport[]> {
  const benchmark = await readDaily(BENCHMARK.code);
  const out: StockReport[] = [];
  for (const stock of WATCHLIST) {
    const bars = await readDaily(stock.code);
    const mine = events.filter((event) => event.code === stock.code);
    // 同一天同一类（回购类同一规模档）只算一次；同一天不同类的公告各算各的（价格相同，但对照的是各自那类历史）。
    const byKind = new Map<string, Array<{ date: string; excess: Record<Horizon, number | null> }>>();
    const seen = new Set<string>();
    for (const event of mine) {
      if (!event.title) continue;
      const date = event.publishedAt.toISOString().slice(0, 10);
      const kind = classifyAnnouncement(event.title);
      let key: string = kind;
      if (BUYBACK_KINDS.has(kind)) {
        const ratio = ratioOf(event.metrics, closeBefore(bars, date), shares[stock.code]);
        key = `${kind}·${sizeTier(ratio)}`;
      }
      if (seen.has(`${date}|${key}`)) continue;
      seen.add(`${date}|${key}`);
      const outcome = eventOutcomes(bars, benchmark, date);
      if (!outcome) continue;
      const list = byKind.get(key) ?? [];
      list.push({ date, excess: outcome.excess });
      byKind.set(key, list);
    }
    const rows: Row[] = [...byKind].map(([kind, list]) => ({
      kind,
      horizons: Object.fromEntries(HORIZONS.map((horizon) => {
        const values = list.map((item) => item.excess[horizon]).filter((value): value is number => value !== null);
        return [horizon, summarize(values)];
      })) as Record<Horizon, Summary | null>,
      sample: list.map((item) => ({ date: item.date, value: item.excess[5] })),
    })).sort((a, b) => a.kind.localeCompare(b.kind, "zh"));

    out.push({
      code: stock.code,
      name: stock.name,
      bars: bars.length,
      firstBar: bars[0]?.date ?? null,
      lastBar: bars.at(-1)?.date ?? null,
      events: mine.length,
      rows,
    });
  }
  return out;
}

async function main(): Promise<void> {
  if (args.has("--refresh")) {
    for (const target of [...WATCHLIST, BENCHMARK]) {
      const bars = await fetchDaily(target.symbol, 750);
      await saveDaily(target.code, bars);
      console.error(`日线 ${target.name} ${target.code}: ${bars.length} 根`);
    }
  }

  let events = await readEvents(days);
  if (!args.has("--no-fetch")) {
    const fetched = await ensureMetrics(events);
    if (fetched) {
      console.error(`回购/增持规模：新解析 ${fetched} 条公告`);
      events = await readEvents(days);
    }
  }
  const shares = await fetchTotalShares();
  const report_ = await report(events, shares);
  if (json) {
    console.log(JSON.stringify({ benchmark: BENCHMARK.name, days, stocks: report_ }, null, 2));
    return;
  }

  console.log(`自选股公告事件后的超额收益（相对${BENCHMARK.name}）`);
  console.log(`统计窗口：近 ${days} 天的公告；基准价 = 公告前最后一个交易日收盘价。这只是历史统计，不构成投资建议。`);
  console.log("口径：n 是事件日数（同一天的多条公告算一天），只有日线覆盖期内的事件参与统计；n < 5 的行只作参考。");
  console.log("");
  for (const stock of report_) {
    console.log(`${stock.name} (${stock.code})  日线 ${stock.bars} 根 ${stock.firstBar ?? "—"} ~ ${stock.lastBar ?? "—"}  公告 ${stock.events} 条`);
    if (!stock.rows.length) {
      console.log("  样本不足：还没有可用的事件与日线对照。\n");
      continue;
    }
    console.log("  类型      D+1                          D+3                          D+5");
    for (const row of stock.rows) {
      const cells = HORIZONS.map((horizon) => {
        const summary = row.horizons[horizon];
        return summary
          ? `${pct(summary.mean)} n=${summary.n} 胜率${Math.round(summary.winRate * 100)}% 最差${pct(summary.worst)}${summary.n < 5 ? "（样本少）" : ""}`
          : "—";
      });
      console.log(`  ${row.kind.padEnd(5, "　")}   ${cells.map((cell) => cell.padEnd(27)).join(" ")}`);
    }

    // 样本外检验：同一口径只看 D+5，按时间切 70/30。样本内有效、样本外消失的，就是噪声。
    const check = stock.rows.filter((row) => row.horizons[5]);
    if (check.length) {
      console.log("  样本外检验（D+5 超额，按时间 70/30 切）");
      for (const row of check) {
        const { inside, outside } = splitByTime(row.sample);
        const of = (list: Array<{ value: number | null }>) => summarize(list.map((item) => item.value).filter((value): value is number => value !== null));
        const line = (label: string, summary: Summary | null) =>
          `${label} ${summary ? `${pct(summary.mean)} n=${summary.n} 胜率${Math.round(summary.winRate * 100)}%${summary.n < 10 ? "（少）" : ""}` : "—"}`;
        console.log(`  ${row.kind.padEnd(5, "　")}   ${[line("全样本", row.horizons[5]), line("样本内", of(inside)), line("样本外", of(outside))].join("   ")}`);
      }
    }
    console.log("");
  }
}

main()
  .then(() => closeDb())
  .catch(async (error) => {
    console.error(error);
    await closeDb();
    process.exit(1);
  });
