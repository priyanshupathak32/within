import AxeBuilder from "@axe-core/playwright";
import type { Browser, Page } from "@playwright/test";
import { account, addExpense, backdate, expect, heading, mailLink, NOW, PW, send, test } from "./helpers";

async function another(browser: Browser) {
  const page = await (await browser.newContext({ timezoneId: "Asia/Kolkata" })).newPage();
  await page.clock.install({ time: new Date(NOW) });
  return page;
}
const pick = (page: Page) => page.getByLabel("Budget on screen");
const named = (page: Page, name: string) => send(page, "PATCH", "/me", { name });

/** A shared budget called Home with one limit, and someone else in it. */
async function household(page: Page, browser: Browser) {
  await account(page, { Private: 100 });
  await named(page, "Asha");
  const { id } = await send(page, "POST", "/budgets", { name: "Home", currency: "INR" });
  const cat = (await send(page, "POST", `/categories?budget=${id}`, { name: "Food", limit: 1000000, from: "2026-12" })).id;
  const { link } = await send(page, "POST", `/budgets/${id}/invites`, {});
  const other = await another(browser);
  await account(other, { "Ravi only": 100 });
  await named(other, "Ravi");
  await send(other, "POST", "/invites", { token: link.split("token=")[1], accept: true });
  await backdate(id); // These tests live in December 2026, whenever they are run.
  return { id, cat, other };
}

test("from starting a budget to someone new joining it", async ({ page, browser }) => {
  await account(page, { Groceries: 9000 });
  await named(page, "Asha");
  await page.goto("/app/settings");
  await expect(pick(page)).toHaveCount(0); // Nothing extra on screen until there is a choice.
  await page.getByRole("link", { name: "Manage shared budgets" }).click();
  await page.getByRole("button", { name: "Create shared budget" }).click();
  await expect(page.getByText("Give the budget a name.")).toBeVisible();
  await page.getByLabel("Name").fill("Home");
  await page.getByLabel("Start with a copy of my personal limits").check();
  await page.getByRole("button", { name: "Create shared budget" }).click();
  await expect(pick(page)).toHaveValue(/.{36}/);
  await expect(page.getByText("Open now")).toBeVisible();
  await page.getByRole("button", { name: "Copy an invitation link" }).click();
  const link = await page.getByLabel("Invitation link", { exact: true }).inputValue();

  const ravi = await another(browser);
  await ravi.goto(link);
  await ravi.getByRole("link", { name: "Create an account" }).click();
  await ravi.getByRole("link", { name: "Sign in" }).click();
  await ravi.getByRole("link", { name: "Create an account" }).click(); // The invitation survives going back and forth.
  await expect(heading(ravi, "Create your account")).toBeVisible();
  await ravi.getByLabel("Name (optional)").fill("Ravi");
  await ravi.getByLabel("Email").fill(`ravi-${Date.now()}@example.com`);
  await ravi.getByLabel(/Password/).fill(PW);
  await ravi.getByRole("button", { name: "Create account" }).click();
  await expect(heading(ravi, "Join Home")).toBeVisible();
  await expect(ravi.getByText("Asha invited you")).toBeVisible();
  await ravi.getByRole("button", { name: "Join this budget" }).click();
  await expect(heading(ravi, "₹9,000 left")).toBeVisible();
  await addExpense(ravi, "Groceries", "1200", "Rice");
  await expect(ravi.locator(".tx li")).toContainText("paid by you");

  await page.getByRole("link", { name: "Month", exact: true }).click();
  await expect(heading(page, "₹7,800 left")).toBeVisible();
  await expect(page.locator(".tx li")).toContainText("paid by Ravi");
  await pick(page).selectOption("Personal");
  await expect(heading(page, "₹9,000 left")).toBeVisible();
  await page.reload();
  await expect(heading(page, "₹9,000 left")).toBeVisible();

  await ravi.goto(link);
  await expect(heading(ravi, "This invitation doesn’t work")).toBeVisible();
});

test("who paid, on whose behalf, and evening it out", async ({ page, browser }) => {
  const { id, cat, other } = await household(page, browser);
  await page.goto("/app");
  await pick(page).selectOption("Home");
  await expect(heading(page, "₹10,000 left")).toBeVisible();
  await page.locator(".add").getByLabel("Paid by").selectOption("Ravi");
  await addExpense(page, "Food", "1000", "Dinner");
  await expect(page.locator(".tx li")).toContainText("paid by Ravi");
  await send(page, "POST", `/transactions?budget=${id}`, { categoryId: cat, amount: 300000, spentOn: "2026-12-05", note: "Shop" });
  await page.getByRole("link", { name: "Review" }).click();
  await expect(page.getByText("Ravi owes Asha ₹1,000")).toBeVisible();

  // Moving a payment to someone else in the edit window.
  await page.getByRole("link", { name: "Month", exact: true }).click();
  await page.getByRole("button", { name: /Edit Food Dinner/ }).click();
  await page.getByRole("dialog").getByLabel("Paid by").selectOption("Me");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("link", { name: "Review" }).click();
  await expect(page.getByText("Ravi owes Asha ₹2,000")).toBeVisible();

  // Personal pages carry none of this.
  await pick(page).selectOption("Personal");
  await expect(heading(page, "Who paid")).toHaveCount(0);
  await other.goto("/app/review");
  await expect(other.getByText("Dinner")).toHaveCount(0);
});

test("being removed while the budget is open", async ({ page, browser }) => {
  const { cat, id, other } = await household(page, browser);
  await send(other, "POST", `/transactions?budget=${id}`, { categoryId: cat, amount: 5000, spentOn: "2026-12-05", note: "Milk" });
  await other.goto("/app");
  await pick(other).selectOption("Home");
  await expect(heading(other, "₹9,950 left")).toBeVisible();

  await page.goto("/app/sharing");
  await page.getByRole("button", { name: "Remove Ravi" }).click();
  await page.getByRole("button", { name: "Sure? Remove Ravi" }).click();
  await expect(page.getByRole("button", { name: "Remove Ravi" })).toHaveCount(0);

  await other.getByRole("link", { name: "Review" }).click(); // Their next click lands them safely in their own budget.
  await expect(heading(other, "₹100 left")).toBeVisible();
  await expect(pick(other)).toHaveCount(0);

  await page.getByRole("button", { name: "Open Home" }).click();
  await page.getByRole("link", { name: "Month", exact: true }).click();
  await expect(page.locator(".tx li")).toContainText("paid by Ravi");
  await page.getByRole("button", { name: /Edit Food Milk/ }).click();
  await page.getByRole("dialog").getByLabel("Amount").fill("60"); // Editing an entry of someone who left still works.
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".tx li")).toContainText("₹60");
});

test("leaving, deleting, and inviting by email", async ({ page, browser }) => {
  const { other } = await household(page, browser);
  await other.goto("/app/sharing");
  await other.getByRole("button", { name: "Open Home" }).click();
  await other.getByRole("button", { name: "Leave this budget: Home" }).click();
  await other.getByRole("button", { name: "Sure? Leave this budget: Home" }).click();
  await expect(pick(other)).toHaveCount(0);

  await page.goto("/app/sharing");
  await page.getByLabel("Invite by email").fill("friend@example.com");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Confirm your own email before sending invitations.")).toBeVisible();
  const me = (await send(page, "GET", "/me")).user.email;
  await send(page, "POST", "/auth/verify", { token: (await mailLink(me, "/verify")).split("token=")[1] });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Invitation sent to friend@example.com.")).toBeVisible();
  expect(await mailLink("friend@example.com", "/join")).toContain("token=");
  await page.getByRole("button", { name: "Cancel invitation friend@example.com" }).click();
  await expect(page.getByText("Not used yet.")).toHaveCount(0);

  await page.getByRole("button", { name: "Delete for everyone: Home" }).click();
  await page.getByRole("button", { name: "Sure? Delete for everyone: Home" }).click();
  await expect(heading(page, "Start one")).toBeVisible();
});

test("sign-in only ever returns to an invitation on this site", async ({ page }) => {
  await account(page);
  for (const next of ["https://evil.example", "//evil.example", "/join?token=x", "/join?token=" + "a".repeat(30) + "&u=//evil.example"]) {
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await expect(page).toHaveURL(/localhost:3200\/app$/);
  }
});

test("shared screens are accessible and fit a phone", async ({ page, browser }) => {
  const { id, cat, other } = await household(page, browser);
  await named(other, "W".repeat(80));
  await send(page, "PATCH", `/budgets/${id}`, { name: "W".repeat(40) });
  await send(page, "POST", `/budgets/${id}/invites`, {});
  await send(other, "POST", `/transactions?budget=${id}`, { categoryId: cat, amount: 9_876_543_210_12, spentOn: "2026-12-05", note: "x" });
  await page.goto("/app");
  await pick(page).selectOption({ index: 1 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const path of ["/app", "/app/review", "/app/sharing", "/app/settings", "/join?token=" + "a".repeat(30)]) {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
      expect.soft((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target)}`)).toEqual([]);
    }
  }
});

test("settling up, a clash, undoing, and earlier months", async ({ page, browser }) => {
  const { id, cat, other } = await household(page, browser);
  const q = `?budget=${id}`;
  await send(page, "POST", `/transactions${q}`, { categoryId: cat, amount: 300000, spentOn: "2026-12-05", note: "Shop" });
  await send(other, "POST", `/transactions${q}`, { categoryId: cat, amount: 80000, spentOn: "2026-11-05", note: "Gas" });
  for (const p of [page, other]) {
    await p.goto("/app");
    await pick(p).selectOption("Home");
    await p.getByRole("link", { name: "Review" }).click();
    await expect(p.getByText("Ravi owes Asha ₹1,500")).toBeVisible();
  }
  await page.getByRole("button", { name: "Mark as paid: Ravi to Asha, ₹1,500" }).click();
  await expect(page.getByText("Ravi paid Asha ₹1,500 back")).toBeVisible();
  await expect(page.getByText("All settled for this month.")).toBeVisible();

  await other.getByRole("button", { name: /Mark as paid/ }).click(); // His screen is out of date.
  await expect(other.getByText("Someone just updated this. Here is where it stands now.")).toBeVisible();
  await expect(other.getByText("Ravi paid Asha ₹1,500 back")).toHaveCount(1);
  await expect(other.getByRole("button", { name: /Mark as paid/ })).toHaveCount(0);

  await page.getByRole("button", { name: /^Undo: Ravi to Asha/ }).click();
  await expect(page.getByText("Ravi owes Asha ₹1,500")).toBeVisible();

  await expect(page.getByText("Not settled yet:")).toBeVisible();
  await page.getByRole("link", { name: "November 2026" }).click();
  await expect(page.getByText("Asha owes Ravi ₹400")).toBeVisible();
  await page.getByRole("button", { name: /Mark as paid/ }).click();
  await expect(page.getByText("All settled for this month.")).toBeVisible();
  await page.getByRole("link", { name: "Next month" }).click();
  await expect(page.getByText("Ravi owes Asha ₹1,500")).toBeVisible();
  await expect(page.getByText("Not settled yet:")).toHaveCount(0);
});
