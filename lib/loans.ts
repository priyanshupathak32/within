import type { z } from "zod";
import type { Db } from "./db";
import { ApiError } from "./http";
import { schedule, type Loan, type Terms } from "./loan";
import type { loan as loanSchema } from "./schemas";

export type LoanInput = z.output<typeof loanSchema>;

export async function listLoans(db: Db, id: string | null = null): Promise<Loan[]> {
  const { rows } = await db.query(
    `select l.id, l.name, l.repeat_id is not null as repeats,
            (select json_agg(json_build_object('asOf', t.as_of, 'balance', t.balance, 'rate', t.rate, 'emi', t.emi, 'nextOn', t.next_on, 'extras',
                     coalesce((select json_agg(json_build_object('id', e.id, 'on', e.on_date, 'amount', e.amount) order by e.on_date, e.created_at, e.id)
                                 from loan_extras e where e.terms_id = t.id), '[]'::json)) order by t.as_of)
               from loan_terms t where t.loan_id = l.id) as terms
       from loans l where $1::uuid is null or l.id = $1 order by l.created_at, l.id`,
    [id],
  );
  return rows;
}

/** Locks one loan, so that changes to it happen one at a time. */
export async function lockLoan(db: Db, id: string): Promise<Loan> {
  if (!(await db.query("select from loans where id = $1 for update", [id])).rowCount) throw new ApiError(404, "not_found", "That loan no longer exists.");
  return (await listLoans(db, id))[0]!;
}

export function checkTerms(b: LoanInput, asOf: string): Terms {
  if (b.nextOn <= asOf) throw new ApiError(400, "bad_date", "The next EMI date must be after today.");
  const terms = { asOf, balance: b.balance, rate: b.rate, emi: b.emi, nextOn: b.nextOn, extras: [] };
  if (!schedule(terms)) throw new ApiError(400, "never_ends", "At this EMI the loan would not be paid off within 50 years. Check the balance, rate and EMI.");
  return terms;
}

/** From `asOf` on, these terms apply. The balance typed already includes anything paid that day. */
export async function setTerms(db: Db, budget: string, id: string, t: Terms) {
  await db.query("delete from loan_terms where loan_id = $1 and as_of >= $2", [id, t.asOf]);
  await db.query("insert into loan_terms (user_id, loan_id, as_of, balance, rate, emi, next_on) values ($1, $2, $3, $4, $5, $6, $7)", [budget, id, t.asOf, t.balance, t.rate, t.emi, t.nextOn]);
}

/** Starts recording each EMI as an expense. `followLoan` then fills in the dates. */
export async function startRepeat(db: Db, budget: string, person: string, id: string, b: LoanInput) {
  const { rows: n } = await db.query("select count(*)::int as n from repeats");
  if (n[0].n >= 200) throw new ApiError(409, "too_many", "You can have up to 200 repeating payments.");
  const { rows } = await db.query(
    `insert into repeats (user_id, category_id, amount, note, every, starts_on, next_on, paid_by) values ($1, $2, $3, $4, 'month', $5, $5, $6) returning id`,
    [budget, b.categoryId, b.emi, b.name, b.nextOn, person],
  );
  await db.query("update loans set repeat_id = $2 where id = $1", [id, rows[0].id]);
}

/** Keeps the repeating EMI in step with the loan: its amount, its dates, and when it stops. */
export async function followLoan(db: Db, id: string, today: string) {
  const loan = (await listLoans(db, id))[0]!;
  if (!loan.repeats) return;
  const t = loan.terms.at(-1)!, all = schedule(t)!;
  const done = all.filter((p) => p.on <= today).length;
  await db.query(
    `update repeats set amount = $2, last_amount = $8, note = $3, starts_on = $4, times = greatest($5::int, 1), done = $6, next_on = $7
      where id = (select repeat_id from loans where id = $1)`,
    [id, t.emi, loan.name, t.nextOn, all.length, done, all[done]?.on ?? null, all.at(-1)?.paid ?? null],
  );
}
