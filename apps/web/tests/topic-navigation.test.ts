import { after, before, test } from "node:test";
import { chromium, expect, type Browser } from "@playwright/test";
import { WATCHLIST } from "../../../modules/watchlist/lib/watchlist.ts";
import { fakeApi, startWebServer, visit, type WebServer } from "./web-server.ts";

let web: WebServer;
let browser: Browser;

before(async () => {
  await Promise.all([
    startWebServer(fakeApi((url) => {
      if (url.pathname === "/api/site/topics") return { groups: [], topics: [] };
      if (url.pathname === "/api/site/topics/longyuan-power") {
        return {
          topic: { slug: "longyuan-power", name: "龙源电力", group: "company", groupName: "公司", definition: "Fixture", brand: null, total: 0, recent: 0, poolTotal: 0, indexable: false, latest: null },
          modules: {},
          items: [],
          page: 1,
          pageCount: 1,
          pageSize: 20,
        };
      }
    })).then((server) => { web = server; }),
    chromium.launch().then((instance) => { browser = instance; }),
  ]);
});

after(async () => {
  await browser?.close();
  await web?.stop();
});

test("Topics groups collapse in desktop and rail navigation and open above the phone bar", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  try {
    await visit(page, `${web.origin}/more`);
    const tabs = page.getByRole("navigation", { name: "底部导航" });
    const trigger = tabs.getByRole("button", { name: "主题" });
    expect(await tabs.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("link", { name: WATCHLIST[0]!.name, exact: true })).toHaveCount(0);

    await trigger.click();
    const menu = page.getByRole("navigation", { name: "主题" });
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("link")).toHaveCount(WATCHLIST.length + 1);
    const menuBox = await menu.boundingBox();
    const tabsBox = await tabs.boundingBox();
    expect(menuBox && tabsBox && menuBox.y + menuBox.height <= tabsBox.y).toBe(true);
    for (const stock of WATCHLIST) await expect(menu.getByRole("link", { name: stock.name, exact: true })).toBeVisible();
    await expect(menu.getByRole("link", { name: "全部主题", exact: true })).toBeVisible();

    await menu.getByRole("link", { name: WATCHLIST[0]!.name, exact: true }).click();
    await expect(page).toHaveURL(/\/topics\/longyuan-power$/);
    await expect(page.locator("h1").filter({ hasText: WATCHLIST[0]!.name })).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const reopened = page.getByRole("navigation", { name: "主题" });
    await expect(reopened.getByRole("link")).toHaveCount(WATCHLIST.length + 1);
    await expect(reopened.getByRole("link", { name: WATCHLIST[0]!.name, exact: true })).toHaveAttribute("aria-current", "page");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await page.setViewportSize({ width: 1100, height: 844 });
    await visit(page, `${web.origin}/more`);
    const sidebar = page.getByRole("navigation", { name: "主导航" });
    const sidebarTrigger = sidebar.getByRole("button", { name: "主题" });
    await expect(sidebarTrigger).toHaveAttribute("aria-expanded", "false");
    await sidebarTrigger.click();
    await expect(sidebarTrigger).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("link", { name: WATCHLIST[0]!.name, exact: true })).toBeVisible();
    await sidebarTrigger.click();
    await expect(sidebarTrigger).toHaveAttribute("aria-expanded", "false");

    await page.setViewportSize({ width: 800, height: 844 });
    await visit(page, `${web.origin}/more`);
    const rail = page.getByRole("navigation", { name: "主导航" });
    const railTrigger = rail.getByRole("button", { name: "主题" });
    await railTrigger.click();
    const railMenu = page.getByRole("navigation", { name: "主题" });
    await expect(railMenu.getByRole("link")).toHaveCount(WATCHLIST.length + 1);
    await expect(railMenu.getByRole("link", { name: "全部主题", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(railTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(railTrigger).toBeFocused();
  } finally {
    await context.close();
  }
});
