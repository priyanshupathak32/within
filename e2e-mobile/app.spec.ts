import { request, type Browser, type Page } from "@playwright/test";
import { account, backdate, expect, NOW, PW, send, spend, test } from "../e2e/helpers";

const WEB = "http://localhost:3200";
/** A phone sends no Origin header; a browser does, so it is taken off on the way. `online` false cuts the signal. */
async function phone(page: Page) {
  const line = { online: true };
  await page.route(`${WEB}/api/v1/**`, async (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (!line.online) return route.abort();
    const headers = { ...route.request().headers() };
    delete headers.origin;
    try {
      const r = await route.fetch({ headers });
      await route.fulfill({ response: r, headers: { ...r.headers(), ...cors } });
    } catch { /* The page closed first. */ }
  });
  return line;
}
async function signIn(page: Page, email: string, password = PW) {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
/** Makes an account, and lets `send` act as that person from outside the app, with cookies of its own. */
const make = async (page: Page, limits?: Record<string, number>) => {
  const own = await request.newContext({ baseURL: WEB });
  page.request.fetch = own.fetch.bind(own);
  return { ...(await account(page, limits)), own };
};
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).click();
const head = (page: Page, name: string | RegExp) => page.getByRole("heading", { name });
async function add(page: Page, amount: string, category?: string, note = "") {
  await page.getByRole("button", { name: "Add expense or income" }).click();
  await page.getByLabel("Amount").fill(amount);
  if (note) await page.getByLabel("Note (optional)").fill(note);
  if (category) await page.getByRole("radio", { name: category, exact: true }).click();
  await page.getByRole("button", { name: /^Add (expense|income)$/ }).click();
}
async function another(browser: Browser) {
  const page = await (await browser.newContext({ baseURL: "http://localhost:3300", viewport: { width: 390, height: 844 }, timezoneId: "Asia/Kolkata" })).newPage();
  await page.clock.install({ time: new Date(NOW) });
  return page;
}

test("first use: account, limits, an expense, a change, an undo", async ({ page }) => {
  await phone(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(`m${Date.now()}@example.com`);
  await page.getByLabel(/Password/).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 10 characters")).toBeVisible();
  await page.getByLabel(/Password/).fill(PW);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(head(page, "Set your monthly limits")).toBeVisible();
  await page.getByLabel("Groceries").fill("9,000");
  await page.getByLabel("Eating out").fill("4000");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(head(page, "₹13,000 left")).toBeVisible();

  await add(page, "1250,50", undefined, "Swiggy dinner"); // The category fills itself in.
  await expect(head(page, "₹11,749.50 left")).toBeVisible();
  await page.getByRole("button", { name: /Eating out Swiggy dinner/ }).click();
  await page.getByLabel("Amount").fill("1000");
  await page.getByRole("button", { name: /^Date:/ }).click();
  await page.getByRole("button", { name: "3 December 2026", exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(head(page, "₹12,000 left")).toBeVisible();
  await expect(page.getByText("Thu, 3 Dec")).toBeVisible();
  await page.getByRole("button", { name: /Eating out Swiggy dinner/ }).click();
  await page.getByRole("button", { name: "Delete this entry" }).click();
  await page.getByRole("button", { name: "Sure? Delete this entry" }).click();
  await expect(head(page, "₹13,000 left")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(head(page, "₹12,000 left")).toBeVisible();
  await add(page, "50000", "Income", "Salary");
  await expect(page.getByText("₹50,000 came in. You’ve kept ₹49,000 of it.")).toBeVisible();
});

test("no signal: saved on the phone, survives a restart, sent once", async ({ page }) => {
  const line = await phone(page);
  const { email, ids } = await make(page);
  await spend(page, ids.Groceries!, 500, "2026-12-10", "Earlier");
  await signIn(page, email);
  await expect(head(page, "₹12,500 left")).toBeVisible();

  await tab(page, "Plan");
  await expect(page.getByText("₹13,000 a month across 2 categories.")).toBeVisible();
  await tab(page, "Month");
  line.online = false;
  await add(page, "300", "Groceries", "In the lift");
  await add(page, "200", "Eating out", "Underground");
  await expect(head(page, "₹12,000 left")).toBeVisible(); // Counted at once.
  await expect(head(page, "Waiting to send")).toBeVisible();
  await page.reload(); // Closed and opened again, still without signal.
  await expect(page.getByText("You’re offline. This is what was last saved on this phone.")).toBeVisible();
  await expect(head(page, "₹12,000 left")).toBeVisible();
  await expect(page.getByText("In the lift")).toBeVisible();
  await tab(page, "Plan"); // Changes that need the server say so, and lose nothing.
  await page.getByLabel("Name").fill("Pets");
  await page.getByLabel("Monthly limit").fill("10");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByText("You’re offline, or the connection is too slow.")).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Pets");
  await tab(page, "Month");

  line.online = true;
  await page.clock.runFor(31_000);
  await expect(head(page, "Waiting to send")).toHaveCount(0);
  await expect(head(page, "₹12,000 left")).toBeVisible();
  const rows = (await send(page, "GET", "/transactions?month=2026-12")).transactions;
  expect(rows.map((r: any) => r.note).sort()).toEqual(["Earlier", "In the lift", "Underground"]);
});

test("a reply that never arrives does not double an expense", async ({ page }) => {
  await phone(page);
  const { email } = await make(page);
  await signIn(page, email);
  await expect(head(page, "₹13,000 left")).toBeVisible();
  let lost = 0;
  await page.route(`${WEB}/api/v1/transactions`, async (route) => {
    if (route.request().method() !== "POST" || lost++) return route.fallback();
    const headers = { ...route.request().headers() };
    delete headers.origin;
    await route.fetch({ headers });
    await route.abort();
  });
  await add(page, "75", "Groceries", "Once");
  await expect(head(page, "Waiting to send")).toBeVisible();
  await page.clock.runFor(31_000);
  await expect(head(page, "Waiting to send")).toHaveCount(0);
  expect(lost).toBeGreaterThan(1);
  expect((await send(page, "GET", "/transactions?month=2026-12")).transactions).toHaveLength(1);
});

test("an entry the server refuses is kept and explained", async ({ page }) => {
  const line = await phone(page);
  const { email, ids } = await make(page);
  await signIn(page, email);
  await expect(head(page, "₹13,000 left")).toBeVisible();
  line.online = false;
  await add(page, "90", "Groceries", "Orphan");
  await send(page, "DELETE", `/categories/${ids.Groceries}`);
  line.online = true;
  await page.clock.runFor(31_000);
  await expect(page.getByText("Not saved: Choose one of your categories.")).toBeVisible();
  await page.getByRole("button", { name: "Discard ₹90" }).click();
  await expect(head(page, "Waiting to send")).toHaveCount(0);
});

test("the phone and the website agree", async ({ page, browser }) => {
  await phone(page);
  const { email, ids, own } = await make(page, { Groceries: 9000, "Eating out": 4000 });
  for (const [m, g, e] of [["09", 8000, 4600], ["10", 8800, 5200], ["11", 8500.5, 4900], ["12", 3000, 4100]] as const) {
    await spend(page, ids.Groceries!, g, `2026-${m}-10`);
    await spend(page, ids["Eating out"]!, e, `2026-${m}-12`);
  }
  await send(page, "PATCH", `/categories/${ids.Groceries}`, { carry: true, from: "2026-11" });
  const site = await (await browser.newContext({ timezoneId: "Asia/Kolkata", storageState: await own.storageState() })).newPage();
  await site.clock.install({ time: new Date(NOW) });
  await signIn(page, email);
  for (const [where, address] of [["Month", "/app"], ["Review", "/app/review"]] as const) {
    await tab(page, where);
    await site.goto(WEB + address);
    await expect(page.locator("h1, [role=heading]").first()).toHaveText(/left/);
    expect(await page.getByRole("heading").first().innerText()).toBe((await site.locator("h1").innerText()).replace(/\s+/g, " "));
    await expect(page.getByText("₹3,000 of ₹9,499.50, 32%. Includes ₹499.50 carried over")).toBeVisible();
    await expect(site.getByText("₹3,000 of ₹9,499.50, 32%. Includes ₹499.50 carried over")).toBeVisible();
  }
  await expect(page.getByText(/Eating out went over in 3 of the last 3 finished months/)).toBeVisible();
  await page.getByRole("button", { name: "Raise to ₹4,900 from January" }).click();
  await expect(head(page, "Limits worth changing")).toHaveCount(0);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(head(page, "You went ₹400.50 over in November")).toBeVisible();
});

test("plan and net worth", async ({ page }) => {
  await phone(page);
  const { email } = await make(page);
  await signIn(page, email);
  await tab(page, "Plan");
  await page.getByRole("button", { name: "Change Groceries" }).click();
  await page.getByRole("checkbox", { name: "Add what’s left of Groceries to next month" }).click();
  await expect(page.getByText("₹9,000 a month, unused moves to the next")).toBeVisible();
  await page.getByLabel("Monthly limit").first().fill("9500");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("₹9,500 a month, unused moves to the next")).toBeVisible();
  await page.getByRole("radio", { name: "Repeating" }).click();
  await page.getByRole("button", { name: "Add a repeating payment" }).click();
  await page.getByLabel("Amount").fill("649");
  await page.getByLabel("Note (optional)").fill("Netflix");
  await page.getByRole("radio", { name: "Eating out" }).click();
  await page.getByLabel("Number of payments (optional)").fill("12");
  await page.getByRole("button", { name: "Add repeating" }).click();
  await expect(page.getByText("₹649 every month. Next on Fri, 29 Jan, 11 left.")).toBeVisible();
  await page.getByRole("radio", { name: "Goals" }).click();
  await page.getByLabel("Saving for").fill("Goa");
  await page.getByLabel("Target").fill("10000");
  await page.getByRole("button", { name: "By (optional): No date" }).click();
  await page.getByRole("button", { name: "Later month" }).click();
  await page.getByRole("button", { name: "31 January 2027", exact: true }).click();
  await page.getByRole("button", { name: "Add goal" }).click();
  await expect(page.getByText("Put aside ₹5,000 a month to get there by January 2027.")).toBeVisible();
  await page.getByLabel("Amount for Goa").fill("4000");
  await page.getByRole("button", { name: "Add money to Goa" }).click();
  await expect(page.getByText("₹4,000 of ₹10,000")).toBeVisible();
  await tab(page, "Net worth");
  for (const [kind, name, balance] of [["Have", "Bank", "100000"], ["Owe", "Card", "120000"]] as const) {
    await page.getByRole("radio", { name: kind }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Balance", { exact: true }).fill(balance);
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByRole("button", { name: `Update ${name}` })).toBeVisible();
  }
  await expect(head(page, "−₹20,000 net worth")).toBeVisible();
});

test("a shared budget between two phones", async ({ page, browser }) => {
  await phone(page);
  const { email } = await make(page);
  await send(page, "PATCH", "/me", { name: "Asha" });
  await page.addInitScript(() => { (navigator as any).share = async (d: any) => { (window as any).shared = d.text ?? d.message; }; });
  await signIn(page, email);
  await tab(page, "Settings");
  await page.getByLabel("Start a shared budget").fill("Home");
  await page.getByRole("checkbox", { name: "Start with a copy of my personal limits" }).click();
  await page.getByRole("button", { name: "Create shared budget" }).click();
  await expect(page.getByText("Home, shared")).toBeVisible();
  await tab(page, "Settings");
  await page.getByRole("button", { name: "Invite someone" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).shared)).toContain("/join?token=");
  const message = await page.evaluate(() => (window as any).shared);

  const other = await another(browser);
  await phone(other);
  const ravi = await make(other, { Mine: 10 });
  await send(other, "PATCH", "/me", { name: "Ravi" });
  await signIn(other, ravi.email);
  await tab(other, "Settings");
  await other.getByLabel(/Paste its link/).fill(message);
  await other.getByRole("button", { name: "Join with this link" }).click();
  await expect(head(other, "₹13,000 left")).toBeVisible();
  await add(other, "1000", "Groceries", "Rice");
  await expect(other.getByText(/paid by you/)).toBeVisible();

  await backdate((await send(page, "GET", "/budgets")).budgets.at(-1).id);
  await tab(page, "Review");
  await expect(page.getByText("Asha owes Ravi ₹500")).toBeVisible();
  await page.getByRole("button", { name: /Mark as paid/ }).click();
  await expect(page.getByText("All settled for this month.")).toBeVisible();

  await tab(page, "Settings");
  await page.getByRole("button", { name: "Remove Ravi" }).click();
  await page.getByRole("button", { name: "Sure? Remove Ravi" }).click();
  await expect(page.getByRole("button", { name: "Remove Ravi" })).toHaveCount(0);
  await add(other, "5", "Groceries", "Too late");
  await expect(head(other, "₹10 left")).toBeVisible(); // Back in his own budget, and told what was not saved.
  await expect(head(other, "Not saved")).toBeVisible();
  await other.getByRole("button", { name: "Discard ₹5" }).click();
  await expect(head(other, "Not saved")).toHaveCount(0);
});

test("signed out elsewhere, signing back in, deleting the account", async ({ page }) => {
  const line = await phone(page);
  const { email } = await make(page);
  await signIn(page, email);
  await expect(head(page, "₹13,000 left")).toBeVisible();
  line.online = false;
  await add(page, "40", "Groceries", "Kept");
  await expect(head(page, "Waiting to send")).toBeVisible();
  await send(page, "PATCH", "/me", { currentPassword: PW, password: "a brand new one" }); // Ends this phone's session.
  line.online = true;
  await page.clock.runFor(31_000);
  await expect(head(page, "Sign in")).toBeVisible();
  await signIn(page, email, "a brand new one");
  await expect(head(page, "₹12,960 left")).toBeVisible();
  await expect.poll(async () => (await send(page, "GET", "/transactions?month=2026-12")).transactions.length).toBe(1);
  await tab(page, "Settings");
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByText("Your current password is not right.")).toBeVisible();
  await page.getByLabel("Password").fill("a brand new one");
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(head(page, "Sign in")).toBeVisible();
  await page.reload();
  await expect(head(page, "Sign in")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test("nothing spills sideways on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await phone(page);
  const long = "Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww";
  const { email, ids } = await make(page, { [long]: 99_999_999_999 });
  await spend(page, ids[long]!, 123_456_789_012.34, "2026-12-01", "x".repeat(200));
  await signIn(page, email);
  for (const name of ["Month", "Review", "Plan", "Net worth", "Settings"]) {
    await tab(page, name);
    await page.waitForLoadState("networkidle");
    const wide = await page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > 321 && !e.closest("svg") && ![...document.querySelectorAll("div")].some((d) => d.scrollWidth > d.clientWidth + 1 && getComputedStyle(d).overflowX === "auto" && d.contains(e))).map((e) => e.textContent?.slice(0, 40)));
    expect.soft(wide.slice(0, 3), name).toEqual([]);
  }
});
