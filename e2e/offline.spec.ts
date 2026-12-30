import type { Page } from "@playwright/test";
import { account, addExpense, expect, heading, PW, send, spend, test } from "./helpers";

test.use({ serviceWorkers: "allow" });
test.skip(({ browserName }) => browserName !== "chromium", "Playwright can cut off a service worker only in Chromium");
const screens = ["/app", "/app/review", "/app/limits", "/app/repeating", "/app/goals", "/app/loans", "/app/worth", "/app/people", "/app/year", "/app/settings", "/app/sharing"];
const kept = (page: Page) => page.evaluate(async () => (await (await caches.open("pages-v1")).keys()).length);
/** Opens the app and waits until this device could manage alone. */
async function settle(page: Page) {
  await page.goto("/app");
  await expect(page.locator("h1")).toBeVisible();
  await expect.poll(() => kept(page)).toBe(screens.length);
  await page.waitForLoadState("networkidle");
}
const menu = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
const notice = (page: Page) => page.getByText("You’re offline. This is what was last saved on this device.");

test("every screen opens without internet, by menu and from cold", async ({ page, context }) => {
  const { ids } = await account(page);
  await spend(page, ids.Groceries!, 1000, "2026-12-05", "Shop");
  await settle(page);
  await page.goto("/app/review");
  await expect(heading(page, "You have ₹12,000 left in December")).toBeVisible();
  await context.setOffline(true);
  for (const [name, title] of [["Month", "₹12,000 left"], ["Review", "You have ₹12,000 left in December"]] as const) {
    await menu(page, name);
    await expect(heading(page, title)).toBeVisible();
  }
  await expect(notice(page)).toBeVisible();
  for (const path of screens) {
    await page.goto(path);
    await expect(page.locator("h1, .error").first(), path).toBeVisible();
  }
  await page.goto("/app?month=2025-01"); // Never looked at on this device.
  await expect(page.getByText("You seem to be offline.")).toBeVisible();
  await context.setOffline(false);
  await spend(page, ids.Groceries!, 500, "2026-12-06", "From another device");
  await page.goto("/app"); // Back online, the newest version of everything shows straight away.
  await expect(heading(page, "₹11,500 left")).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test("expenses added offline survive a restart, count at once, and arrive once", async ({ page, context }) => {
  const { ids } = await account(page);
  await spend(page, ids.Groceries!, 1000, "2026-12-05", "Shop");
  await page.goto("/app/review");
  await expect(heading(page, "You have ₹12,000 left in December")).toBeVisible();
  await settle(page);
  await context.setOffline(true);
  await addExpense(page, "Groceries", "300", "In the lift");
  await expect(page.getByText("Added ₹300. Groceries has ₹7,700 left. It’s kept on this device until you’re back online.")).toBeVisible();
  await expect(page.locator(".add").getByLabel("Amount")).toHaveValue("");
  await addExpense(page, "Income", "5000", "Refund", "Add income");
  await expect(heading(page, "₹11,700 left")).toBeVisible();
  await page.reload();
  await expect(heading(page, "₹11,700 left")).toBeVisible();
  await expect(page.locator(".due")).toContainText("In the lift");
  await menu(page, "Review");
  await expect(heading(page, "You have ₹11,700 left in December")).toBeVisible();

  // What needs the server says so, and keeps what was typed.
  await menu(page, "Plan");
  await expect(page.getByText("You seem to be offline.").or(page.getByLabel("Name", { exact: true }))).toBeVisible();
  await menu(page, "Month");
  await expect(heading(page, "Waiting to send")).toBeVisible();

  await context.setOffline(false); // The browser announces it; nothing to tap.
  await expect(heading(page, "Waiting to send")).toHaveCount(0);
  await expect(page.locator(".tx li")).toHaveCount(3);
  await expect(heading(page, "₹11,700 left")).toBeVisible();
  expect((await send(page, "GET", "/transactions?month=2026-12")).transactions.map((t: any) => t.note).sort()).toEqual(["In the lift", "Refund", "Shop"]);
});

test("one the server refuses is explained, not lost or retried for ever", async ({ page, context }) => {
  const { ids } = await account(page);
  await settle(page);
  await context.setOffline(true);
  await addExpense(page, "Groceries", "90", "Orphan");
  await expect(heading(page, "Waiting to send")).toBeVisible();
  await send(page, "DELETE", `/categories/${ids.Groceries}`); // Meanwhile, on another device.
  await context.setOffline(false);
  await expect(page.getByText("Not saved: Choose one of your categories.")).toBeVisible();
  await page.getByRole("button", { name: "Discard ₹90" }).click();
  await expect(heading(page, "Waiting to send")).toHaveCount(0);
});

test("signing out leaves nothing on the device", async ({ page, context }) => {
  const { ids } = await account(page);
  await spend(page, ids.Groceries!, 1000, "2026-12-05", "Private purchase");
  await settle(page);
  await context.setOffline(true);
  await addExpense(page, "Groceries", "20", "Unsent");
  await expect(heading(page, "Waiting to send")).toBeVisible();
  await page.goto("/app/settings");
  await expect(page.getByText("1 expense hasn’t been sent yet. Signing out loses it.")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("hasn’t been sent yet")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/");
  const left = await page.evaluate(async () => {
    const out: string[] = Object.values({ ...localStorage });
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) if (!r.url.includes("/_next/static/")) out.push(r.url);
    return out.join("\n");
  });
  expect(left).not.toMatch(/Private|Unsent|api\/v1|\/app/);
  await context.setOffline(true);
  await page.goto("/app");
  await expect(heading(page, "You’re offline")).toBeVisible();
  await expect(page.getByText("₹")).toHaveCount(0);
});

test("a session that ended while away: sign in again and the expense still arrives", async ({ page, context }) => {
  const { email } = await account(page);
  await settle(page);
  await context.setOffline(true);
  await addExpense(page, "Groceries", "40", "Kept");
  await expect(heading(page, "Waiting to send")).toBeVisible();
  await send(page, "POST", "/auth/logout"); // Ends the session behind the page's back.
  await context.setOffline(false);
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(heading(page, "₹12,960 left")).toBeVisible();
  await expect(heading(page, "Waiting to send")).toHaveCount(0);
  expect((await send(page, "GET", "/transactions?month=2026-12")).transactions).toHaveLength(1);
});

test("someone else signing in on the same device sees none of the last person's", async ({ page, context }) => {
  await account(page, { "First only": 100 });
  await settle(page);
  await context.setOffline(true);
  await addExpense(page, "First only", "5", "From the first");
  await expect(heading(page, "Waiting to send")).toBeVisible();
  await context.clearCookies();
  await context.setOffline(false);
  await expect(page).toHaveURL(/\/login$/);
  await account(page, { "Second only": 200 }); // Signs this browser in as a new person.
  await settle(page);
  await expect(heading(page, "₹200 left")).toBeVisible();
  await expect(heading(page, "Waiting to send")).toHaveCount(0);
  await context.setOffline(true);
  await page.reload();
  await expect(heading(page, "₹200 left")).toBeVisible();
  await expect(page.getByText("First only")).toHaveCount(0);
});

test("with shared budgets, each expense goes to the one it was typed in", async ({ page, context }) => {
  await account(page);
  const { id } = await send(page, "POST", "/budgets", { name: "Home", currency: "INR", copyLimitsFrom: "2026-12" });
  await settle(page);
  await page.getByLabel("Budget on screen").selectOption("Home");
  await expect(page.locator(".add").getByRole("radio", { name: "Groceries" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await addExpense(page, "Groceries", "70", "For home");
  await expect(heading(page, "₹12,930 left")).toBeVisible();
  await page.getByLabel("Budget on screen").selectOption("Personal");
  await expect(heading(page, "₹13,000 left")).toBeVisible();
  await context.setOffline(false);
  await expect.poll(async () => (await send(page, "GET", `/transactions?month=2026-12&budget=${id}`)).transactions.length).toBe(1);
  expect((await send(page, "GET", "/transactions?month=2026-12")).transactions).toHaveLength(0);
});
