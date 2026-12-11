// 回填历史公告，只写进 watchlist_announcements 供事件研究用，不推进精选（不产生模型调用）。
// 用法：node --env-file=.env modules/watchlist/scripts/announcements-history.ts [--days 1100]
import { closeDb } from "@aihot/backend/db";
import { queryAnnouncements } from "../lib/announcements.ts";
import { markAnnouncementSeen } from "../lib/store.ts";
import { WATCHLIST } from "../lib/watchlist.ts";

const daysArg = process.argv.indexOf("--days");
const days = daysArg > 0 ? Number(process.argv[daysArg + 1]) || 1100 : 1100;
const WINDOW_DAYS = 90;

async function main(): Promise<void> {
  const now = new Date();
  for (const stock of WATCHLIST) {
    let written = 0;
    let seen = 0;
    for (let offset = days; offset > 0; offset -= WINDOW_DAYS) {
      const end = new Date(now.getTime() - (offset - WINDOW_DAYS) * 86_400_000);
      const start = new Date(now.getTime() - offset * 86_400_000);
      const first = await queryAnnouncements(stock, start, end, 1, 30);
      const pages = Math.min(first.pages, 5);
      for (let page = 1; page <= pages; page++) {
        const { items } = page === 1 ? first : await queryAnnouncements(stock, start, end, page, 30);
        for (const item of items) {
          if (await markAnnouncementSeen(stock.code, item.id, item.at, item.title)) written++;
          seen++;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    console.log(`${stock.name} (${stock.code}): 见到 ${seen} 条，新记 ${written} 条`);
  }
}

main()
  .then(() => closeDb())
  .catch(async (error) => {
    console.error(error);
    await closeDb();
    process.exit(1);
  });
