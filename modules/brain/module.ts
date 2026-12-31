import { defineModule } from "@aihot/contracts/modules";

// 个股研判：公开首页（长期档案、投资逻辑、历史判断与复盘），和它读的公开接口。
// path 为空表示首页 /，旧的后台页 /admin/brain 已移除。
export default defineModule({
  name: "brain",
  pages: [{ path: "", file: "web/page.tsx" }],
  apiPaths: [/^\/api\/site\/brain(?:\/|$)/],
});
