import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import * as auth from "@/app/api/v1/auth/[action]/route";
import * as categories from "@/app/api/v1/categories/route";
import * as category from "@/app/api/v1/categories/[id]/route";
import * as exporter from "@/app/api/v1/export/route";
import * as me from "@/app/api/v1/me/route";
import * as summary from "@/app/api/v1/summary/route";
import * as transactions from "@/app/api/v1/transactions/route";
import * as transaction from "@/app/api/v1/transactions/[id]/route";
import { pool, withUser } from "@/lib/db";
import { sweep } from "@/lib/http";
import { outbox } from "@/lib/mail";

type Handler = (r: Request, s: { params: Promise<any> }) => Promise<Response>;
const ORIGIN = "http://localhost:3000";

async function call(h: Handler, method: string, path: string, o: { token?: string; body?: unknown; params?: object; headers?: Record<string, string> } = {}) {
  const res = await h(
    new Request(ORIGIN + path, {
      method,
      headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...o.headers },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    }),
    { params: Promise.resolve(o.params ?? {}) },
  );
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
const doAuth = (action: string, body: unknown, headers = {}) =>
  call(auth.POST, "POST", `/api/v1/auth/${action}`, { body, params: { action }, headers });

const PW = "correct horse battery";
async function signup(email: string) {
  const r = await doAuth("signup", { email, password: PW, client: "mobile" });
  expect(r.status).toBe(201);
  return { token: r.json.token as string, id: r.json.user.id as string, email };
}
const newCategory = async (token: string, name: string, limit: number, from = "2026-10") =>
  (await call(categories.POST, "POST", "/c", { token, body: { name, limit, from } })).json.id as string;
const spend = (token: string, categoryId: string, amount: number, spentOn: string, note = "", id?: string) =>
  call(transactions.POST, "POST", "/t", { token, body: { categoryId, amount, spentOn, note, id } });
const linkToken = (to: string) => outbox.filter((m) => m.to === to).at(-1)!.text.match(/token=(\S+)/)![1]!;

let a: Awaited<ReturnType<typeof signup>>, b: typeof a;
beforeAll(async () => {
  a = await signup("asha@example.com");
  b = await signup("bilal@example.com");
});
afterAll(() => pool().end());

describe("isolation between users", () => {
  test("B cannot list, read, change, delete or file under A's data", async () => {
    const cat = await newCategory(a.token, "Private", 1000);
    const t = (await spend(a.token, cat, 500, "2026-12-01", "secret")).json.transaction;

    expect((await call(transactions.GET, "GET", "/t", { token: b.token })).json.transactions).toEqual([]);
    expect((await call(categories.GET, "GET", "/c?month=2026-12", { token: b.token })).json.categories).toEqual([]);
    expect((await call(summary.GET, "GET", "/s?month=2026-12", { token: b.token })).json.categories).toEqual([]);
    expect((await call(exporter.GET, "GET", "/e", { token: b.token })).text).not.toContain("secret");
    expect((await call(transaction.PATCH, "PATCH", "/t", { token: b.token, params: { id: t.id }, body: { amount: 1 } })).status).toBe(404);
    expect((await call(transaction.DELETE, "DELETE", "/t", { token: b.token, params: { id: t.id } })).status).toBe(404);
    expect((await call(category.PATCH, "PATCH", "/c", { token: b.token, params: { id: cat }, body: { limit: 1, from: "2026-12" } })).status).toBe(404);
    expect((await call(category.DELETE, "DELETE", "/c", { token: b.token, params: { id: cat } })).status).toBe(404);
    expect((await spend(b.token, cat, 1, "2026-12-01")).status).toBe(400);
    expect((await spend(b.token, cat, 1, "2026-12-01", "", t.id)).json?.transaction).toBeUndefined();

    const mine = await call(transactions.GET, "GET", "/t", { token: a.token });
    expect(mine.json.transactions[0]).toMatchObject({ amount: 500, note: "secret" });
  });

  test("Postgres enforces it even for a query with no filter", async () => {
    expect((await withUser({ budget: b.id, person: b.id }, (db) => db.query("select * from transactions"))).rows).toEqual([]);
    expect((await withUser({ budget: a.id, person: a.id }, (db) => db.query("select * from transactions"))).rows).toHaveLength(1);
    await expect(withUser({ budget: b.id, person: b.id }, (db) => db.query("insert into categories (user_id, name) values ($1, 'x')", [a.id]))).rejects.toThrow(/row-level security/);
    await expect(withUser({ budget: b.id, person: b.id }, (db) => db.query("select * from users"))).rejects.toThrow(/permission denied/);
    // Nothing leaks into the next user of a pooled connection.
    expect((await pool().query("select current_setting('app.user_id', true) as v, current_user as u")).rows[0].u).not.toBe("within_app");
  });
});

describe("limits", () => {
  test("a new limit leaves earlier months as they were", async () => {
    const u = await signup("limits@example.com");
    const id = await newCategory(u.token, "Food", 5000, "2026-10");
    await spend(u.token, id, 5500, "2026-11-30");
    await spend(u.token, id, 5500, "2026-12-01");
    await call(category.PATCH, "PATCH", "/c", { token: u.token, params: { id }, body: { limit: 6000, from: "2026-12" } });
    const s = (await call(summary.GET, "GET", "/s?month=2026-12&months=4", { token: u.token })).json;
    expect(s.months).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(s.categories[0].limits).toEqual([5000, 5000, 5000, 6000]);
    expect(s.categories[0].spent).toEqual([0, 0, 5500, 5500]);

    await call(category.PATCH, "PATCH", "/c", { token: u.token, params: { id }, body: { limit: 7000, from: "2027-01" } });
    const list = (await call(categories.GET, "GET", "/c?month=2026-12", { token: u.token })).json.categories;
    expect(list[0]).toMatchObject({ limit: 6000, next: { month: "2027-01", limit: 7000 } });
  });

  test("a used category is archived, an unused one is deleted, names are unique", async () => {
    const u = await signup("cats@example.com");
    const used = await newCategory(u.token, "Food", 5000);
    const unused = await newCategory(u.token, "Fun", 5000);
    expect((await call(categories.POST, "POST", "/c", { token: u.token, body: { name: "food", limit: 1, from: "2026-12" } })).status).toBe(409);
    await spend(u.token, used, 100, "2026-12-05");
    expect((await call(category.DELETE, "DELETE", "/c", { token: u.token, params: { id: used } })).json).toEqual({ archived: true });
    expect((await call(category.DELETE, "DELETE", "/c", { token: u.token, params: { id: unused } })).json).toEqual({ archived: false });
    const s = (await call(summary.GET, "GET", "/s?month=2026-12", { token: u.token })).json;
    expect(s.categories).toHaveLength(1);
    expect(s.categories[0]).toMatchObject({ archived: true, spent: [100] });
  });
});

describe("transactions", () => {
  test("a retried save records once", async () => {
    const u = await signup("retry@example.com");
    const cat = await newCategory(u.token, "Food", 5000);
    const id = randomUUID();
    for (let i = 0; i < 3; i++) expect((await spend(u.token, cat, 250, "2026-12-05", "tea", id)).status).toBe(201);
    expect((await call(transactions.GET, "GET", "/t", { token: u.token })).json.transactions).toHaveLength(1);
  });

  test("pages cover every row once, in order", async () => {
    const u = await signup("pages@example.com");
    const cat = await newCategory(u.token, "Food", 5000);
    await Promise.all(Array.from({ length: 25 }, (_, i) => spend(u.token, cat, i + 1, `2026-12-0${(i % 3) + 1}`)));
    const seen: any[] = [];
    let cursor = "";
    do {
      const r = (await call(transactions.GET, "GET", `/t?month=2026-12&limit=7&cursor=${cursor}`, { token: u.token })).json;
      seen.push(...r.transactions);
      cursor = r.next ?? "";
    } while (cursor);
    expect(new Set(seen.map((t) => t.id)).size).toBe(25);
    expect(seen.map((t) => t.spentOn)).toEqual(seen.map((t) => t.spentOn).sort().reverse());
  });

  test("search treats wildcards as text, and month edges are exact", async () => {
    const u = await signup("search@example.com");
    const cat = await newCategory(u.token, "Food", 5000);
    await spend(u.token, cat, 1, "2026-12-31", "100% juice");
    await spend(u.token, cat, 2, "2027-01-01", "bread");
    const find = async (qs: string) => (await call(transactions.GET, "GET", `/t?${qs}`, { token: u.token })).json.transactions.length;
    expect(await find("q=%25")).toBe(1);
    expect(await find("q=JUICE")).toBe(1);
    expect(await find("month=2026-12")).toBe(1);
  });

  test("bad input is refused with a readable message", async () => {
    const cat = await newCategory(a.token, "Checks", 1000);
    for (const [amount, day] of [[0, "2026-12-01"], [-5, "2026-12-01"], [1.5, "2026-12-01"], [5, "2026-02-30"], [5, "1999-01-01"]] as const) {
      const r = await spend(a.token, cat, amount, day);
      expect(r.status).toBe(400);
      expect(r.json.error.message).toBeTruthy();
    }
  });

  test("export neutralises spreadsheet formulas", async () => {
    const u = await signup("csv@example.com");
    await spend(u.token, await newCategory(u.token, "Food", 5000), 12345, "2026-12-01", '=HYPERLINK("x")');
    expect((await call(exporter.GET, "GET", "/e", { token: u.token })).text).toContain(`2026-12-01,"Food",123.45,INR,"'=HYPERLINK(""x"")"`);
  });
});

describe("accounts", () => {
  test("sign-in, wrong password, duplicate email", async () => {
    expect((await doAuth("login", { email: "ASHA@example.com", password: PW, client: "mobile" })).status).toBe(200);
    expect((await doAuth("login", { email: a.email, password: "nope" })).status).toBe(401);
    expect((await doAuth("login", { email: "nobody@example.com", password: "nope" })).status).toBe(401);
    expect((await doAuth("signup", { email: "Asha@Example.com", password: PW })).status).toBe(409);
    expect((await call(me.GET, "GET", "/me")).status).toBe(401);
  });

  test("browser sessions use an HttpOnly cookie and refuse other origins", async () => {
    const r = await doAuth("login", { email: a.email, password: PW }, { origin: ORIGIN });
    const set = r.headers.get("set-cookie")!;
    expect(set).toMatch(/HttpOnly/);
    expect(r.json.token).toBeUndefined();
    const cookie = set.split(";")[0]!;
    const patch = (origin?: string) => call(me.PATCH, "PATCH", "/me", { body: { name: "Asha" }, headers: { cookie, ...(origin ? { origin } : {}) } });
    expect((await patch(ORIGIN)).status).toBe(200);
    expect((await patch("https://evil.example")).status).toBe(403);
    expect((await patch()).status).toBe(403);
  });

  test("a reset link works once and signs out every device", async () => {
    const u = await signup("reset@example.com");
    expect((await doAuth("forgot", { email: u.email })).status).toBe(204);
    expect((await doAuth("forgot", { email: "ghost@example.com" })).status).toBe(204);
    expect(outbox.some((m) => m.to === "ghost@example.com")).toBe(false);
    const token = linkToken(u.email);
    expect((await doAuth("verify", { token })).status).toBe(400); // wrong purpose
    expect((await doAuth("reset", { token, password: "another good one" })).status).toBe(204);
    expect((await doAuth("reset", { token, password: "third password" })).status).toBe(400);
    expect((await call(me.GET, "GET", "/me", { token: u.token })).status).toBe(401);
    expect((await doAuth("login", { email: u.email, password: "another good one" })).status).toBe(200);
  });

  test("email confirmation", async () => {
    const u = await signup("verify@example.com");
    expect((await doAuth("verify", { token: linkToken(u.email) })).status).toBe(204);
    expect((await call(me.GET, "GET", "/me", { token: u.token })).json.user.emailVerified).toBe(true);
  });

  test("changing a password keeps this session and ends the others", async () => {
    const u = await signup("change@example.com");
    const other = (await doAuth("login", { email: u.email, password: PW, client: "mobile" })).json.token;
    const change = (currentPassword: string) => call(me.PATCH, "PATCH", "/me", { token: u.token, body: { currentPassword, password: "brand new password" } });
    expect((await change("wrong")).status).toBe(403);
    expect((await change(PW)).status).toBe(200);
    expect((await call(me.GET, "GET", "/me", { token: u.token })).status).toBe(200);
    expect((await call(me.GET, "GET", "/me", { token: other })).status).toBe(401);
  });

  test("deleting an account removes everything", async () => {
    const u = await signup("gone@example.com");
    await spend(u.token, await newCategory(u.token, "Food", 5000), 1, "2026-12-01");
    expect((await call(me.DELETE, "DELETE", "/me", { token: u.token, body: { currentPassword: PW } })).status).toBe(204);
    for (const t of ["transactions", "categories", "category_limits", "sessions", "email_tokens"])
      expect((await pool().query(`select from ${t} where user_id = $1`, [u.id])).rowCount).toBe(0);
  });

  test("password guessing is throttled", async () => {
    let status = 0;
    for (let i = 0; i < 16; i++) status = (await doAuth("login", { email: "target@example.com", password: "guess" }, { "x-forwarded-for": "10.0.0.1" })).status;
    expect(status).toBe(429);
  });
});

test("what the privacy page says is cleared, is cleared", async () => {
  const u = await signup("retention@example.com");
  await doAuth("login", { email: u.email, password: "wrong" });
  const mine = () => pool().query("select from rate_limits where key like '%retention@example.com%'");
  expect((await mine()).rowCount).toBeGreaterThan(0);
  await pool().query("insert into invites (token_hash, budget_id, invited_by, email, expires_at) values ('old', $1, $1, 'x@example.com', now() - interval '1 minute')", [u.id]);
  await pool().query("update rate_limits set bucket = bucket - interval '2 days' where key like '%retention@example.com%'");
  await sweep();
  expect((await mine()).rowCount).toBe(0);
  expect((await pool().query("select from invites where invited_by = $1", [u.id])).rowCount).toBe(0);
  // Deleting an account also clears attempts made with its address.
  await doAuth("login", { email: u.email, password: "wrong" });
  expect((await call(me.DELETE, "DELETE", "/me", { token: u.token, body: { currentPassword: PW } })).status).toBe(204);
  expect((await mine()).rowCount).toBe(0);
});
