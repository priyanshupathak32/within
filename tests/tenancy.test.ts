// One person must never see, change, block or crowd out another. Routes and
// tables are discovered, so anything added later is checked without being
// listed here.
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as auth from "@/app/api/v1/auth/[action]/route";
import { pool, withUser } from "@/lib/db";

process.env.MAX_TRANSACTIONS_PER_USER = "60";
const PW = "long enough pw", TODAY = "2026-12-29";
const files = readdirSync("app/api/v1", { recursive: true }).map(String).filter((f) => f.endsWith("route.ts")).map((f) => f.replaceAll("\\", "/"));
const load = (file: string) => import(/* @vite-ignore */ `../app/api/v1/${file}`) as Promise<Record<string, any>>;
const METHODS = ["GET", "POST", "PATCH", "DELETE"];

type Person = { token: string; id: string; email: string };
async function hit(h: any, method: string, path: string, o: { token?: string; body?: unknown; params?: object; ip?: string } = {}) {
  const res: Response = await h(
    new Request("http://localhost:3000/api/v1/" + path, {
      method,
      headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.ip ? { "x-forwarded-for": o.ip } : {}) },
      body: method === "GET" || o.body === undefined ? undefined : JSON.stringify(o.body),
    }),
    { params: Promise.resolve(o.params ?? {}) },
  );
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, text, json, headers: res.headers };
}
const go = async (p: Person, file: string, method: string, body?: unknown, params = {}, qs = "") =>
  hit((await load(`${file}/route.ts`))[method], method, file + qs, { token: p.token, body, params });
async function person(): Promise<Person> {
  const email = `t-${randomUUID()}@example.com`;
  const r = await hit(auth.POST, "POST", "auth", { body: { email, password: PW, client: "mobile" }, params: { action: "signup" }, ip: `10.${Math.floor(Math.random() * 250)}.1.${Math.floor(Math.random() * 250)}` });
  return { token: r.json.token, id: r.json.user.id, email };
}

const tenantTables = async () =>
  (await pool().query(
    `select c.relname as name from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id'
      where c.relkind = 'r' and c.relrowsecurity and c.relnamespace = current_schema()::regnamespace order by 1`)).rows.map((r) => r.name as string);
const snapshot = async (id: string) => {
  const out: Record<string, unknown> = {};
  for (const t of await tenantTables()) out[t] = (await pool().query(`select to_jsonb(x) as row from ${t} x where user_id = $1 order by to_jsonb(x)::text`, [id])).rows;
  return out;
};

const SECRET = "only-asha-knows";
let asha: Person, bilal: Person;
const ids: Record<string, string> = {};

beforeAll(async () => {
  [asha, bilal] = [await person(), await person()];
  ids.categories = (await go(asha, "categories", "POST", { name: SECRET, limit: 5000, from: "2026-12" })).json.id;
  ids.transactions = (await go(asha, "transactions", "POST", { categoryId: ids.categories, amount: 777, spentOn: TODAY, note: SECRET })).json.transaction.id;
  await go(asha, "repeats", "POST", { categoryId: ids.categories, amount: 1, note: SECRET, every: "month", startsOn: "2027-01-05", today: TODAY });
  ids.repeats = (await go(asha, "repeats", "GET")).json.repeats[0].id;
  ids.goals = (await go(asha, "goals", "POST", { name: SECRET, target: 900 })).json.id;
  await go(asha, "goals/[id]", "POST", { amount: 100 }, { id: ids.goals });
  ids.accounts = (await go(asha, "accounts", "POST", { name: SECRET, kind: "own", balance: 1, on: TODAY })).json.id;
});
afterAll(() => pool().end());

test("every route refuses someone who is not signed in", async () => {
  expect(files.length).toBeGreaterThan(15);
  for (const f of files.filter((f) => !f.startsWith("auth/"))) {
    const mod = await load(f);
    for (const m of METHODS.filter((m) => mod[m])) {
      expect((await hit(mod[m], m, f, { body: {}, params: { id: ids.goals } })).status, `${m} ${f}`).toBe(401);
      expect((await hit(mod[m], m, f, { token: "x".repeat(43), body: {}, params: { id: ids.goals } })).status, `${m} ${f}, false token`).toBe(401);
    }
  }
});

test("no answer another user gets contains hers, and none may be cached", async () => {
  for (const f of files) {
    const mod = await load(f);
    if (!mod.GET) continue;
    for (const qs of ["?month=2026-12", "?month=2027-01&months=12", `?month=2026-12&category=${ids.categories}`, `?q=${SECRET}`]) {
      const r = await hit(mod.GET, "GET", f + qs, { token: bilal.token, params: ids });
      expect(r.status, f).toBeLessThan(500);
      for (const mark of [SECRET, asha.id, asha.email, ...Object.values(ids)]) expect(r.text.includes(mark), `${f}${qs} shows ${mark}`).toBe(false);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  }
});

test("using her ids changes nothing of hers, on any route", async () => {
  const before = await snapshot(asha.id);
  for (const [table, rows] of Object.entries(before)) expect((rows as unknown[]).length, `${table} has something to protect`).toBeGreaterThan(0);
  const mine = (await go(bilal, "categories", "POST", { name: "Mine", limit: 1, from: "2026-12" })).json.id;
  const body = {
    name: "stolen", limit: 1, from: "2026-12", archived: true, amount: 1, take: true, target: 1, dueOn: null, balance: 1, on: TODAY,
    note: "stolen", spentOn: TODAY, startsOn: TODAY, today: TODAY, every: "week", kind: "own",
  };
  for (const f of files.filter((f) => f.includes("[id]"))) {
    const mod = await load(f);
    for (const m of METHODS.filter((m) => mod[m])) for (const id of Object.values(ids))
      expect((await hit(mod[m], m, f, { token: bilal.token, params: { id }, body })).status, `${m} ${f}`).toBe(404);
  }
  // Her category cannot be used, nor her ids claimed for new rows.
  for (const f of ["transactions", "repeats"]) {
    expect((await go(bilal, f, "POST", { ...body, categoryId: ids.categories })).status, `${f}, her category`).toBe(400);
    expect((await go(bilal, f, "POST", { ...body, categoryId: mine, id: ids[f] })).status, `${f}, her id`).toBe(409);
  }
  expect((await go(bilal, "transactions/import", "POST", { items: [{ categoryId: ids.categories, amount: 1, spentOn: TODAY, note: "" }] })).status).toBe(400);
  const own = (await go(bilal, "transactions", "POST", { categoryId: mine, amount: 5, spentOn: TODAY })).json.transaction.id;
  expect((await go(bilal, "transactions/[id]", "PATCH", { categoryId: ids.categories }, { id: own })).status).toBe(400);
  // Naming her as the owner in the body is ignored.
  const forged = (await go(bilal, "goals", "POST", { name: "x", target: 1, user_id: asha.id, userId: asha.id })).json.id;
  expect((await pool().query("select user_id from goals where id = $1", [forged])).rows[0].user_id).toBe(bilal.id);
  expect(await snapshot(asha.id)).toEqual(before);
});

test("the database refuses on its own, table by table", async () => {
  const tables = await tenantTables();
  expect(tables.length).toBeGreaterThanOrEqual(8);
  for (const t of tables) {
    const as = (sql: string, args: unknown[] = []) => withUser(bilal.id, (db) => db.query(sql, args));
    expect((await as(`select from ${t} where user_id <> $1`, [bilal.id])).rowCount, t).toBe(0);
    expect((await as(`delete from ${t} where user_id = $1`, [asha.id])).rowCount, t).toBe(0);
    await expect(as(`insert into ${t} select (jsonb_populate_record(null::${t}, $1)).*`, [(await pool().query(`select to_jsonb(x) as r from ${t} x where user_id = $1 limit 1`, [asha.id])).rows[0].r]), t).rejects.toThrow(/row-level security/);
  }
  for (const t of ["users", "sessions", "email_tokens", "rate_limits", "schema_migrations"])
    await expect(withUser(bilal.id, (db) => db.query(`select from ${t}`)), t).rejects.toThrow(/permission denied/);
  await expect(withUser("", (db) => db.query("select from transactions"))).resolves.toMatchObject({ rowCount: 0 });
  const { rows } = await pool().query("select rolsuper or rolbypassrls or rolcanlogin as risky from pg_roles where rolname = 'within_app'");
  expect(rows[0].risky).toBe(false);
});

test("25 people at once on shared connections each get only their own", async () => {
  const people = await Promise.all(Array.from({ length: 25 }, person));
  await Promise.all(people.map(async (p) => {
    const c = (await go(p, "categories", "POST", { name: p.id.slice(0, 30), limit: 1, from: "2026-12" })).json.id;
    await Promise.all(Array.from({ length: 6 }, (_, i) => go(p, "transactions", "POST", { categoryId: c, amount: i + 1, spentOn: TODAY, note: p.id })));
  }));
  await Promise.all(Array.from({ length: 200 }, async (_, i) => {
    const p = people[i % 25]!;
    // Some requests fail halfway: a rolled-back connection must come back clean.
    if (i % 5 === 0) await go(p, "transactions", "POST", { categoryId: randomUUID(), amount: 1, spentOn: TODAY });
    const t = (await go(p, "transactions", "GET")).json.transactions;
    expect(t).toHaveLength(6);
    expect(new Set(t.map((x: any) => x.note))).toEqual(new Set([p.id]));
    expect((await go(p, "summary", "GET", undefined, {}, "?month=2026-12")).json.categories.map((x: any) => [x.name, x.spent[0]])).toEqual([[p.id.slice(0, 30), 21]]);
  }));
}, 60_000);

test("one person cannot fill the database everyone shares", async () => {
  const p = await person();
  const item = { categoryId: null, amount: 1, spentOn: TODAY };
  const rows = (n: number, k: string) => ({ items: Array.from({ length: n }, (_, i) => ({ ...item, note: k + i })) });
  expect((await go(p, "transactions/import", "POST", rows(59, "a"))).status).toBe(200);
  expect((await go(p, "transactions/import", "POST", rows(2, "b"))).status).toBe(409);
  expect((await go(p, "transactions", "POST", item)).status).toBe(201);
  const full = await go(p, "transactions", "POST", item);
  expect([full.status, full.json.error.code]).toEqual([409, "full"]);
  // Repeating payments stop adding too, and opening the app still works.
  expect((await go(p, "repeats", "POST", { ...item, every: "week", startsOn: "2010-01-01", today: TODAY })).status).toBe(409);
  expect((await go(p, "repeats/run", "POST", { today: TODAY })).status).toBe(200);
  expect((await go(bilal, "transactions", "POST", item)).status).toBe(201); // Others are unaffected.
});

test("guessing at someone's password does not lock them out", async () => {
  const p = await person();
  const login = (password: string, ip: string) => hit(auth.POST, "POST", "auth", { body: { email: p.email, password, client: "mobile" }, params: { action: "login" }, ip });
  let last = 0;
  for (let i = 0; i < 16; i++) last = (await login("a guess", "203.0.113.9")).status;
  expect(last).toBe(429);
  expect((await login(PW, "198.51.100.7")).status).toBe(200);
}, 60_000);

test("deleting one account leaves the others whole", async () => {
  const before = await snapshot(asha.id);
  expect((await go(bilal, "me", "DELETE", { currentPassword: PW })).status).toBe(204);
  expect((await go(bilal, "goals", "GET")).status).toBe(401);
  expect(await snapshot(asha.id)).toEqual(before);
});
