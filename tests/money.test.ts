import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import * as accounts from "@/app/api/v1/accounts/route";
import * as account from "@/app/api/v1/accounts/[id]/route";
import * as auth from "@/app/api/v1/auth/[action]/route";
import * as categories from "@/app/api/v1/categories/route";
import * as category from "@/app/api/v1/categories/[id]/route";
import * as exporter from "@/app/api/v1/export/route";
import * as goals from "@/app/api/v1/goals/route";
import * as goal from "@/app/api/v1/goals/[id]/route";
import * as me from "@/app/api/v1/me/route";
import * as repeats from "@/app/api/v1/repeats/route";
import * as repeat from "@/app/api/v1/repeats/[id]/route";
import * as runner from "@/app/api/v1/repeats/run/route";
import * as suggestions from "@/app/api/v1/suggestions/route";
import * as summary from "@/app/api/v1/summary/route";
import * as transactions from "@/app/api/v1/transactions/route";
import * as transaction from "@/app/api/v1/transactions/[id]/route";
import * as importer from "@/app/api/v1/transactions/import/route";
import { dueIn, monthlyToGoal, occurrence, type Repeat } from "@/lib/budget";
import { pool } from "@/lib/db";
import { guesser } from "@/lib/guess";
import { readAmount, readDate, readStatement } from "@/lib/statement";

const PW = "long enough pw";
type User = { id: string; token: string; cat: string };
const call = (u: User | null) => async (h: any, method: string, path: string, body?: unknown, params: object = {}) => {
  const res: Response = await h(
    new Request("http://localhost:3000" + path, { method, headers: u ? { authorization: `Bearer ${u.token}` } : {}, body: body === undefined ? undefined : JSON.stringify(body) }),
    { params: Promise.resolve(params) },
  );
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
};
async function user(): Promise<User> {
  const r = await call(null)(auth.POST, "POST", "/a", { email: `m-${randomUUID()}@example.com`, password: PW, client: "mobile" }, { action: "signup" });
  const u = { id: r.json.user.id, token: r.json.token, cat: "" };
  u.cat = (await call(u)(categories.POST, "POST", "/c", { name: "Rent", limit: 100000, from: "2026-01" })).json.id;
  return u;
}
const list = async (u: User, qs = "limit=200") => (await call(u)(transactions.GET, "GET", "/t?" + qs)).json.transactions as any[];
const addRepeat = (u: User, o: object = {}) =>
  call(u)(repeats.POST, "POST", "/r", { categoryId: u.cat, amount: 5000, note: "Rent", every: "month", startsOn: "2026-01-31", today: "2026-01-01", ...o });
const run = (u: User, today: string) => call(u)(runner.POST, "POST", "/r", { today });

let a: User, b: User;
beforeAll(async () => { a = await user(); b = await user(); });
afterAll(() => pool().end());

describe("income", () => {
  test("is listed, summed apart from spending, edited and exported", async () => {
    const u = await user();
    const add = (o: object) => call(u)(transactions.POST, "POST", "/t", { categoryId: null, amount: 6000000, spentOn: "2026-12-01", note: "Salary", ...o });
    const t = (await add({})).json.transaction;
    await add({ categoryId: u.cat, amount: 100, note: "x" });
    const s = (await call(u)(summary.GET, "GET", "/s?month=2026-12&months=2")).json;
    expect(s.income).toEqual([0, 6000000]);
    expect(s.categories[0].spent).toEqual([0, 100]);
    expect(await list(u, "category=income")).toHaveLength(1);
    expect((await call(u)(exporter.GET, "GET", "/e")).text).toContain('2026-12-01,"Income",60000.00');
    // Leaving the category out keeps it; null and an id both change it.
    const patch = async (body: object) => (await call(u)(transaction.PATCH, "PATCH", "/t", body, { id: t.id })).json.transaction.categoryId;
    expect(await patch({ note: "Pay" })).toBeNull();
    expect(await patch({ categoryId: u.cat })).toBe(u.cat);
    expect(await patch({ amount: 5 })).toBe(u.cat);
    expect(await patch({ categoryId: null })).toBeNull();
    expect((await call(u)(transactions.POST, "POST", "/t", { amount: 5, spentOn: "2026-12-01" })).status).toBe(400);
  });
});

describe("repeating payments", () => {
  test("dates keep to the month's end and count leap years", () => {
    expect([0, 1, 2, 3].map((n) => occurrence("2027-10-31", "month", n))).toEqual(["2027-10-31", "2027-11-30", "2027-12-31", "2028-01-31"]);
    expect([0, 1, 4].map((n) => occurrence("2028-02-29", "year", n))).toEqual(["2028-02-29", "2029-02-28", "2032-02-29"]);
    expect(occurrence("2026-12-29", "week", 1)).toBe("2027-01-05");
  });
  test("each payment is recorded once, even when two devices open together", async () => {
    const u = await user();
    await addRepeat(u);
    const made = await Promise.all([1, 2, 3, 4].map(() => run(u, "2026-04-15")));
    expect(made.map((r) => r.json.recorded).sort()).toEqual([0, 0, 0, 3]);
    expect((await list(u)).map((t) => t.spentOn)).toEqual(["2026-03-31", "2026-02-28", "2026-01-31"]);
    expect((await run(u, "2026-04-15")).json.recorded).toBe(0);
  });
  test("a deleted payment does not come back, and stopping keeps history", async () => {
    const u = await user();
    await addRepeat(u, { today: "2026-02-28" });
    const [t] = await list(u);
    await call(u)(transaction.DELETE, "DELETE", "/t", undefined, { id: t.id });
    await run(u, "2026-02-28");
    expect(await list(u)).toHaveLength(1);
    const r = (await call(u)(repeats.GET, "GET", "/r")).json.repeats[0];
    expect((await call(u)(repeat.DELETE, "DELETE", "/r", undefined, { id: r.id })).status).toBe(204);
    expect((await list(u))[0].repeatId).toBeNull();
  });
  test("stops after the number of payments given", async () => {
    const u = await user();
    await addRepeat(u, { times: 2 });
    await run(u, "2026-12-01");
    expect(await list(u)).toHaveLength(2);
    expect((await call(u)(repeats.GET, "GET", "/r")).json.repeats[0].nextOn).toBeNull();
  });
  test("a retried save makes one, and a wrong clock cannot record years ahead", async () => {
    const u = await user();
    const id = randomUUID();
    await addRepeat(u, { id });
    await addRepeat(u, { id });
    expect((await call(u)(repeats.GET, "GET", "/r")).json.repeats).toHaveLength(1);
    await run(u, "2090-01-01");
    const newest = (await list(u))[0].spentOn;
    expect(newest <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)).toBe(true);
  });
  test("changing the amount leaves recorded payments alone", async () => {
    const u = await user();
    await addRepeat(u, { today: "2026-01-31" });
    const r = (await call(u)(repeats.GET, "GET", "/r")).json.repeats[0];
    await call(u)(repeat.PATCH, "PATCH", "/r", { amount: 7000 }, { id: r.id });
    await run(u, "2026-02-28");
    expect((await list(u)).map((t) => t.amount)).toEqual([7000, 5000]);
  });
  test("a category in use by one cannot be removed from under it", async () => {
    const u = await user();
    await addRepeat(u);
    expect((await call(u)(category.DELETE, "DELETE", "/c", undefined, { id: u.cat })).status).toBe(409);
  });
  test("what is still to come this month", () => {
    const base = { id: "r", categoryId: null, amount: 1, note: "", times: null, nextOn: null };
    const weekly: Repeat = { ...base, every: "week", startsOn: "2026-12-01", done: 3 };
    expect(dueIn([weekly], "2026-12").map((d) => d.on)).toEqual(["2026-12-22", "2026-12-29"]);
    expect(dueIn([{ ...weekly, times: 4 }], "2026-12").map((d) => d.on)).toEqual(["2026-12-22"]);
    expect(dueIn([{ ...weekly, every: "month", done: 0, startsOn: "2027-01-05" }], "2026-12")).toEqual([]);
  });
});

describe("goals", () => {
  test("money goes in and out but never below zero", async () => {
    const id = (await call(a)(goals.POST, "POST", "/g", { name: "Trip", target: 5000000, dueOn: "2027-06-30" })).json.id;
    const move = (amount: number, take = false) => call(a)(goal.POST, "POST", "/g", { amount, take }, { id });
    await move(1000);
    const r = await Promise.all([move(600, true), move(600, true)]);
    expect(r.map((x) => x.status).sort()).toEqual([204, 400]);
    expect((await call(a)(goals.GET, "GET", "/g")).json.goals[0]).toMatchObject({ saved: 400, dueOn: "2027-06-30" });
  });
  test("monthly amount counts this month and the last", () => {
    expect(monthlyToGoal(600000, "2027-01-15", "2027-06-30")).toBe(100000);
    expect(monthlyToGoal(100, "2027-08-01", "2027-06-30")).toBe(100);
  });
});

test("net worth uses the balance in force at each month's end", async () => {
  const add = async (name: string, kind: string, balance: number, on: string) => (await call(a)(accounts.POST, "POST", "/x", { name, kind, balance, on })).json.id;
  const bank = await add("Bank", "own", 10000, "2026-10-15");
  await add("Card", "owe", 3000, "2026-12-01");
  await call(a)(account.PATCH, "PATCH", "/x", { balance: 20000, on: "2026-12-05" }, { id: bank });
  await call(a)(account.PATCH, "PATCH", "/x", { balance: 25000, on: "2026-12-05" }, { id: bank });
  const r = (await call(a)(accounts.GET, "GET", "/x?month=2026-12")).json;
  expect(r.accounts.map((x: any) => x.balance)).toEqual([25000, 3000]);
  expect(r.trend.slice(-4).map((t: any) => [t.month, t.own, t.owe, t.known])).toEqual([
    ["2026-09", 0, 0, 0], ["2026-10", 10000, 0, 1], ["2026-11", 10000, 0, 1], ["2026-12", 25000, 3000, 2]]);
});

describe("isolation of the new data", () => {
  test("another user sees and changes none of it", async () => {
    await addRepeat(a);
    const ids = {
      repeat: (await call(a)(repeats.GET, "GET", "/r")).json.repeats[0].id,
      goal: (await call(a)(goals.GET, "GET", "/g")).json.goals[0].id,
      account: (await call(a)(accounts.GET, "GET", "/x?month=2026-12")).json.accounts[0].id,
    };
    const as = call(b);
    expect((await as(repeats.GET, "GET", "/r")).json.repeats).toEqual([]);
    expect((await as(goals.GET, "GET", "/g")).json.goals).toEqual([]);
    expect((await as(accounts.GET, "GET", "/x?month=2026-12")).json.accounts).toEqual([]);
    expect((await as(suggestions.GET, "GET", "/n")).json.notes).toEqual([]);
    expect((await as(repeat.DELETE, "DELETE", "/r", undefined, { id: ids.repeat })).status).toBe(404);
    expect((await as(repeat.PATCH, "PATCH", "/r", { amount: 1 }, { id: ids.repeat })).status).toBe(404);
    expect((await as(goal.POST, "POST", "/g", { amount: 1 }, { id: ids.goal })).status).toBe(404);
    expect((await as(goal.DELETE, "DELETE", "/g", undefined, { id: ids.goal })).status).toBe(404);
    expect((await as(account.PATCH, "PATCH", "/x", { balance: 1, on: "2026-12-01" }, { id: ids.account })).status).toBe(404);
    expect((await as(account.DELETE, "DELETE", "/x", undefined, { id: ids.account })).status).toBe(404);
    expect((await as(repeats.POST, "POST", "/r", { categoryId: a.cat, amount: 1, every: "week", startsOn: "2026-01-01", today: "2026-01-01" })).status).toBe(400);
  });
  test("every table with a user_id has row security, except the account tables", async () => {
    const { rows } = await pool().query(
      `select c.relname, c.relrowsecurity as on from pg_class c join pg_attribute t on t.attrelid = c.oid and t.attname = 'user_id'
        where c.relkind = 'r' and c.relnamespace = current_schema()::regnamespace`);
    expect(rows.filter((r) => !r.on).map((r) => r.relname).sort()).toEqual(["email_tokens", "sessions"]);
  });
  test("deleting the account erases all of it", async () => {
    expect((await call(a)(me.DELETE, "DELETE", "/me", { currentPassword: PW })).status).toBe(204);
    for (const t of ["repeats", "goals", "goal_entries", "accounts", "balances", "transactions", "categories"])
      expect((await pool().query(`select from ${t} where user_id = $1`, [a.id])).rowCount, t).toBe(0);
  });
});

test("300 random actions: every total matches an independent count", async () => {
  const u = await user();
  const cats = [u.cat, (await call(u)(categories.POST, "POST", "/c", { name: "Fun", limit: 1, from: "2026-01" })).json.id];
  const model = new Map<string, { categoryId: string | null; amount: number; spentOn: string }>();
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const make = () => ({ categoryId: [null, ...cats][rnd(3)]!, amount: 1 + rnd(99999), spentOn: `2026-0${1 + rnd(6)}-${String(1 + rnd(28)).padStart(2, "0")}` });
  for (let i = 0; i < 200; i++) {
    const ids = [...model.keys()], id = ids[rnd(ids.length || 1)], act = rnd(4);
    if (act < 2 || !id) {
      const t = make();
      model.set((await call(u)(transactions.POST, "POST", "/t", t)).json.transaction.id, t);
    } else if (act === 2) {
      const t = make();
      expect((await call(u)(transaction.PATCH, "PATCH", "/t", t, { id })).status).toBe(200);
      model.set(id, t);
    } else {
      expect((await call(u)(transaction.DELETE, "DELETE", "/t", undefined, { id })).status).toBe(204);
      model.delete(id);
    }
  }
  const batch = Array.from({ length: 100 }, (_, i) => ({ ...make(), note: `b${i}` }));
  await call(u)(importer.POST, "POST", "/i", { items: batch });
  const all = [...model.values(), ...batch];
  const s = (await call(u)(summary.GET, "GET", "/s?month=2026-06&months=6")).json;
  const sum = (c: string | null, m: string) => all.filter((t) => t.categoryId === c && t.spentOn.startsWith(m)).reduce((n, t) => n + t.amount, 0);
  expect(s.income).toEqual(s.months.map((m: string) => sum(null, m)));
  for (const c of s.categories) expect(c.spent).toEqual(s.months.map((m: string) => sum(c.id, m)));
});

describe("import", () => {
  test("the same file twice adds nothing new, but twins in one file both count", async () => {
    const u = await user();
    const items = [
      { categoryId: u.cat, amount: 2000, spentOn: "2026-12-01", note: "Metro" },
      { categoryId: u.cat, amount: 2000, spentOn: "2026-12-01", note: "Metro" },
      { categoryId: null, amount: 2000, spentOn: "2026-12-01", note: "Metro" },
    ];
    const go = async (list: object[]) => (await call(u)(importer.POST, "POST", "/i", { items: list })).json;
    expect(await go(items)).toEqual({ added: 3, skipped: 0 });
    expect(await go(items)).toEqual({ added: 0, skipped: 3 });
    expect(await go([...items, items[0]!])).toEqual({ added: 1, skipped: 3 });
  });
  test("one bad row stops the whole import, and 2,000 rows go in at once", async () => {
    const u = await user();
    const good = { categoryId: u.cat, amount: 5, spentOn: "2026-12-01", note: "n" };
    expect((await call(u)(importer.POST, "POST", "/i", { items: [good, { ...good, categoryId: b.cat }] })).status).toBe(400);
    expect(await list(u)).toHaveLength(0);
    const many = Array.from({ length: 2000 }, (_, i) => ({ ...good, note: "UPI payment to a shop with a longish name " + i }));
    expect((await call(u)(importer.POST, "POST", "/i", { items: many })).json.added).toBe(2000);
  });
});

describe("reading statements", () => {
  test("Indian bank, separate columns, details above the header", () => {
    const s = readStatement(`Account No,XXXX1234\nName,A B\n\nTxn Date,Narration,Ref No.,Withdrawal Amt.,Deposit Amt.,Closing Balance\n01/12/26,"UPI-SWIGGY, BANGALORE",1,"1,250.50",,"9,000.00"\n25/12/26,SALARY,2,,"60,000.00","69,000.00"\n,Closing,,,,`);
    expect(s.rows).toEqual([
      { spentOn: "2026-12-01", note: "UPI-SWIGGY, BANGALORE", amount: 125050, income: false, category: "" },
      { spentOn: "2026-12-25", note: "SALARY", amount: 6000000, income: true, category: "" },
    ]);
  });
  test("one amount column: signed, marked DR or CR, or with a type", () => {
    const kinds = (csv: string) => readStatement(csv).rows.map((r) => [r.amount, r.income]);
    expect(kinds("Date;Description;Amount\n2026-12-01;Shop;-12,50\n2026-12-02;Pay;1.000,00")).toEqual([[1250, false], [100000, true]]);
    expect(kinds("Date,Details,Amount\n01-Dec-2026,Shop,250.00 Dr\n02-Dec-2026,Refund,50.00 Cr")).toEqual([[25000, false], [5000, true]]);
    expect(kinds("Date,Description,Amount,Dr/Cr\n1 Dec 2026,Shop,250,DR\n2 Dec 2026,Pay,50,CR")).toEqual([[25000, false], [5000, true]]);
    expect(kinds("Date,Description,Amount\n1 Dec 2026,Shop,250")).toEqual([[25000, false]]);
  });
  test("our own export reads back in", () => {
    const s = readStatement(`\ufeffDate,Category,Amount,Currency,Note\r\n2026-12-01,"Food",123.45,INR,"'=x ""y"""\r\n2026-12-02,"Income",9.00,INR,""\r\n`);
    expect(s.rows[0]).toEqual({ spentOn: "2026-12-01", note: '=x "y"', amount: 12345, income: false, category: "Food" });
    expect(s.rows[1]!.income).toBe(true);
  });
  test("day or month first is settled by the file, then by the reader", () => {
    const first = (csv: string, us = false) => readStatement(csv, us).rows[0]!.spentOn;
    expect(first("Date,Name,Amount\n05/12/2026,a,1")).toBe("2026-12-05");
    expect(first("Date,Name,Amount\n05/12/2026,a,1", true)).toBe("2026-05-12");
    expect(first("Date,Name,Amount\n05/12/2026,a,1\n05/28/2026,b,1")).toBe("2026-05-12");
    expect(readDate("31/02/2026", true)).toBeNull();
    expect(readDate("2026-12-05 14:22:01", true)).toBe("2026-12-05");
  });
  test("odd amounts and files that are not statements", () => {
    expect(readAmount("(1,234.56)")).toEqual({ value: -123456, mark: null });
    expect(readAmount("Rs. 1,234.56")?.value).toBe(123456);
    expect(readAmount("-")).toBeNull();
    expect(() => readStatement("hello\nworld")).toThrow(/no row naming a date/);
    expect(() => readStatement("Date,Amount\n,")).toThrow(/No payments/);
    expect(readStatement("Date,Name,Amount\n01/12/2026,a,5\n02/12/2026,b,n/a").unread).toBe(1);
  });
});

test("guesses learn from history first, then from well-known shops", () => {
  const cats = [{ id: "g", name: "Groceries" }, { id: "e", name: "Eating out" }, { id: "t", name: "Transport" }];
  const guess = guesser([{ note: "team lunch", categoryId: "e" }, { note: "swiggy instamart", categoryId: "g" }, { note: "old", categoryId: "gone" }], cats);
  expect(guess("Team lunch")).toBe("e");
  expect(guess("UPI-SWIGGY INSTAMART-99")).toBe("g");
  expect(guess("Uber trip")).toBe("t");
  expect(guess("zomato order")).toBe("e");
  expect(guess("old")).toBeNull();
  expect(guess("")).toBeNull();
});
