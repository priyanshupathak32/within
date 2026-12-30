import { expect, test } from "vitest";
import { addMonths, advice, carriedInto, daysIn, monthView, niceLimit, owed, parseMoney, splitBetween, stateOf } from "@/lib/budget";

test("money is parsed exactly", () => {
  expect(parseMoney("1,25,000.50")).toBe(12500050);
  expect(parseMoney("0.29")).toBe(29);
  expect(parseMoney("19.9")).toBe(1990);
  expect(parseMoney(".5")).toBe(50);
  for (const bad of ["", ".", "-5", "1.234", "abc", "1e5"]) expect(parseMoney(bad)).toBeNull();
});

test("months roll over years", () => {
  expect(addMonths("2026-12", 1)).toBe("2027-01");
  expect(addMonths("2026-01", -1)).toBe("2025-12");
  expect(daysIn("2028-02")).toBe(29);
});

test("exactly on the limit is not over it", () => {
  expect(stateOf(100, 100)).toBe("near");
  expect(stateOf(101, 100)).toBe("over");
  expect(stateOf(84, 100)).toBe("ok");
  expect(stateOf(1, 0)).toBe("over");
  expect(stateOf(0, 0)).toBe("ok");
});

test("archived categories count only in months they were used", () => {
  const s = {
    months: ["2026-11", "2026-12"], income: [0, 0], paid: [], settled: [],
    categories: [
      { id: "a", name: "A", archived: false, limits: [100, 100], carried: [0, 0, 0, 0], spent: [50, 60] },
      { id: "b", name: "B", archived: true, limits: [40, 40], carried: [0, 0, 0, 0], spent: [30, 0] },
    ],
  };
  expect(monthView(s, 0)).toMatchObject({ limit: 140, spent: 80 });
  expect(monthView(s, 1)).toMatchObject({ limit: 100, spent: 60, left: 40 });
});

test("suggested limits are round numbers at or above the spend", () => {
  expect(niceLimit(643000)).toBe(645000);
  expect(niceLimit(600000)).toBe(600000);
  expect(niceLimit(1234500)).toBe(1250000);
});

test("advice waits for three finished months", () => {
  const months = ["2026-09", "2026-10", "2026-11", "2026-12"];
  const cat = (name: string, spent: number[]) => ({ id: name, name, archived: false, limits: Array(4).fill(100000), carried: [0, 0, 0, 0], spent });
  const s = { months, income: [0, 0, 0, 0], paid: [], settled: [], categories: [cat("Food", [120000, 130000, 90000, 999999]), cat("Fun", [20000, 10000, 30000, 0]), cat("Rent", [100000, 100000, 100000, 0])] };
  const out = advice(s, "2026-12");
  expect(out.map((a) => [a.name, a.kind])).toEqual([["Food", "raise"], ["Fun", "lower"]]);
  expect(out[0]).toMatchObject({ over: 2, months: 3, average: 113333 });
  expect(advice(s, "2026-11")).toEqual([]);
});

const oneMonth = (paid: { id: string; spent: number }[], splits: any[] = [], settled: any[] = []) => ({ months: ["2026-12"], categories: [], income: [0], paid: [paid], splits: splits.map((x) => ({ month: "2026-12", ...x })), settled });
const members = (...ids: string[]) => ids.map((id) => ({ id, role: "member", joined: "2026-01" }));

test("evening out leaves everyone having paid the same, in few hand-overs", () => {
  expect(owed(oneMonth([{ id: "a", spent: 90000 }, { id: "b", spent: 30000 }]), 0, members("a", "b"))).toEqual([{ from: "b", to: "a", amount: 30000 }]);
  expect(owed(oneMonth([{ id: "a", spent: 5000 }]), 0, members("a"))).toEqual([]);
  expect(owed(oneMonth([]), 0, members("a", "b"))).toEqual([]);
  expect(owed(oneMonth([{ id: "gone", spent: 9999900 }]), 0, members("a", "b"))).toEqual([]); // Someone who left is not chased.
});

test("shares set by hand are followed, and random mixes always settle to the paisa", () => {
  // a paid 900 for b alone, and 600 for everyone.
  expect(owed(oneMonth([{ id: "a", spent: 150000 }], [{ payer: "a", person: "b", amount: 90000 }]), 0, members("a", "b", "c"))).toEqual([{ from: "b", to: "a", amount: 110000 }, { from: "c", to: "a", amount: 20000 }]);
  // Someone named by hand after joining late owes that, but no part of the rest.
  const late = [...members("a"), { id: "b", role: "member", joined: "2027-01" }];
  expect(owed(oneMonth([{ id: "a", spent: 100000 }], [{ payer: "a", person: "b", amount: 40000 }]), 0, late)).toEqual([{ from: "b", to: "a", amount: 40000 }]);
  // The share of someone who left stays with the one who paid.
  expect(owed(oneMonth([{ id: "a", spent: 100000 }], [{ payer: "a", person: "gone", amount: 100000 }]), 0, members("a", "b"))).toEqual([]);
  let seed = 5;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 400; k++) {
    const ids = Array.from({ length: 2 + rnd(6) }, (_, i) => "p" + i);
    const due = new Map(ids.map((id) => [id, 0])), paid = new Map(ids.map((id) => [id, 0])), splits: any[] = [];
    let equal = 0;
    for (let e = 0; e < 1 + rnd(12); e++) {
      const payer = ids[rnd(ids.length)]!, amount = 1 + rnd(500000);
      paid.set(payer, paid.get(payer)! + amount);
      if (rnd(2)) { equal += amount; continue; }
      const some = ids.filter(() => rnd(2)), who = some.length ? some : [payer];
      for (const [person, n] of Object.entries(splitBetween(amount, who, {})!)) { due.set(person, due.get(person)! + n); splits.push({ payer, person, amount: n }); }
    }
    for (const m of owed(oneMonth([...paid].map(([id, spent]) => ({ id, spent })), splits), 0, members(...ids))) { paid.set(m.from, paid.get(m.from)! + m.amount); paid.set(m.to, paid.get(m.to)! - m.amount); }
    for (const id of ids) expect(Math.abs(paid.get(id)! - due.get(id)! - equal / ids.length)).toBeLessThanOrEqual(100 * ids.length);
  }
});

test("splitting one expense", () => {
  expect(splitBetween(100000, ["a", "b", "c"], {})).toEqual({ a: 33334, b: 33333, c: 33333 });
  expect(splitBetween(90000, ["a", "b", "c"], { a: 50000 })).toEqual({ a: 50000, b: 20000, c: 20000 });
  expect(splitBetween(90000, ["a", "b"], { a: 50000, b: 40000 })).toEqual({ a: 50000, b: 40000 });
  expect(splitBetween(90000, ["a", "b"], { a: 50000, b: 50000 })).toBeNull();
  expect(splitBetween(90000, ["a", "b"], { a: 95000 })).toBeNull();
  expect(splitBetween(90000, ["a"], { a: null })).toBeNull();
  expect(splitBetween(90000, [], {})).toBeNull();
});

test("carrying: unspent moves on, overspending never does", () => {
  const months = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"];
  const spent: Record<string, number> = { "2026-09": 60, "2026-10": 100, "2026-11": 500, "2026-12": 30 };
  const row = (from: string, amount: number, carry: boolean) => ({ from, amount, carry });
  const into = (rows: ReturnType<typeof row>[]) => carriedInto(rows, (m) => spent[m] ?? 0, months);
  expect(into([row("2026-09", 100, true)])).toEqual([0, 0, 40, 40, 0, 70]);
  // On from November only, then off from December: October's leftover stays put, and November had none.
  expect(into([row("2026-01", 100, false), row("2026-12", 100, true)])).toEqual([0, 0, 0, 0, 0, 70]);
  expect(into([row("2026-09", 100, true), row("2026-10", 100, false)])).toEqual([0, 0, 40, 0, 0, 0]);
  // A new amount applies from its own month.
  expect(into([row("2026-09", 100, true), row("2026-12", 1000, true)])).toEqual([0, 0, 40, 40, 0, 970]);
  expect(into([row("2026-09", 100, false)])).toEqual([0, 0, 0, 0, 0, 0]);
});

test("what is owed counts only people who were there, and what was paid back", () => {
  const s = {
    months: ["2026-11", "2026-12"], categories: [], income: [0, 0],
    paid: [[{ id: "a", spent: 9000 }], [{ id: "a", spent: 9000 }]],
    settled: [] as { id: string; month: string; from: string; to: string; amount: number }[],
  };
  const people = [{ id: "a", role: "owner", joined: "2026-10" }, { id: "b", role: "member", joined: "2026-12" }, { id: "gone", role: null, joined: null }];
  expect(owed(s, 0, people)).toEqual([]); // b joined in December.
  expect(owed(s, 1, people)).toEqual([{ from: "b", to: "a", amount: 4500 }]);
  s.settled = [{ id: "1", month: "2026-12", from: "b", to: "a", amount: 4500 }];
  expect(owed(s, 1, people)).toEqual([]);
  s.paid[1] = [{ id: "a", spent: 11000 }]; // Another purchase after settling: only the rest is owed.
  expect(owed(s, 1, people)).toEqual([{ from: "b", to: "a", amount: 1000 }]);
  s.paid[1] = [{ id: "a", spent: 5000 }]; // One was a mistake and got deleted: some comes back.
  expect(owed(s, 1, people)).toEqual([{ from: "a", to: "b", amount: 2000 }]);
});
