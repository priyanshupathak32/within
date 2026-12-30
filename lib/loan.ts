import { occurrence } from "./budget";

// Loans on a monthly reducing balance, the usual kind in India: each month's
// interest is a twelfth of the yearly rate on what is still owed.

export type Extra = { id: string; on: string; amount: number };
/** `rate` is in hundredths of a percent a year: 8.5% is 850. */
export type Terms = { asOf: string; balance: number; rate: number; emi: number; nextOn: string; extras: Extra[] };
/** `terms` is in date order; the last one applies now. */
export type Loan = { id: string; name: string; repeats: boolean; terms: Terms[] };
export type Payment = { on: string; paid: number; interest: number; balance: number };

const MOST = 600; // Fifty years.
export const interestFor = (balance: number, rate: number) => Math.round((balance * rate) / 120_000);

/**
 * Every payment until nothing is owed, taking each to be made on its date.
 * `more` is added to every payment after `from`. Null when it would never end.
 */
export function schedule(t: Terms, more = 0, from = ""): Payment[] | null {
  const out: Payment[] = [];
  const extras = [...t.extras].sort((a, b) => (a.on < b.on ? -1 : 1));
  let owed = t.balance, used = 0;
  for (let n = 0; ; n++) {
    const on = occurrence(t.nextOn, "month", n);
    for (; extras[used] && extras[used]!.on < on; used++) owed -= extras[used]!.amount;
    if (owed <= 0) return out;
    if (n >= MOST) return null;
    const interest = interestFor(owed, t.rate);
    const due = owed + interest;
    let paid = Math.min(t.emi + (on > from ? more : 0), due);
    if (paid <= interest) return null;
    if (due - paid <= t.emi / 100) paid = due; // Lenders put the last few rupees into the final EMI, not another month.
    owed += interest - paid;
    out.push({ on, paid, interest, balance: owed });
  }
}

/** What is owed at the end of a day. Null before the loan was added. */
export function owedOn(loan: Loan, day: string): number | null {
  const t = loan.terms.findLast((x) => x.asOf <= day);
  if (!t) return null;
  const last = (schedule(t) ?? []).findLast((p) => p.on <= day);
  const since = t.extras.filter((e) => e.on <= day && (!last || e.on >= last.on)).reduce((s, e) => s + e.amount, 0);
  return Math.max(0, (last?.balance ?? t.balance) - since);
}

export type Outlook = { balance: number; left: number; interest: number; nextOn: string | null; endsOn: string | null };
/** Where a loan stands after `day`, and how it goes if more is paid: `once` on that day, `monthly` with each EMI. */
export function outlook(loan: Loan, day: string, once = 0, monthly = 0): Outlook | null {
  const t = loan.terms.at(-1)!;
  const plan = once ? { ...t, extras: [...t.extras, { id: "", on: day, amount: once }] } : t;
  const all = schedule(plan, monthly, day);
  if (!all) return null;
  const ahead = all.filter((p) => p.on > day);
  return {
    balance: owedOn({ ...loan, terms: [plan] }, day) ?? t.balance,
    left: ahead.length,
    interest: ahead.reduce((s, p) => s + p.interest, 0),
    nextOn: ahead[0]?.on ?? null,
    endsOn: ahead.at(-1)?.on ?? null,
  };
}

/** "8.5" becomes 850. */
export function parseRate(text: string): number | null {
  const m = text.trim().replace(/%$/, "").trim().match(/^(\d{1,3})(?:\.(\d{1,2}))?$/);
  const rate = m ? +m[1]! * 100 + +(m[2] ?? "").padEnd(2, "0") : NaN;
  return rate <= 10_000 ? rate : null;
}

/** 14 becomes "1 year 2 months". */
export function span(months: number) {
  const y = Math.floor(months / 12), m = months % 12;
  return [y && `${y} ${y === 1 ? "year" : "years"}`, (m || !y) && `${m} ${m === 1 ? "month" : "months"}`].filter(Boolean).join(" ");
}
