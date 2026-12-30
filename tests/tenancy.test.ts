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
  ids.settlements = (await pool().query("insert into settlements (user_id, month, from_person, to_person, amount) values ($1, '2026-12-01', $1, $2, 5) returning id", [asha.id, bilal.id])).rows[0].id;
  ids.contacts = (await go(asha, "contacts", "POST", { name: SECRET, phone: "98765 43210" })).json.id;
  await go(asha, "contacts/[id]", "POST", { amount: 500, got: false, on: TODAY, note: SECRET }, { id: ids.contacts });
  ids.loans = (await go(asha, "loans", "POST", { name: SECRET, balance: 500000, rate: 900, emi: 50000, nextOn: "2027-01-05", today: TODAY, categoryId: ids.categories })).json.id;
  await go(asha, "loans/[id]/extras", "POST", { amount: 100, today: TODAY }, { id: ids.loans });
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
    got: false, note: "stolen", rate: 1, emi: 1, nextOn: "2027-01-05", spentOn: TODAY, startsOn: TODAY, today: TODAY, every: "week", kind: "own",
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
  // Nor can he put a debt on someone in her khata.
  expect((await go(bilal, "transactions", "POST", { categoryId: mine, amount: 5, spentOn: TODAY, lend: [{ contactId: ids.contacts, amount: 9 }] })).status).toBe(400);
  const forged = (await go(bilal, "goals", "POST", { name: "x", target: 1, user_id: asha.id, userId: asha.id })).json.id;
  expect((await pool().query("select user_id from goals where id = $1", [forged])).rows[0].user_id).toBe(bilal.id);
  expect(await snapshot(asha.id)).toEqual(before);
});

test("the database refuses on its own, table by table", async () => {
  const tables = await tenantTables();
  expect(tables.length).toBeGreaterThanOrEqual(8);
  for (const t of tables) {
    const as = (sql: string, args: unknown[] = []) => withUser({ budget: bilal.id, person: bilal.id }, (db) => db.query(sql, args));
    expect((await as(`select from ${t} where user_id <> $1`, [bilal.id])).rowCount, t).toBe(0);
    expect((await as(`delete from ${t} where user_id = $1`, [asha.id])).rowCount, t).toBe(0);
    await expect(as(`insert into ${t} select (jsonb_populate_record(null::${t}, $1)).*`, [(await pool().query(`select to_jsonb(x) as r from ${t} x where user_id = $1 limit 1`, [asha.id])).rows[0].r]), t).rejects.toThrow(/row-level security/);
  }
  for (const t of ["users", "sessions", "email_tokens", "rate_limits", "schema_migrations", "budgets", "members", "invites"])
    await expect(withUser({ budget: bilal.id, person: bilal.id }, (db) => db.query(`select from ${t}`)), t).rejects.toThrow(/permission denied/);
  for (const budget of ["", asha.id, randomUUID()]) await expect(withUser({ budget, person: bilal.id }, (db) => db.query("select from transactions"))).rejects.toThrow();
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
  await pool().query("delete from settlements where to_person = $1", [bilal.id]); // The one row that names both of them.
  const before = await snapshot(asha.id);
  expect((await go(bilal, "me", "DELETE", { currentPassword: PW })).status).toBe(204);
  expect((await go(bilal, "goals", "GET")).status).toBe(401);
  expect(await snapshot(asha.id)).toEqual(before);
});

// Shared budgets --------------------------------------------------------------

const shareOf = async (p: Person, name = "Home") => (await go(p, "budgets", "POST", { name, currency: "INR" })).json.id as string;
const inviteTo = async (p: Person, id: string) => (await go(p, "budgets/[id]/invites", "POST", {}, { id })).json.link.split("token=")[1] as string;
const accept = (p: Person, token: string) => go(p, "invites", "POST", { token, accept: true });
/** Routes about what is in a budget, as opposed to who is in it. */
const contents = () => files.filter((f) => !/^(auth|me|budgets|invites)\b/.test(f));
const newItem = { categoryId: null, amount: 5, spentOn: TODAY };

test("a shared budget is closed to strangers on every route, and never mixes with personal ones", async () => {
  const [owner, member, stranger] = [await person(), await person(), await person()];
  const home = await shareOf(owner);
  expect((await accept(member, await inviteTo(owner, home))).status).toBe(200);
  const at = `?budget=${home}`;
  const cat = (await go(owner, "categories", "POST", { name: "Rent", limit: 9, from: "2026-12" }, {}, at)).json.id;
  const mine = await Promise.all([owner, member].map((p) => snapshot(p.id)));

  // Both work in it, and see each other's entries.
  await go(owner, "transactions", "POST", { ...newItem, categoryId: cat, note: "by owner" }, {}, at);
  await go(member, "transactions", "POST", { ...newItem, categoryId: cat, amount: 7, note: "by member" }, {}, at);
  await go(member, "goals", "POST", { name: "Sofa", target: 5 }, {}, at);
  for (const p of [owner, member]) expect((await go(p, "transactions", "GET", undefined, {}, at)).json.transactions).toHaveLength(2);
  expect((await go(owner, "summary", "GET", undefined, {}, at + "&month=2026-12")).json.paid.at(-1)).toEqual([{ id: member.id, spent: 7 }, { id: owner.id, spent: 5 }]);
  // None of it reached anyone's own budget.
  expect(await Promise.all([owner, member].map((p) => snapshot(p.id)))).toEqual(mine);
  for (const p of [owner, member]) expect((await go(p, "transactions", "GET")).json.transactions).toEqual([]);

  const before = await snapshot(home);
  const body = { name: "x", limit: 1, from: "2026-12", amount: 1, target: 1, balance: 1, on: TODAY, kind: "own", rate: 0, emi: 1, nextOn: "2027-01-05", got: false, spentOn: TODAY, categoryId: null, every: "week", startsOn: TODAY, today: TODAY, month: "2026-12", fromPerson: owner.id, toPerson: member.id, seen: 0, items: [{ ...newItem, note: "" }] };
  for (const f of contents()) {
    const mod = await load(f);
    for (const m of METHODS.filter((m) => mod[m])) for (const budget of [home, owner.id, randomUUID(), "nonsense"]) {
      const r = await hit(mod[m], m, `${f}?month=2026-12&budget=${budget}`, { token: stranger.token, params: { id: cat, entry: cat, extra: cat }, body });
      expect([r.status, r.json?.error?.code], `${m} ${f} in ${budget}`).toEqual([403, "no_budget"]);
    }
  }
  expect(await snapshot(home)).toEqual(before);

  // Ids do not carry between budgets, even for someone in both.
  expect((await go(owner, "transactions", "POST", { ...newItem, categoryId: cat })).status).toBe(400);
  // Only people in the budget can be named as paying.
  expect((await go(owner, "transactions", "POST", { ...newItem, paidBy: stranger.id }, {}, at)).status).toBe(400);
  expect((await go(owner, "transactions", "POST", { ...newItem, paidBy: member.id })).status).toBe(400);

  // Leaving shuts the door at once and leaves the entries behind.
  expect((await go(member, "budgets/[id]/members/[person]", "DELETE", undefined, { id: home, person: member.id })).status).toBe(204);
  expect((await go(member, "transactions", "GET", undefined, {}, at)).status).toBe(403);
  expect((await go(owner, "transactions", "GET", undefined, {}, at)).json.transactions).toHaveLength(2);
  const people = (await go(owner, "budgets/[id]", "GET", undefined, { id: home })).json.people;
  expect(people.find((p: any) => p.id === member.id)).toMatchObject({ role: null, email: null });
});

test("only the owner manages a shared budget, and a personal one can never be shared", async () => {
  const [owner, member, stranger] = [await person(), await person(), await person()];
  const home = await shareOf(owner);
  await accept(member, await inviteTo(owner, home));
  await inviteTo(owner, home);
  const invite = (await go(owner, "budgets/[id]", "GET", undefined, { id: home })).json.invites[0].id;
  const tries: [string, string, unknown, object][] = [
    ["budgets/[id]", "PATCH", { name: "Taken" }, { id: home }],
    ["budgets/[id]", "DELETE", undefined, { id: home }],
    ["budgets/[id]/invites", "POST", {}, { id: home }],
    ["budgets/[id]/invites/[invite]", "DELETE", undefined, { id: home, invite }],
    ["budgets/[id]/members/[person]", "DELETE", undefined, { id: home, person: owner.id }],
  ];
  for (const [f, m, body, params] of tries) {
    expect((await go(member, f, m, body, params)).status, `member, ${m} ${f}`).toBe(403);
    expect((await go(stranger, f, m, body, params)).status, `stranger, ${m} ${f}`).toBe(404);
    expect((await go(owner, f, m, body, { ...params, id: owner.id })).status, `personal, ${m} ${f}`).toBe(404);
  }
  expect((await go(stranger, "budgets/[id]", "GET", undefined, { id: home })).status).toBe(404);
  expect((await go(member, "budgets/[id]", "GET", undefined, { id: home })).json.invites).toEqual([]);
  expect((await go(owner, "budgets/[id]/members/[person]", "DELETE", undefined, { id: home, person: owner.id })).status).toBe(409);
  expect((await go(owner, "budgets", "GET")).json.budgets.map((b: any) => [b.name, b.role])).toEqual([["Personal", "owner"], ["Home", "owner"]]);
});

test("an invitation works once, for one person, until cancelled or old", async () => {
  const [owner, a, b] = [await person(), await person(), await person()];
  const home = await shareOf(owner);
  const token = await inviteTo(owner, home);
  expect((await go(a, "invites", "POST", { token })).json.budget).toMatchObject({ name: "Home", by: owner.email }); // Looking does not use it.
  expect((await accept(owner, token)).status).toBe(200); // Nor does someone already in it.
  const both = await Promise.all([accept(a, token), accept(b, token)]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
  expect((await go(owner, "budgets/[id]", "GET", undefined, { id: home })).json.people).toHaveLength(2);

  const old = await inviteTo(owner, home);
  await pool().query("update invites set expires_at = now() - interval '1 second' where budget_id = $1", [home]);
  expect((await accept(b, old)).status).toBe(404);
  const cancelled = await inviteTo(owner, home);
  const id = (await go(owner, "budgets/[id]", "GET", undefined, { id: home })).json.invites[0].id;
  await go(owner, "budgets/[id]/invites/[invite]", "DELETE", undefined, { id: home, invite: id });
  expect((await accept(b, cancelled)).status).toBe(404);
  expect((await pool().query("select token_hash from invites")).rows.some((r) => r.token_hash.toString() === token)).toBe(false);
  // An unconfirmed address cannot be used to send mail to strangers.
  expect((await go(owner, "budgets/[id]/invites", "POST", { email: "someone@example.com" }, { id: home })).status).toBe(403);
});

test("deleting an account hands shared budgets on, and erases empty ones", async () => {
  const [owner, first, second] = [await person(), await person(), await person()];
  const [home, alone] = [await shareOf(owner), await shareOf(owner, "Alone")];
  for (const p of [first, second]) await accept(p, await inviteTo(owner, home));
  await go(owner, "transactions", "POST", newItem, {}, `?budget=${home}`);
  await go(owner, "transactions", "POST", newItem, {}, `?budget=${alone}`);
  expect((await go(owner, "me", "DELETE", { currentPassword: PW })).status).toBe(204);
  expect((await go(first, "budgets", "GET")).json.budgets.find((b: any) => b.id === home).role).toBe("owner");
  expect((await go(second, "transactions", "GET", undefined, {}, `?budget=${home}`)).json.transactions[0].paidBy).toBeNull();
  const left = await snapshot(alone);
  for (const [t, rows] of Object.entries(left)) expect(rows, t).toEqual([]);
  expect((await pool().query("select from budgets where id = any($1)", [[alone, owner.id]])).rowCount).toBe(0);
});

test("a shared budget can start from a copy of the owner's limits", async () => {
  const p = await person();
  for (const [name, limit] of [["Food", 500], ["Fun", 200]] as const) await go(p, "categories", "POST", { name, limit, from: "2026-01" });
  const id = (await go(p, "budgets", "POST", { name: "Copy", currency: "INR", copyLimitsFrom: "2026-12" })).json.id;
  const names = async (qs: string) => (await go(p, "categories", "GET", undefined, {}, `?month=2026-12${qs}`)).json.categories.map((c: any) => [c.name, c.limit]);
  expect(await names(`&budget=${id}`)).toEqual([["Food", 500], ["Fun", 200]]);
  expect(await names("")).toEqual([["Food", 500], ["Fun", 200]]);
});

test("settling: recorded once when two tap together, undone by either, closed to others", async () => {
  const [owner, member, stranger] = [await person(), await person(), await person()];
  const home = await shareOf(owner);
  await accept(member, await inviteTo(owner, home));
  const at = `?budget=${home}`;
  const debt = { month: "2026-12", fromPerson: member.id, toPerson: owner.id, amount: 500, seen: 0 };
  const both = await Promise.all([owner, member].map((p) => go(p, "settlements", "POST", debt, {}, at)));
  expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  const settled = async () => (await go(owner, "summary", "GET", undefined, {}, at + "&month=2026-12&months=6")).json.settled;
  expect(await settled()).toMatchObject([{ month: "2026-12", from: member.id, to: owner.id, amount: 500 }]);
  for (const bad of [{ toPerson: stranger.id }, { toPerson: member.id }, { amount: 0 }, { month: "2026-13" }])
    expect((await go(owner, "settlements", "POST", { ...debt, seen: 1, ...bad }, {}, at)).status).toBe(400);
  expect((await go(owner, "settlements", "POST", { ...debt, toPerson: member.id, fromPerson: owner.id })).status).toBe(400); // Not in a personal budget.
  const { id } = (await settled())[0];
  expect((await go(stranger, "settlements/[id]", "DELETE", undefined, { id })).status).toBe(404);
  expect((await go(member, "settlements/[id]", "DELETE", undefined, { id }, at)).status).toBe(204);
  expect(await settled()).toEqual([]);
  expect((await go(owner, "summary", "GET", undefined, {}, "?month=2026-12")).json).toMatchObject({ paid: [[]], settled: [] });
});

test("carrying through the API: into the next month, and history stays put when it is turned off", async () => {
  const p = await person();
  const id = (await go(p, "categories", "POST", { name: "Food", limit: 1000, from: "2026-08" })).json.id;
  const set = (body: object) => go(p, "categories/[id]", "PATCH", body, { id });
  const view = async (month = "2026-12") => (await go(p, "summary", "GET", undefined, {}, `?month=${month}&months=3`)).json.categories[0];
  await go(p, "transactions", "POST", { ...newItem, categoryId: id, amount: 400, spentOn: "2026-10-09" });
  await set({ limit: 3000, from: "2026-12" });
  expect((await set({ carry: true, from: "2026-10" })).status).toBe(204);
  expect(await view()).toMatchObject({ limits: [1000, 1000, 3000], carried: [0, 600, 1600] }); // The planned limit survived.
  expect((await go(p, "summary", "GET", undefined, {}, "?month=2026-12")).json.categories[0].carried).toEqual([1600]); // Same answer from a shorter window.
  await set({ carry: false, from: "2026-12" });
  expect(await view("2027-01")).toMatchObject({ limits: [1000, 3000, 3000], carried: [600, 1600, 0] });
  await set({ limit: 3500, from: "2027-01" });
  await set({ carry: true, from: "2027-01" });
  await set({ limit: 3600, from: "2027-01" }); // Changing the amount keeps carrying on.
  expect((await go(p, "categories", "GET", undefined, {}, "?month=2027-01")).json.categories[0]).toMatchObject({ limit: 3600, carry: true });
  expect((await go(p, "categories", "GET", undefined, {}, "?month=2026-12")).json.categories[0]).toMatchObject({ limit: 3000, carry: false, next: { month: "2027-01", limit: 3600 } });
  expect((await set({ carry: true })).status).toBe(400);
});

test("shares in a shared budget: for members only, adding up, and kept right through changes", async () => {
  const [a, b, stranger] = [await person(), await person(), await person()];
  const home = await shareOf(a), at = `?budget=${home}`;
  await accept(b, await inviteTo(a, home));
  const cat = (await go(a, "categories", "POST", { name: "Food", limit: 9, from: "2026-12" }, {}, at)).json.id;
  const post = (split: object, amount = 100) => go(a, "transactions", "POST", { categoryId: cat, amount, spentOn: TODAY, split }, {}, at);
  expect((await post({ [a.id]: 40, [b.id]: 50 })).status).toBe(400);
  expect((await post({ [a.id]: 40, [stranger.id]: 60 })).status).toBe(400);
  const t = (await post({ [b.id]: 100 })).json.transaction;
  expect(t.split).toEqual({ [b.id]: 100 });
  const patch = (body: object) => go(b, "transactions/[id]", "PATCH", body, { id: t.id }, at);
  expect((await patch({ amount: 120 })).status).toBe(400); // Would leave 20 unaccounted for.
  expect((await patch({ note: "ok" })).status).toBe(200);
  expect((await patch({ amount: 120, split: { [a.id]: 20, [b.id]: 100 } })).status).toBe(200);
  const s = async () => (await go(a, "summary", "GET", undefined, {}, at + "&month=2026-12")).json.splits.map((x: any) => [x.payer, x.person, x.amount]).sort((x: any, y: any) => x[2] - y[2]);
  expect(await s()).toEqual([[a.id, a.id, 20], [a.id, b.id, 100]]);
  await go(b, "budgets/[id]/members/[person]", "DELETE", undefined, { id: home, person: b.id });
  expect((await go(a, "transactions/[id]", "PATCH", { note: "b left" }, { id: t.id }, at)).status).toBe(200); // Still editable.
  expect((await go(a, "transactions/[id]", "PATCH", { categoryId: null }, { id: t.id }, at)).json.transaction.split).toBeNull();
});

test("khata: balances, a split expense, a retry, and undoing it", async () => {
  const p = await person();
  const cat = (await go(p, "categories", "POST", { name: "Food", limit: 9, from: "2026-12" })).json.id;
  const ravi = (await go(p, "contacts", "POST", { name: "Ravi", phone: "+91 98765-43210", dueOn: "2027-01-05" })).json.id;
  const meera = (await go(p, "contacts", "POST", { name: "Meera" })).json.id;
  const balances = async () => (await go(p, "contacts", "GET")).json.contacts.map((c: any) => [c.name, c.balance]);
  const entry = { id: randomUUID(), amount: 500, got: false, on: TODAY };
  for (let i = 0; i < 2; i++) expect((await go(p, "contacts/[id]", "POST", entry, { id: ravi })).status).toBe(204);
  await go(p, "contacts/[id]", "POST", { amount: 200, got: true, on: TODAY }, { id: ravi });
  expect(await balances()).toEqual([["Meera", 0], ["Ravi", 300]]);
  const dinner = { id: randomUUID(), categoryId: cat, amount: 300, spentOn: TODAY, note: "Dinner", lend: [{ contactId: ravi, amount: 300 }, { contactId: meera, amount: 301 }] };
  for (let i = 0; i < 3; i++) expect((await go(p, "transactions", "POST", dinner)).status).toBe(201);
  expect(await balances()).toEqual([["Meera", 301], ["Ravi", 600]]);
  expect((await go(p, "transactions", "GET")).json.transactions.map((t: any) => [t.amount, t.lend.map((l: any) => l.amount).sort()])).toEqual([[300, [300, 301]]]); // Only the person's own share is spending.
  const page = (await go(p, "contacts/[id]", "GET", undefined, { id: ravi })).json;
  expect(page.contact).toMatchObject({ phone: "+919876543210", dueOn: "2027-01-05", balance: 600 });
  expect(page.entries).toHaveLength(3);
  await go(p, "transactions/[id]", "PATCH", { spentOn: "2026-12-01", note: "Lunch" }, { id: dinner.id });
  expect((await go(p, "contacts/[id]", "GET", undefined, { id: meera })).json.entries).toMatchObject([{ on: "2026-12-01", note: "Lunch", amount: 301 }]);
  await go(p, "transactions/[id]", "DELETE", undefined, { id: dinner.id });
  expect(await balances()).toEqual([["Meera", 0], ["Ravi", 300]]);
  // A friend paid the bill: the share is spending, and is owed to them.
  await go(p, "transactions", "POST", { categoryId: cat, amount: 250, spentOn: TODAY, lend: [{ contactId: meera, amount: -250 }] });
  expect(await balances()).toEqual([["Meera", -250], ["Ravi", 300]]);
  expect((await go(p, "transactions", "POST", { categoryId: cat, amount: 250, spentOn: TODAY, lend: [{ contactId: meera, amount: 0 }] })).status).toBe(400);
  expect((await go(p, "contacts", "POST", { name: "X", phone: "12ab" })).status).toBe(400);
  expect((await go(p, "me", "PATCH", { upi: "asha@okbank" })).json.user.upi).toBe("asha@okbank");
  expect((await go(p, "me", "PATCH", { upi: "" })).json.user.upi).toBeNull();
  expect((await go(p, "me", "PATCH", { upi: "not one" })).status).toBe(400);
});
