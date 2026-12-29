// Pure budget logic, shared by server, browser and (later) the mobile app.

// All of these have two decimals, so switching currency never rescales amounts.
export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "CHF", "NZD", "SGD", "ZAR"] as const;

export type SummaryCategory = {
  id: string;
  name: string;
  archived: boolean;
  /** Same order as Summary.months. */
  limits: number[];
  spent: number[];
};
export type Summary = { months: string[]; categories: SummaryCategory[] };

export type Line = { id: string; name: string; limit: number; spent: number; left: number; state: "ok" | "near" | "over" };

export const stateOf = (spent: number, limit: number): Line["state"] =>
  spent > limit ? "over" : limit > 0 && spent >= limit * 0.85 ? "near" : "ok";

/** One month's categories and totals. Archived categories count only where money was spent. */
export function monthView(s: Summary, i = s.months.length - 1) {
  const lines: Line[] = s.categories
    .filter((c) => !c.archived || c.spent[i]! > 0)
    .map((c) => {
      const limit = c.limits[i]!, spent = c.spent[i]!;
      return { id: c.id, name: c.name, limit, spent, left: limit - spent, state: stateOf(spent, limit) };
    });
  const limit = lines.reduce((t, l) => t + l.limit, 0);
  const spent = lines.reduce((t, l) => t + l.spent, 0);
  return { lines, limit, spent, left: limit - spent };
}

/** Rounds up to a number a person would pick: 6,430.00 becomes 6,500.00. */
export function niceLimit(minor: number) {
  const units = minor / 100;
  if (units <= 0) return 0;
  const step = Math.max(1, 10 ** Math.floor(Math.log10(units)) / 20);
  return Math.round(Math.ceil(units / step - 1e-9) * step) * 100;
}

export type Advice = { id: string; name: string; kind: "raise" | "lower"; over: number; months: number; average: number; limit: number; suggested: number };

/**
 * Compares finished months with today's limit. Needs three months of
 * spending first: less than that is noise, not a pattern.
 */
export function advice(s: Summary, currentMonth: string): Advice[] {
  const used = s.months
    .map((m, i) => i)
    .filter((i) => s.months[i]! < currentMonth && s.categories.some((c) => c.spent[i]! > 0));
  if (used.length < 3) return [];
  const last = s.months.length - 1;
  return s.categories
    .filter((c) => !c.archived)
    .flatMap((c): Advice[] => {
      const limit = c.limits[last]!;
      const average = Math.round(used.reduce((t, i) => t + c.spent[i]!, 0) / used.length);
      const over = used.filter((i) => c.spent[i]! > c.limits[i]!).length;
      const peak = Math.max(...used.map((i) => c.spent[i]!));
      const base = { id: c.id, name: c.name, over, months: used.length, average, limit };
      if (over * 2 >= used.length && average > limit) return [{ ...base, kind: "raise", suggested: niceLimit(average) }];
      if (over === 0 && peak > 0 && niceLimit(peak) <= limit * 0.7) return [{ ...base, kind: "lower", suggested: niceLimit(peak) }];
      return [];
    });
}

// Months are "YYYY-MM" strings ---------------------------------------------

export function addMonths(m: string, n: number) {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  const t = y * 12 + mo - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
export const daysIn = (m: string) => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();

/** The viewer's own calendar date, not UTC's. */
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Money ---------------------------------------------------------------------

/**
 * "1,250.5" → 125050. Null when it is not an amount. Many keyboards type a
 * comma for the decimal point, so "12,50" is 12.50: digit grouping never
 * leaves just one or two digits after the last comma.
 */
export function parseMoney(text: string): number | null {
  let t = text.replace(/[\s₹$€£]/g, "");
  if (/^(\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  t = t.replace(/,/g, "");
  if (!/^\d{1,12}(\.\d{0,2})?$|^\.\d{1,2}$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  return Number(whole || 0) * 100 + Number(frac.padEnd(2, "0"));
}
export const plainMoney = (minor: number) => (minor % 100 ? (minor / 100).toFixed(2) : String(minor / 100));
