import { expect, test } from "vitest";
import { addMonths, advice, daysIn, evenOut, monthView, niceLimit, parseMoney, stateOf } from "@/lib/budget";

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
    months: ["2026-11", "2026-12"], income: [0, 0], paid: [],
    categories: [
      { id: "a", name: "A", archived: false, limits: [100, 100], spent: [50, 60] },
      { id: "b", name: "B", archived: true, limits: [40, 40], spent: [30, 0] },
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
  const cat = (name: string, spent: number[]) => ({ id: name, name, archived: false, limits: Array(4).fill(100000), spent });
  const s = { months, income: [0, 0, 0, 0], paid: [], categories: [cat("Food", [120000, 130000, 90000, 999999]), cat("Fun", [20000, 10000, 30000, 0]), cat("Rent", [100000, 100000, 100000, 0])] };
  const out = advice(s, "2026-12");
  expect(out.map((a) => [a.name, a.kind])).toEqual([["Food", "raise"], ["Fun", "lower"]]);
  expect(out[0]).toMatchObject({ over: 2, months: 3, average: 113333 });
  expect(advice(s, "2026-11")).toEqual([]);
});

test("evening out leaves everyone having paid the same, in few hand-overs", () => {
  expect(evenOut([{ id: "a", spent: 90000 }, { id: "b", spent: 30000 }], ["a", "b"])).toEqual([{ from: "b", to: "a", amount: 30000 }]);
  expect(evenOut([{ id: "a", spent: 5000 }], ["a"])).toEqual([]);
  expect(evenOut([], ["a", "b"])).toEqual([]);
  expect(evenOut([{ id: "gone", spent: 9999900 }], ["a", "b"])).toEqual([]); // Someone who left is not chased.
  let seed = 3;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 300; k++) {
    const ids = Array.from({ length: 2 + rnd(9) }, (_, i) => "p" + i);
    const paid = ids.filter(() => rnd(4)).map((id) => ({ id, spent: rnd(5_000_000) }));
    const moves = evenOut(paid, ids);
    const now = new Map(ids.map((id) => [id, paid.find((p) => p.id === id)?.spent ?? 0]));
    for (const m of moves) { now.set(m.from, now.get(m.from)! + m.amount); now.set(m.to, now.get(m.to)! - m.amount); }
    expect(Math.max(...now.values()) - Math.min(...now.values())).toBeLessThanOrEqual(100 * ids.length);
    expect(moves.length).toBeLessThan(ids.length);
  }
});
