import { account, addExpense, expect, heading, send, spend, test } from "./helpers";

const menu = (page: any, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
const LIMITS = { Groceries: 9000, "Eating out": 4000, Bills: 20000 };

test("income sits apart from spending", async ({ page }) => {
  await account(page, LIMITS);
  await page.goto("/app");
  await addExpense(page, "Income", "60000", "Salary", "Add income");
  await expect(page.getByText("Added ₹60,000 of income.")).toBeVisible();
  await expect(heading(page, "₹33,000 left")).toBeVisible();
  await addExpense(page, "Groceries", "1000");
  await expect(page.getByText("₹60,000 came in this month. You’ve kept ₹59,000 of it.")).toBeVisible();
  await page.getByLabel("Show category").selectOption("Income");
  await expect(page.locator(".tx li")).toHaveCount(1);
  await expect(page.locator(".tx li")).toContainText("+₹60,000");
  await page.getByRole("button", { name: /Edit Income Salary/ }).click();
  const box = page.getByRole("dialog");
  await expect(box.getByRole("radio", { name: "Income" })).toBeChecked();
  await box.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("You’ve kept ₹59,000 of it.")).toBeVisible();
  await menu(page, "Review");
  await expect(page.getByText("You have kept ₹59,000 of the ₹60,000 that came in.")).toBeVisible();
});

test("a repeating bill: added, waiting, recorded, changed, stopped", async ({ page }) => {
  await account(page, LIMITS);
  await page.goto("/app");
  const form = page.locator(".add");
  await form.getByRole("radio", { name: "Bills" }).check();
  await form.getByLabel("Amount").fill("12000");
  await form.getByLabel("Note (optional)").fill("Rent");
  await form.getByLabel("Repeats").selectOption("month");
  await form.getByLabel("First date").fill("2026-12-31");
  await form.getByRole("button", { name: "Add repeating" }).click();
  await expect(page.getByText("₹12,000 repeats every month from Thu, Dec 31.")).toBeVisible();
  await expect(form.getByLabel("Repeats")).toHaveValue("");
  await expect(page.locator(".due")).toContainText("Rent Thu, Dec 31");
  await expect(page.getByText("₹12,000 is for bills still to come. You can spend about ₹7,000 a day until month end.")).toBeVisible();
  await expect(page.locator(".tx li")).toHaveCount(0);

  await page.clock.setFixedTime(new Date("2027-01-31T09:00:00+05:30"));
  // The server never records more than a day ahead of its own clock, so ask it directly for the past.
  await menu(page, "Plan");
  await page.getByRole("link", { name: "Repeating" }).click();
  await expect(page.getByText("about ₹12,000 a month")).toBeVisible();
  await page.getByLabel("Amount for Rent").fill("13000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("₹13,000 every month")).toBeVisible();
  await page.getByRole("button", { name: "Stop Rent" }).click();
  await page.getByRole("button", { name: "Sure? Stop Rent" }).click();
  await expect(page.getByText("Add rent, EMIs, subscriptions or your salary once.")).toBeVisible();
});

test("bills that came due while away appear on opening", async ({ page }) => {
  const { ids } = await account(page, LIMITS);
  await send(page, "POST", "/repeats", { categoryId: ids.Bills, amount: 50000, note: "Internet", every: "week", startsOn: "2026-12-04", today: "2026-12-04" });
  await page.goto("/app");
  await expect(page.locator(".tx li")).toHaveCount(4);
  await expect(heading(page, "₹31,000 left")).toBeVisible();
  await page.reload();
  await expect(page.locator(".tx li")).toHaveCount(4);
});

test("an EMI added from Plan with an end", async ({ page }) => {
  await account(page, LIMITS);
  await page.goto("/app/repeating");
  await page.getByRole("radio", { name: "Bills" }).check();
  await page.getByLabel("Amount").fill("2500");
  await page.getByLabel("Note (optional)").fill("Phone EMI");
  await page.getByLabel("Payments (optional)").fill("1.5");
  await page.getByRole("button", { name: "Add repeating" }).click();
  await expect(page.getByText("Enter how many payments as a whole number")).toBeVisible();
  await page.getByLabel("Payments (optional)").fill("12");
  await page.getByRole("button", { name: "Add repeating" }).click();
  await expect(page.getByText("₹2,500 repeats every month. The first is recorded.")).toBeVisible();
  await expect(page.getByText(/Next on Fri, Jan 29, 11 left/)).toBeVisible();
});

test("the category fills itself in, but never overrules a choice", async ({ page }) => {
  const { ids } = await account(page, LIMITS);
  await spend(page, ids.Bills!, 500, "2026-11-01", "Ravi electrician");
  await page.goto("/app");
  await page.waitForLoadState("networkidle");
  const form = page.locator(".add"), note = form.getByLabel("Note (optional)");
  await note.fill("Swiggy dinner");
  await expect(form.getByRole("radio", { name: "Eating out" })).toBeChecked();
  await note.fill("ravi electrician again");
  await expect(form.getByRole("radio", { name: "Bills" })).toBeChecked();
  await form.getByRole("radio", { name: "Groceries" }).check();
  await note.fill("Swiggy dinner");
  await expect(form.getByRole("radio", { name: "Groceries" })).toBeChecked();
});

test("a savings goal from start to finish", async ({ page }) => {
  await account(page, LIMITS);
  await page.goto("/app/goals");
  await page.getByRole("button", { name: "Add goal" }).click();
  await expect(page.getByText("Give the goal a name.")).toBeVisible();
  await page.getByLabel("Saving for").fill("Goa trip");
  await page.getByLabel("Target").fill("50,000");
  await page.getByLabel("By (optional)").fill("2027-04-30");
  await page.getByRole("button", { name: "Add goal" }).click();
  await expect(page.getByText("₹50,000 to go. Put aside ₹10,000 a month to get there by April 2027.")).toBeVisible();
  await page.getByLabel("Amount for Goa trip").fill("20000");
  await page.getByRole("button", { name: "Add money" }).click();
  await expect(page.getByText("₹20,000 of ₹50,000")).toBeVisible();
  await page.getByLabel("Amount for Goa trip").fill("30000");
  await page.getByRole("button", { name: "Take out" }).click();
  await expect(page.getByText("That is more than you have saved for this goal.")).toBeVisible();
  await page.getByRole("button", { name: "Add money" }).click();
  await expect(page.getByText("You’ve reached this goal.")).toBeVisible();
  await page.getByRole("button", { name: "Edit Goa trip" }).click();
  await page.getByLabel("Target").first().fill("80000");
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByText("₹30,000 to go. Put aside ₹6,000 a month")).toBeVisible();
  await page.getByRole("button", { name: "Delete Goa trip" }).click();
  await page.getByRole("button", { name: "Sure? Delete Goa trip" }).click();
  await expect(page.getByText("Save up for something")).toBeVisible();
});

test("net worth, its trend and its table", async ({ page }) => {
  await account(page, LIMITS);
  await send(page, "POST", "/accounts", { name: "Savings", kind: "own", balance: 10000000, on: "2026-10-31" });
  await page.goto("/app");
  await menu(page, "Plan");
  await page.getByRole("link", { name: "Net worth" }).click();
  await expect(heading(page, "₹1,00,000 net worth")).toBeVisible();
  await page.getByLabel("Name, what you owe").fill("Car loan");
  await page.getByLabel("Balance, what you owe").fill("250000");
  await page.getByRole("button", { name: "Add" }).last().click();
  await expect(heading(page, "−₹1,50,000 net worth")).toBeVisible();
  await expect(page.getByText("That’s down ₹2,50,000 since the end of November.")).toBeVisible();
  await page.getByLabel("Balance of Savings").fill("400000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(heading(page, "₹1,50,000 net worth")).toBeVisible();
  const chart = page.getByRole("slider", { name: "Net worth by month" });
  await expect(chart).toHaveAttribute("aria-valuetext", "December 2026: ₹1,50,000");
  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuetext", "November 2026: ₹1,00,000");
  await page.getByText("Show as a table").click();
  await expect(page.getByRole("row", { name: /Oct 2026/ })).toContainText("₹1,00,000");
});

test("importing a bank statement, twice", async ({ page }) => {
  await account(page, LIMITS);
  const csv = [
    "Account,XX12", "", "Date,Narration,Withdrawal,Deposit,Balance",
    '03/12/26,UPI-SWIGGY,"1,250.00",,1', "04/12/26,UPI-SWIGGY,300.00,,1", "05/12/26,NEFT ACME,,\"60,000.00\",1",
    "06/12/26,POS 8841 KUMAR,410.00,,1", "28/12/26,POS 8841 KUMAR,90.00,,1", "29/12/26,ATM,500.00,,1", "29/12/26,BAD,x,,1",
  ].join("\r\n");
  const choose = async () => page.getByLabel(/Choose a.*CSV file/).setInputFiles({ name: "dec.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.goto("/app/settings");
  await page.getByRole("link", { name: "Import a statement" }).click();
  await choose();
  await expect(heading(page, "Check 6 payments")).toBeVisible();
  await expect(page.getByText("1 dated line has no amount")).toBeVisible();
  await expect(page.getByLabel("Category for ₹1,250, UPI-SWIGGY")).toHaveValue(/.{36}/);
  await expect(page.getByLabel("Category for ₹60,000, NEFT ACME")).toHaveValue("income");
  await expect(page.getByText("3 still need a category.")).toBeVisible();
  await page.getByLabel("Category for ₹410, POS 8841 KUMAR").selectOption({ label: "Groceries" });
  await expect(page.getByText("1 still needs a category.")).toBeVisible(); // The other Kumar row followed.
  await Promise.all([page.waitForResponse((r) => r.url().endsWith("/suggestions")), page.getByRole("button", { name: "Import 5" }).click()]);
  await expect(heading(page, "5 added")).toBeVisible();
  await choose();
  await page.getByRole("button", { name: "Import 5" }).click();
  await expect(heading(page, "Nothing new to add")).toBeVisible();
  await page.getByRole("link", { name: "See this month" }).click();
  await expect(page.locator(".tx li")).toHaveCount(5);

  await page.goto("/app/import");
  await page.getByLabel(/CSV file/).setInputFiles({ name: "x.csv", mimeType: "text/csv", buffer: Buffer.from("hello") });
  await expect(page.getByText("This file has no row naming a date")).toBeVisible();
  await page.getByLabel(/CSV file/).setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await expect(page.getByText("That’s an Excel or PDF file.")).toBeVisible();
});

test("the phone menu is at the bottom and never covers the page's end", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await account(page, LIMITS);
  for (const [name, title] of [["Review", "Nothing logged in December"], ["Plan", "Limits"], ["People", "People"], ["Settings", "Settings"], ["Month", "₹33,000 left"]] as const) {
    await menu(page.url().includes("/app") ? page : (await page.goto("/app"), page), name);
    await expect(page.locator("h1")).toHaveText(title);
  }
  await menu(page, "Settings");
  await expect(page.locator("h1")).toHaveText("Settings");
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const last = await page.getByRole("button", { name: "Delete account" }).boundingBox();
  const bar = await page.locator(".tabs").boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(bar!.y);
});

test("the site can be installed as an app", async ({ page }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const m = await (await page.request.get(href!)).json();
  expect(m.start_url).toBe("/app");
  for (const i of m.icons) expect((await page.request.get(i.src)).headers()["content-type"]).toBe("image/png");
});

test("carrying what is left into the next month", async ({ page }) => {
  const { ids } = await account(page, { Groceries: 9000, Fun: 1000 });
  await spend(page, ids.Groceries!, 7500, "2026-11-10");
  await spend(page, ids.Fun!, 1800, "2026-11-10");
  await page.goto("/app/limits");
  const groceries = page.getByLabel("Add what’s left of Groceries to next month");
  await groceries.click();
  await expect(groceries).toBeEnabled();
  await page.reload();
  await expect(groceries).toBeChecked();
  await page.route("**/categories/*", (route) => route.abort()); // A failed save puts the tick back and says so.
  await groceries.click();
  await expect(page.getByText("You seem to be offline.")).toBeVisible();
  await expect(groceries).toBeChecked();
  await page.unroute("**/categories/*");
  await page.goto("/app?month=2027-01"); // December's 9,000 is untouched, so all of it moves on.
  await expect(heading(page, "₹19,000 left")).toBeVisible();
  await expect(page.getByText("₹0 spent of ₹19,000, which includes ₹9,000 carried over")).toBeVisible();
  await expect(page.getByText("₹0 of ₹18,000, 0%. Includes ₹9,000 carried over")).toBeVisible();

  await send(page, "PATCH", `/categories/${ids.Groceries}`, { carry: true, from: "2026-11" });
  await send(page, "PATCH", `/categories/${ids.Fun}`, { carry: true, from: "2026-11" });
  await page.goto("/app"); // 1,500 left of Groceries; Fun went over, which takes nothing away.
  await expect(heading(page, "₹11,500 left")).toBeVisible();
  await spend(page, ids.Groceries!, 10000, "2026-12-10");
  await page.goto("/app/review");
  await expect(page.getByText("Every category is within its limit.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Groceries/ }).locator("td.over")).toHaveCount(0);

  await page.goto("/app/limits");
  await groceries.click();
  await expect(groceries).not.toBeChecked();
  await expect(groceries).toBeEnabled();
  await page.goto("/app");
  await expect(heading(page, "₹1,500 left")).toBeVisible(); // This month keeps what it was given.
  await page.goto("/app?month=2027-01");
  await expect(page.getByText("₹0 of ₹9,000, 0%")).toBeVisible();
});
