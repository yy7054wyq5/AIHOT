// 自选股在网页上的部分：侧栏入口，和自选股主题页上的行情。
// 只引用网页插口的类型，不引用引擎的模块代码：这个文件由 api、worker 和网页三边一起编译。
import type { WebModule } from "@aihot/web/modules";
import { L } from "@aihot/contracts/i18n";
import { IconCandles } from "./icons.tsx";

const watchlist: WebModule = {
  name: "watchlist",
  sidebar: {
    sectionKey: "watchlist",
    section: L("自选股", "Watchlist"),
    items: [{ to: "/watchlist", label: L("自选股看板", "Watchlist"), icon: IconCandles }],
  },
  topicPage: () => import("./topic-part.tsx"),
};

export default watchlist;
