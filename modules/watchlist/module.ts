import { defineModule } from "@aihot/contracts/modules";

export default defineModule({
  name: "watchlist",
  apiPaths: [/^\/api\/site\/watchlist\//],
});
