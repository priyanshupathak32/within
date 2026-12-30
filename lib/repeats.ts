import { occurrence, type Repeat } from "./budget";
import type { Db } from "./db";
import { room } from "./store";

export const repeatColumns = `id, category_id as "categoryId", amount, note, every, starts_on as "startsOn", times, done, next_on as "nextOn", paid_by as "paidBy", last_amount as "lastAmount"`;
const MAX_PER_RUN = 400;

/**
 * Records every payment due up to `today`. Safe to call at any time and twice
 * at once: the row lock makes the second caller wait, then find nothing due.
 */
export async function recordDue(db: Db, budget: string, today: string) {
  const { rows } = await db.query(`select ${repeatColumns} from repeats where next_on <= $1 order by id for update`, [today]);
  if (!rows.length) return 0;
  let space = await room(db); // At the cap, payments wait rather than fail the visit.
  let made = 0;
  for (const r of rows as Repeat[]) {
    let n = r.done;
    const dates: string[] = [];
    let next: string | null = r.nextOn;
    while (next && next <= today && dates.length < Math.min(MAX_PER_RUN, space)) {
      dates.push(next);
      n++;
      next = r.times && n >= r.times ? null : occurrence(r.startsOn, r.every, n);
    }
    await db.query(
      `insert into transactions (user_id, category_id, amount, spent_on, note, repeat_id, paid_by)
       select $1, $2, case when d = $8::date then $9::bigint else $3::bigint end, d, $4, $5, $7 from unnest($6::date[]) d`,
      [budget, r.categoryId, r.amount, r.note, r.id, dates, r.paidBy, !next && r.lastAmount ? dates.at(-1) : null, r.lastAmount ?? null],
    );
    await db.query("update repeats set done = $2, next_on = $3 where id = $1", [r.id, n, next]);
    made += dates.length;
    space -= dates.length;
  }
  return made;
}

/** The viewer's date, but never more than a day ahead of ours. */
export function believableToday(given: string) {
  const latest = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  return given < latest ? given : latest;
}
