import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { test as base, expect, type Page } from "@playwright/test";

export { expect };
export const PW = "correct horse battery";
const ORIGIN = "http://localhost:3200";
export const NOW = "2026-12-29T12:00:00+05:30";

/** Every test starts at the same moment and fails on any script error. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => {
      // Firefox reports a font it stopped fetching because the page changed (NS_BINDING_ABORTED).
      const cancelled = m.text().includes("downloadable font") && m.text().includes("status=2152398850");
      // Offline, Next.js says it is loading the page the plain way, which is the kept copy.
      const fallback = m.text().includes("Falling back to browser navigation");
      if (m.type() === "error" && !cancelled && !fallback && !m.text().startsWith("Failed to load resource")) problems.push(m.text());
    });
    await page.clock.install({ time: new Date(NOW) });
    await use(page);
    expect(problems).toEqual([]);
  },
});

/** Each test person signs up from their own address, or the sign-up limit would stop the suite. */
const address = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;

export async function send(page: Page, method: string, path: string, data?: unknown) {
  const r = await page.request.fetch(`/api/v1${path}`, { method, data, headers: { origin: ORIGIN, "x-forwarded-for": address() } });
  expect(r.ok(), `${method} ${path}: ${r.status()} ${await r.text()}`).toBe(true);
  return r.status() === 204 ? null : r.json();
}

/** A signed-in user with limits already set. Returns category ids by name. */
export async function account(page: Page, limits: Record<string, number> = { Groceries: 9000, "Eating out": 4000 }) {
  const email = `u-${randomUUID().slice(0, 8)}@example.com`;
  await send(page, "POST", "/auth/signup", { email, password: PW });
  const ids: Record<string, string> = {};
  for (const [name, limit] of Object.entries(limits))
    ids[name] = (await send(page, "POST", "/categories", { name, limit: limit * 100, from: "2026-07" })).id;
  return { email, ids };
}
export const spend = (page: Page, categoryId: string, rupees: number, spentOn: string, note = "") =>
  send(page, "POST", "/transactions", { categoryId, amount: Math.round(rupees * 100), spentOn, note });

export async function mailLink(to: string, path: string) {
  const box = new URL("./.mail/", import.meta.url);
  let link: string | undefined;
  await expect.poll(() => {
    for (const f of readdirSync(box).sort()) {
      const m = JSON.parse(readFileSync(new URL(f, box), "utf8"));
      if (m.to === to) link = m.text.match(new RegExp(`${path}\\?token=[\\w-]+`))?.[0] ?? link;
    }
    return link;
  }).toBeTruthy();
  return link!;
}

export async function addExpense(page: Page, category: string, amount: string, note = "", button = "Add expense") {
  const form = page.locator(".add");
  await form.getByRole("radio", { name: category, exact: true }).check();
  await form.getByLabel("Amount").fill(amount);
  await form.getByLabel("Note (optional)").fill(note);
  await form.getByRole("button", { name: button }).click();
}
export const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { name });

/** Makes a shared budget and everyone in it date from the start of 2026. */
export async function backdate(budget: string) {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL ?? "postgres://within:within@localhost:5432/within_e2e_test" });
  await db.connect();
  await db.query("update members set joined_at = '2026-01-01T00:00:00Z' where budget_id = $1", [budget]);
  await db.end();
}
