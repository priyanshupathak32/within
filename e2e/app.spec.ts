import { readFileSync } from "node:fs";
import { account, addExpense, expect, heading, mailLink, PW, send, spend, test } from "./helpers";

test("a new user signs up, sets limits and logs a first expense", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill("first@example.com");
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/signup/);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(heading(page, "Set your monthly limits")).toBeVisible();
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("Enter a limit for at least one category.")).toBeVisible();
  await page.getByLabel("Limit for Groceries").fill("9,000");
  await page.getByLabel("Limit for Rent").fill("abc");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("Check the limit for Rent.")).toBeVisible();
  await page.getByLabel("Limit for Rent").fill("12000");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(heading(page, "₹21,000 left")).toBeVisible();

  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByText("Choose a category.")).toBeVisible();
  await addExpense(page, "Groceries", "0");
  await expect(page.getByText("Enter an amount above zero")).toBeVisible();
  await addExpense(page, "Groceries", "2450,50", "Weekly shop");
  await expect(page.getByText("Added ₹2,450.50. Groceries has ₹6,549.50 left.")).toBeVisible();
  await expect(heading(page, "₹18,549.50 left")).toBeVisible();

  await page.goto(await mailLink("first@example.com", "/verify"));
  await page.getByRole("button", { name: "Confirm email" }).click();
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(heading(page, "₹18,549.50 left")).toBeVisible();
  await expect(page.getByText("so you can recover your account")).toHaveCount(0);
});

test("editing, moving, deleting and undoing", async ({ page }) => {
  const { ids } = await account(page);
  await spend(page, ids.Groceries!, 500, "2026-12-10", "Vegetables");
  await page.goto("/app");
  await page.getByRole("button", { name: /Edit Groceries/ }).click();
  const box = page.getByRole("dialog");
  await box.getByRole("radio", { name: "Eating out" }).check();
  await box.getByLabel("Amount").fill("4500");
  await box.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".meters li", { hasText: "Eating out" })).toContainText("₹500 over");
  await page.getByRole("button", { name: /Edit Eating out/ }).click();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: /Edit Eating out/ }).click();
  await box.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Nothing logged this month yet.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /Edit Eating out Vegetables\s*₹4,500/ })).toBeVisible();
});

test("search, category filter and long lists", async ({ page }) => {
  const { ids } = await account(page);
  for (let i = 0; i < 55; i++) await spend(page, ids.Groceries!, i + 1, `2026-12-${String((i % 28) + 1).padStart(2, "0")}`, `item ${i}`);
  await spend(page, ids["Eating out"]!, 80, "2026-12-03", "Chai & samosa");
  await page.goto("/app");
  await expect(page.locator(".tx li")).toHaveCount(50);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(page.locator(".tx li")).toHaveCount(56);
  await page.getByLabel("Search notes").fill("CHAI");
  await expect(page.locator(".tx li")).toHaveCount(1);
  await page.getByLabel("Search notes").fill("nothing like this");
  await expect(page.getByText("Nothing matches.")).toBeVisible();
  await page.getByLabel("Search notes").fill("");
  await page.locator(".meters").getByRole("button", { name: "Eating out" }).click();
  await expect(page.locator(".tx li")).toHaveCount(1);
});

test("the month-end review and its suggestion", async ({ page }) => {
  const { ids } = await account(page);
  for (const [m, g, e] of [["09", 8000, 4600], ["10", 8800, 5200], ["11", 8500, 4900]] as const) {
    await spend(page, ids.Groceries!, g, `2026-${m}-10`);
    await spend(page, ids["Eating out"]!, e, `2026-${m}-12`);
  }
  await page.goto("/app/review?month=2026-11");
  await expect(heading(page, "You went ₹400 over in November")).toBeVisible();
  await expect(page.getByText("1 of 2 categories stayed within their limit. Eating out went furthest over, by ₹900.")).toBeVisible();
  await page.getByRole("link", { name: "Next month" }).click();
  await expect(heading(page, "Nothing logged in December")).toBeVisible();
  await page.getByRole("button", { name: "Raise to ₹4,900 from January" }).click();
  await expect(heading(page, "Limits worth changing")).toHaveCount(0);

  await page.getByRole("link", { name: "Plan" }).click();
  await expect(page.getByText("Changes to ₹4,900 in January 2027.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel the change to Eating out" }).click();
  await expect(page.getByText(/Changes to/)).toHaveCount(0);
});

test("a month that has not happened is never called finished", async ({ page }) => {
  const { ids } = await account(page);
  await spend(page, ids.Groceries!, 1000, "2027-02-01", "Paid ahead");
  await page.goto("/app/review?month=2027-02");
  await expect(heading(page, "You have ₹12,000 left in February")).toBeVisible();
});

test("limits: rename, change, archive, restore, name clashes", async ({ page }) => {
  const { ids } = await account(page);
  await spend(page, ids.Groceries!, 100, "2026-11-05");
  await page.goto("/app/limits");
  await page.getByLabel("Name of Groceries").fill("Food");
  await page.getByLabel("Monthly limit for Groceries").fill("9500");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByLabel("Name of Food")).toBeVisible();
  await expect(page.getByText("₹13,500 a month across 2 categories.")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("food");
  await page.getByLabel("Monthly limit", { exact: true }).fill("10");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("You already have a category called food.")).toBeVisible();
  await page.getByRole("button", { name: "Remove Food" }).click();
  await page.getByRole("button", { name: "Restore Food" }).click();
  await expect(page.getByLabel("Name of Food")).toBeVisible();
  await page.goto("/app/review?month=2026-11");
  await expect(page.getByText("₹100 of ₹9,000, 1%")).toBeVisible(); // November keeps its own limit.
});

test("settings: currency, export, password, delete account", async ({ page, browser }) => {
  const { ids, email } = await account(page);
  await spend(page, ids.Groceries!, 99.5, "2026-12-01", "tea");
  await page.goto("/app/settings");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download transactions" }).click()]);
  expect(readFileSync(await file.path(), "utf8")).toContain('2026-12-01,"Groceries",99.50,INR,"tea"');
  await page.getByLabel("Currency").selectOption("EUR");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.getByRole("link", { name: "Month", exact: true }).click();
  await expect(heading(page, "€12,900.50 left")).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await other.goto("/login");
  await other.getByLabel("Email").fill(email);
  await other.getByLabel("Password").fill(PW);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other).toHaveURL(/\/app$/);

  await page.getByRole("link", { name: "Settings" }).click();
  const form = page.locator("form", { hasText: "Change password" });
  await form.getByLabel("Current password").fill("wrong one");
  await form.getByLabel(/New password/).fill("a brand new one");
  await form.getByRole("button").click();
  await expect(page.getByText("Your current password is not right.")).toBeVisible();
  await form.getByLabel("Current password").fill(PW);
  await form.getByRole("button").click();
  await expect(page.getByText("Password changed.")).toBeVisible();

  // The other device was signed out and is sent to sign in on its next action.
  await other.getByRole("link", { name: "Plan" }).click();
  await expect(other).toHaveURL(/\/login$/);

  await page.getByRole("button", { name: "Delete account" }).click();
  const leave = page.locator("form", { hasText: "erases your account" });
  await leave.getByLabel("Password").fill("a brand new one");
  await leave.getByRole("button", { name: "Delete everything" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);
});

test("forgotten password", async ({ page }) => {
  const { email } = await account(page);
  await send(page, "POST", "/auth/logout");
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("not my password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That email and password do not match.")).toBeVisible();
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(heading(page, "Reset your password")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  const link = await mailLink(email, "/reset");
  await page.goto(link);
  await page.getByLabel(/Password/).fill("a brand new one");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Your password is changed")).toBeVisible();
  await page.goto(link);
  await page.getByLabel(/Password/).fill("a third password");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("This link has expired or was already used.")).toBeVisible();
});

test("a lost reply and a retry record one expense", async ({ page }) => {
  await account(page);
  await page.goto("/app");
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (url, init) => {
      const reply = await real(url, init); // It reaches the server, but the answer never comes back.
      if (init?.method !== "POST" || !String(url).endsWith("/transactions")) return reply;
      window.fetch = real;
      throw new TypeError("connection lost");
    };
  });
  await addExpense(page, "Groceries", "300", "Once");
  await expect(page.getByText("It’s kept on this device until you’re back online.")).toBeVisible();
  await page.clock.runFor(21_000); // It tries again by itself.
  await expect(heading(page, "Waiting to send")).toHaveCount(0);
  await expect(page.locator(".tx li")).toHaveCount(1);
  expect((await send(page, "GET", "/transactions?month=2026-12")).transactions).toHaveLength(1);
});

test("a double click records one expense", async ({ page }) => {
  await account(page);
  await page.goto("/app");
  await page.locator(".add").getByRole("radio", { name: "Groceries" }).check();
  await page.locator(".add").getByLabel("Amount").fill("75");
  await page.getByRole("button", { name: "Add expense" }).dblclick();
  await expect(page.locator(".tx li")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".tx li")).toHaveCount(1);
});

test("midnight on New Year's Eve, with the page left open", async ({ page }) => {
  await account(page);
  await page.clock.setFixedTime(new Date("2026-12-31T23:59:50+05:30"));
  await page.goto("/app");
  await expect(page.getByText("on the last day")).toBeVisible();
  await page.clock.setFixedTime(new Date("2027-01-01T00:00:20+05:30"));
  await page.clock.runFor(31_000);
  await expect(page.getByText("January 2027")).toBeVisible();
  await addExpense(page, "Groceries", "10");
  await expect(heading(page, "Fri, Jan 1")).toBeVisible();
});

test("two people never see each other's data", async ({ page, browser }) => {
  const { ids } = await account(page);
  await spend(page, ids.Groceries!, 100, "2026-12-01", "private note");
  const other = await (await browser.newContext()).newPage();
  await account(other, { Travel: 100 });
  await other.goto("/app");
  await expect(other.locator(".meters li")).toHaveCount(1);
  await expect(other.getByText("private note")).toHaveCount(0);
});
