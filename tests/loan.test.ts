import { randomUUID } from "node:crypto";
import { afterAll, expect, test, vi } from "vitest";
import * as auth from "@/app/api/v1/auth/[action]/route";
import * as accounts from "@/app/api/v1/accounts/route";
import * as categories from "@/app/api/v1/categories/route";
import * as loans from "@/app/api/v1/loans/route";
import * as loanRoute from "@/app/api/v1/loans/[id]/route";
import * as extras from "@/app/api/v1/loans/[id]/extras/route";
import * as extra from "@/app/api/v1/loans/[id]/extras/[extra]/route";
import * as repeats from "@/app/api/v1/repeats/route";
import * as run from "@/app/api/v1/repeats/run/route";
import * as transactions from "@/app/api/v1/transactions/route";
import { pool } from "@/lib/db";
import { outlook, owedOn, parseRate, schedule, span, type Loan, type Terms } from "@/lib/loan";

afterAll(() => pool().end());
const terms = (t: Partial<Terms> = {}): Terms => ({ asOf: "2026-12-29", balance: 100000000, rate: 1000, emi: 1321507, nextOn: "2027-01-05", extras: [], ...t });
const loan = (...t: Terms[]): Loan => ({ id: "l", name: "L", repeats: false, terms: t });

test("a ₹10 lakh loan at 10% over 10 years, against the standard EMI formula", () => {
  // EMI = P r (1+r)^n / ((1+r)^n - 1), which is ₹13,215.07 here, with ₹5,85,809 of interest in all.
  const r = 0.1 / 12, k = (1 + r) ** 120;
  expect(Math.round((100000000 * r * k) / (k - 1))).toBe(1321507);
  const all = schedule(terms())!;
  expect(all.length).toBe(120); // The paise left by a rounded EMI do not make another month.
  expect(Math.abs(all.reduce((s, p) => s + p.interest, 0) - (1321507.37 * 120 - 100000000))).toBeLessThan(200);
  expect(all[0]).toEqual({ on: "2027-01-05", paid: 1321507, interest: 833333, balance: 99511826 });
  // The balance half way, by the closed formula.
  const half = 100000000 * (1 + r) ** 60 - 1321507 * (((1 + r) ** 60 - 1) / r);
  expect(Math.abs(all[59]!.balance - half)).toBeLessThan(100);
});

test("money in is money out, for random loans", () => {
  let seed = 11;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 300; i++) {
    const balance = 1 + rnd(500000000), rate = rnd(3600);
    const t = terms({ balance, rate, emi: Math.ceil(balance * (rate / 120000)) + 1 + Math.ceil(balance / (1 + rnd(200))) });
    if (rnd(2)) t.extras = [{ id: "x", on: "2027-02-10", amount: 1 + rnd(balance) }];
    const all = schedule(t)!;
    // An extra payment larger than what was owed that day only pays what was owed.
    const extra = Math.min(t.extras[0]?.amount ?? 0, schedule({ ...t, extras: [] })![1]?.balance ?? 0);
    expect(balance + all.reduce((s, p) => s + p.interest - p.paid, 0) - extra).toBe(0);
    expect(all.every((p) => p.paid <= t.emi * 1.01 && p.balance >= 0)).toBe(true);
  }
});

test("a loan that never ends, one without interest, and month ends", () => {
  expect(schedule(terms({ emi: 833333 }))).toBeNull();
  expect(schedule(terms({ emi: 833334 }))).toBeNull(); // Would take centuries.
  expect(schedule(terms({ balance: 1000, rate: 0, emi: 300 }))!.map((p) => p.paid)).toEqual([300, 300, 300, 100]);
  expect(schedule(terms({ balance: 900, rate: 0, emi: 300, asOf: "2027-01-01", nextOn: "2027-01-31" }))!.map((p) => p.on)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
});

test("the balance on any day", () => {
  const l = loan(terms({ asOf: "2026-10-10", balance: 1000, rate: 0, emi: 100, nextOn: "2026-11-05", extras: [{ id: "a", on: "2026-11-05", amount: 50 }, { id: "b", on: "2026-11-20", amount: 200 }] }), terms({ asOf: "2026-12-20", balance: 400, rate: 0, emi: 200, nextOn: "2027-01-05" }));
  expect(["2026-10-09", "2026-10-10", "2026-11-04", "2026-11-05", "2026-11-20", "2026-12-05", "2026-12-19", "2026-12-20", "2027-01-05", "2027-02-05", "2030-01-01"].map((d) => owedOn(l, d)))
    .toEqual([null, 1000, 1000, 850, 650, 550, 550, 400, 200, 0, 0]);
});

test("paying early saves interest and time, and recording it gives what was promised", () => {
  const l = loan(terms()), day = "2026-12-29", now = outlook(l, day)!;
  const once = outlook(l, day, 10000000)!, monthly = outlook(l, day, 0, 200000)!, both = outlook(l, day, 10000000, 200000)!;
  expect(once.balance).toBe(90000000);
  for (const x of [once, monthly]) { expect(x.interest).toBeLessThan(now.interest); expect(x.left).toBeLessThan(now.left); expect(both.interest).toBeLessThan(x.interest); }
  // Closed form: n = -ln(1 - P r / E) / ln(1 + r).
  const n = (p: number, e: number) => Math.ceil(-Math.log(1 - (p * (0.1 / 12)) / e) / Math.log(1 + 0.1 / 12) - 0.01);
  expect(once.left).toBe(n(90000000, 1321507));
  expect(monthly.left).toBe(n(100000000, 1521507));
  expect(outlook(loan(terms({ extras: [{ id: "x", on: day, amount: 10000000 }] })), day)).toEqual(once);
  expect(outlook(l, day, 100000000)).toEqual({ balance: 0, left: 0, interest: 0, nextOn: null, endsOn: null });
  // Part way through, only later EMIs carry the extra.
  expect(outlook(l, "2027-06-10", 0, 200000)!.balance).toBe(owedOn(l, "2027-06-10"));
});

test("reading rates and saying spans", () => {
  expect(["8.5", "8.55%", "12", " 0 ", "100", "101", "-1", "8.555", "", "x"].map(parseRate)).toEqual([850, 855, 1200, 0, 10000, null, null, null, null, null]);
  expect([0, 1, 12, 14, 25].map(span)).toEqual(["0 months", "1 month", "1 year", "1 year 2 months", "2 years 1 month"]);
});

test("through the API: the EMI repeats, follows the loan, and net worth counts it", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T06:00:00Z") });
  try {
    const call = async (h: any, method: string, body?: unknown, params = {}, qs = "") => {
      const res: Response = await h(new Request(`http://localhost:3000/x${qs}`, { method, headers: token ? { authorization: `Bearer ${token}` } : { "x-forwarded-for": "10.9.9.9" }, body: body ? JSON.stringify(body) : undefined }), { params: Promise.resolve(params) });
      const text = await res.text();
      return { status: res.status, json: text ? JSON.parse(text) : null };
    };
    let token = "";
    token = (await call(auth.POST, "POST", { email: `l-${randomUUID()}@example.com`, password: "long enough pw", client: "mobile" }, { action: "signup" })).json.token;
    const cat = (await call(categories.POST, "POST", { name: "EMI", limit: 9, from: "2026-12" })).json.id;
    const body = { id: randomUUID(), name: "Car", balance: 100000, rate: 0, emi: 10000, nextOn: "2027-01-05", today: "2026-12-29", categoryId: cat };
    expect((await call(loans.POST, "POST", { ...body, nextOn: "2026-12-29" })).status).toBe(400);
    expect((await call(loans.POST, "POST", { ...body, rate: 2400, emi: 2000 })).status).toBe(400);
    expect((await call(loans.POST, "POST", { ...body, categoryId: randomUUID() })).status).toBe(400);
    for (let i = 0; i < 2; i++) expect((await call(loans.POST, "POST", body)).status).toBe(201); // A retry adds nothing.
    const list = async () => (await call(loans.GET, "GET")).json.loans as Loan[];
    const rep = async () => (await call(repeats.GET, "GET")).json.repeats[0];
    expect(await list()).toHaveLength(1);
    expect(await rep()).toMatchObject({ amount: 10000, startsOn: "2027-01-05", nextOn: "2027-01-05", times: 10, done: 0, note: "Car" });

    vi.setSystemTime(new Date("2027-02-10T06:00:00Z"));
    const today = "2027-02-10";
    const x = randomUUID();
    for (let i = 0; i < 2; i++) expect((await call(extras.POST, "POST", { id: x, amount: 35000, today }, { id: body.id })).status).toBe(204);
    expect(await rep()).toMatchObject({ times: 7, done: 2, nextOn: "2027-03-05" }); // 65,000 after January and February's: five more, the last one smaller.
    expect((await call(transactions.GET, "GET", undefined, {}, "?month=2027-02")).json.transactions).toHaveLength(1);
    expect((await call(extras.POST, "POST", { amount: 45001, today }, { id: body.id })).status).toBe(400);
    const worth = async () => (await call(accounts.GET, "GET", undefined, {}, `?month=2027-02&today=${today}`)).json;
    expect((await worth()).loans).toEqual([{ id: body.id, name: "Car", balance: 45000 }]);
    expect((await worth()).trend.slice(-4).map((t: any) => [t.owe, t.known])).toEqual([[0, 0], [100000, 1], [90000, 1], [45000, 1]]);
    expect((await call(extra.DELETE, "DELETE", undefined, { id: body.id, extra: x }, `?today=${today}`)).status).toBe(204);
    expect(await rep()).toMatchObject({ times: 10, done: 2 });

    // Renaming keeps the terms; a new EMI starts new ones and leaves the past alone.
    const same = { ...body, id: undefined, categoryId: null, balance: 80000, nextOn: "2027-03-05", today };
    expect((await call(loanRoute.PATCH, "PATCH", { ...same, name: "Blue car" }, { id: body.id })).status).toBe(204);
    expect((await list())[0]).toMatchObject({ name: "Blue car", terms: [{ balance: 100000 }] });
    expect((await call(loanRoute.PATCH, "PATCH", { ...same, emi: 30000 }, { id: body.id })).status).toBe(204);
    expect((await list())[0]!.terms).toHaveLength(2);
    expect(await rep()).toMatchObject({ amount: 30000, startsOn: "2027-03-05", nextOn: "2027-03-05", times: 3, done: 0 });
    expect((await worth()).trend.slice(-3).map((t: any) => t.owe)).toEqual([100000, 90000, 80000]);
    for (const day of ["2027-03-06", "2027-08-01"]) {
      vi.setSystemTime(new Date(`${day}T06:00:00Z`));
      await call(run.POST, "POST", { today: day });
    }
    expect((await rep()).nextOn).toBeNull(); // Paid off, so it stops by itself.
    expect((await call(transactions.GET, "GET", undefined, {}, "?month=2027-05")).json.transactions[0].amount).toBe(20000); // Only what was left.
    expect((await call(loanRoute.DELETE, "DELETE", undefined, { id: body.id })).status).toBe(204);
    expect((await call(repeats.GET, "GET")).json.repeats).toEqual([]);
    expect((await call(transactions.GET, "GET", undefined, {}, "?month=2027-03")).json.transactions).toHaveLength(1); // The record stays.
  } finally {
    vi.useRealTimers();
  }
});
