// 给 watchlist_daily 里已有的日线回填每日换手率，主题页的筹码分布用它按换手衰减旧筹码。
// 用法：node --env-file=.env modules/watchlist/scripts/backfill-turnover.ts [--limit 750]
import { closeDb } from "@aihot/backend/db";
import { fetchDaily, saveTurnoverRates } from "../lib/daily.ts";
import { WATCHLIST } from "../lib/watchlist.ts";

const limitArg = process.argv.indexOf("--limit");
const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) || 750 : 750;

async function main(): Promise<void> {
  for (const stock of WATCHLIST) {
    try {
      const bars = await fetchDaily(stock.symbol, limit);
      const rates = new Map(bars.flatMap((bar) => (bar.turnoverRate === null ? [] : [[bar.date, bar.turnoverRate] as const])));
      const updated = await saveTurnoverRates(stock.code, rates);
      console.log(`${stock.name} (${stock.code}): 换手率 ${rates.size} 天，更新日线 ${updated} 根`);
    } catch (error) {
      console.error(`${stock.name} (${stock.code}): ${error instanceof Error ? error.message : String(error)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

main()
  .then(() => closeDb())
  .catch(async (error) => {
    console.error(error);
    await closeDb();
    process.exit(1);
  });
