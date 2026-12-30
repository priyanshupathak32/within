import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { account, expect, send, spend, test } from "./helpers";

const open = ["/", "/login", "/signup", "/forgot", "/privacy", "/terms", "/no-such-page"];
const signedIn = ["/app", "/app/review", "/app/limits", "/app/settings", "/app/repeating", "/app/goals", "/app/loans", "/app/worth", "/app/people", "/app/year", "/app/import"];

/** One of everything, so no screen is checked empty. */
async function extras(page: Page, categoryId: string, name: string) {
  await send(page, "POST", "/repeats", { categoryId, amount: 9_876_543_210_12, note: name, every: "week", startsOn: "2026-12-30", today: "2026-12-29", times: 9 });
  await send(page, "POST", "/transactions", { categoryId: null, amount: 9_876_543_210_12, spentOn: "2026-12-01", note: name });
  await send(page, "POST", "/goals", { name, target: 9_876_543_210_12, dueOn: "2027-12-31" });
  for (const kind of ["own", "owe"]) await send(page, "POST", "/accounts", { name, kind, balance: 9_876_543_210_12, on: "2026-10-01" });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`accessibility, ${colorScheme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const check = async (path: string) => {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      if (path === "/app/review") await expect(page.getByRole("heading", { name: "Six months side by side" })).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect.soft(violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
    };
    for (const path of open) await check(path);
    const { ids } = await account(page, { Groceries: 9000, "Eating out": 4000, Bills: 1000 });
    for (const m of ["09", "10", "11", "12"]) {
      await spend(page, ids["Eating out"]!, 5000, `2026-${m}-02`, "Dinner");
      await spend(page, ids.Bills!, 900, `2026-${m}-02`);
    }
    await extras(page, ids.Bills!, "Rent");
    for (const path of signedIn) await check(path);
    await page.goto("/app");
    await page.getByRole("button", { name: /Edit Bills/ }).click();
    expect.soft((await new AxeBuilder({ page }).include("dialog").analyze()).violations.map((v) => v.id)).toEqual([]);
  });
}

for (const width of [320, 390, 768]) {
  test(`nothing spills sideways at ${width}px, even with extreme data`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const long = "Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww";
    const { ids } = await account(page, { [long]: 99_999_999_999, "Eating out": 4000 });
    await spend(page, ids[long]!, 123_456_789_012.34, "2026-12-01", "x".repeat(200));
    await spend(page, ids[long]!, 98_765_432_101.99, "2026-11-01");
    await extras(page, ids[long]!, long);
    for (const path of [...open, ...signedIn]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width);
    }
  });
}
