// What the site's modules add to the web pages (site/modules/index.ts).
import type { WebModule } from "@aihot/web/modules";
import brain from "@aihot/brain/web/index";
import watchlist from "@aihot/watchlist/web/index";

export const WEB_MODULES: readonly WebModule[] = [brain, watchlist];
