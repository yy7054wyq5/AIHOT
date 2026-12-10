// What the site's modules add to the web pages (site/modules/index.ts).
import type { WebModule } from "@aihot/web/modules";
import watchlist from "@aihot/watchlist/web/index";

export const WEB_MODULES: readonly WebModule[] = [watchlist];
