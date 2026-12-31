// The backend of the site's modules, installed by the api and the worker when they start (site/modules/index.ts).
import type { ServerModule } from "@aihot/backend/modules";
import watchlist from "@aihot/watchlist/server";
import { WATCHLIST } from "@aihot/watchlist/lib/watchlist";
import { brainServer } from "@aihot/brain/server";

export const SERVER_MODULES: readonly ServerModule[] = [watchlist, brainServer(WATCHLIST)];
