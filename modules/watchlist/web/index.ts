// 自选股在网页上的部分：折叠主题导航，和自选股主题页上的行情。
// 只引用网页插口的类型，不引用引擎的模块代码：这个文件由 api、worker 和网页三边一起编译。
import type { WebModule } from "@aihot/web/modules";
import { L } from "@aihot/contracts/i18n";
import { WATCHLIST } from "../lib/watchlist.ts";
import { IconCandles } from "./icons.tsx";

const stockItems = WATCHLIST.map((stock) => ({
  to: `/topics/${stock.topicSlug}`,
  label: L(stock.name, stock.name),
  icon: IconCandles,
}));

const watchlist: WebModule = {
  name: "watchlist",
  navigationGroups: [{
    key: "topics",
    to: "/topics",
    label: L("主题", "Topics"),
    icon: IconCandles,
    items: [...stockItems, { to: "/topics", label: L("全部主题", "All topics"), icon: IconCandles }],
  }],
  topicPage: () => import("./topic-part.tsx"),
};

export default watchlist;
