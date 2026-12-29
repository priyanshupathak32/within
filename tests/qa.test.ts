// Edge cases found by trying to break the app. Each one failed, or was at
// risk of failing, before it was written down here.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import * as auth from "@/app/api/v1/auth/[action]/route";
import * as categories from "@/app/api/v1/categories/route";
import * as category from "@/app/api/v1/categories/[id]/route";
import * as summary from "@/app/api/v1/summary/route";
import * as transactions from "@/app/api/v1/transactions/route";
import * as transaction from "@/app/api/v1/transactions/[id]/route";
import { parseMoney } from "@/lib/budget";
import { pool } from "@/lib/db";

let token = "";
async function call(h: any, method: string, path: string, body?: unknown, params: object = {}) {
  const res: Response = await h(
    new Request("http://localhost:3000" + path, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve(params) },
  );
  return { status: res.status, json: await res.json().catch(() => null) };
}
const add = async (name: string, limit = 5000) =>
  (await call(categories.POST, "POST", "/c", { name, limit, from: "2026-10" })).json.id as string;
const spend = (categoryId: string, o: object = {}) =>
  call(transactions.POST, "POST", "/t", { categoryId, amount: 100, spentOn: "2026-12-05", ...o });
const setLimit = (id: string, limit: number, from: string) => call(category.PATCH, "PATCH", "/c", { limit, from }, { id });
const listed = async (id: string) =>
  (await call(categories.GET, "GET", "/c?month=2026-12")).json.categories.find((c: any) => c.id === id);

beforeAll(async () => {
  const email = `qa-${randomUUID()}@example.com`;
  token = (await call(auth.POST, "POST", "/a", { email, password: "long enough pw", client: "mobile" }, { action: "signup" })).json.token;
});
afterAll(() => pool().end());

describe("money typed the European way", () => {
  test("a comma before one or two last digits is a decimal point", () => {
    expect(parseMoney("12,50")).toBe(1250);
    expect(parseMoney("12,5")).toBe(1250);
    expect(parseMoney("1,250")).toBe(125000);
    expect(parseMoney("1,25,000")).toBe(12500000);
    expect(parseMoney("1,250.75")).toBe(125075);
    expect(parseMoney("1.250,75")).toBe(125075);
    expect(parseMoney("₹ 250")).toBe(25000);
  });
});

describe("hostile input gets a 4xx, never a 500", () => {
  test("text", async () => {
    const id = await add("Input");
    for (const note of ["a\u0000b", "\ud800"]) expect((await spend(id, { note })).status).toBeLessThan(500);
    expect((await call(transactions.GET, "GET", "/t?q=%00")).status).toBeLessThan(500);
    expect((await call(categories.POST, "POST", "/c", { name: "x\u0000", limit: 1, from: "2026-12" })).status).toBe(400);
  });
  test("shapes", async () => {
    for (const body of ["[]", "null", "5", '"x"', "{", '{"amount":1e999}'])
      expect((await call(transactions.POST, "POST", "/t", body)).status).toBe(400);
    for (const q of ["cursor=abc", "cursor=" + Buffer.from('["2026-01-01","x","y"]').toString("base64url"), "month=2026-13", "category=1", "limit=-1", "limit=x"])
      expect((await call(transactions.GET, "GET", "/t?" + q)).status).toBeLessThan(500);
    for (const m of ["", "2026-00", "1999-01", "2026-1"]) expect((await call(summary.GET, "GET", "/s?month=" + m)).status).toBe(400);
  });
  test("markup and emoji are stored exactly as typed", async () => {
    const id = await add("Text");
    const note = `<script>alert(1)</script> "quoted" ☕️ चाय`;
    expect((await spend(id, { note })).json.transaction.note).toBe(note);
  });
  test("an address that cannot be an id is simply not found", async () => {
    expect((await call(transaction.DELETE, "DELETE", "/t", undefined, { id: "nope" })).status).toBe(404);
  });
});

describe("scheduled limit changes", () => {
  test("setting next month back to the current limit cancels the change", async () => {
    const id = await add("Schedule", 5000);
    await setLimit(id, 7000, "2027-01");
    expect((await listed(id)).next).toEqual({ month: "2027-01", limit: 7000 });
    await setLimit(id, 5000, "2027-01");
    expect((await listed(id)).next).toBeNull();
  });
  test("two saves at once both succeed", async () => {
    const id = await add("Race", 5000);
    const r = await Promise.all([6000, 7000, 8000, 9000].map((n) => setLimit(id, n, "2026-12")));
    expect(r.map((x) => x.status)).toEqual([204, 204, 204, 204]);
    expect([6000, 7000, 8000, 9000]).toContain((await listed(id)).limit);
  });
});

test("amounts at the maximum add up exactly", async () => {
  const id = await add("Huge", 100_000_000_000_000);
  for (let i = 0; i < 3; i++) expect((await spend(id, { amount: 99_999_999_999_999 })).status).toBe(201);
  const s = (await call(summary.GET, "GET", "/s?month=2026-12")).json;
  expect(s.categories.find((c: any) => c.id === id).spent[0]).toBe(299_999_999_999_997);
});
