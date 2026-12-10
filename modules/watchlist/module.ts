import { defineModule } from "@aihot/contracts/modules";

// 自选股看板：一页网页，加它读的行情接口（网页只通过 HTTP 读 api）。
export default defineModule({
  name: "watchlist",
  pages: [{ path: "watchlist", file: "web/page.tsx" }],
  apiPaths: [/^\/api\/site\/watchlist\//],
});
