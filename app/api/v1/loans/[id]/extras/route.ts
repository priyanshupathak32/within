import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";
import { owedOn } from "@/lib/loan";
import { followLoan, lockLoan } from "@/lib/loans";
import { believableToday, recordDue } from "@/lib/repeats";
import { date, transactionAmount } from "@/lib/schemas";

/** Records an extra payment made today. */
export const POST = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(z.object({ id: z.uuid().optional(), amount: transactionAmount, today: date }));
  const today = believableToday(b.today);
  await withUser(c.at, async (db) => {
    const loan = await lockLoan(db, id), t = loan.terms.at(-1)!;
    if (b.id && t.extras.some((e) => e.id === b.id)) return; // A retry.
    if (t.asOf > today) throw new ApiError(409, "bad_date", "This loan was updated with a later date. Check the date on this device.");
    if (b.amount > owedOn(loan, today)!) throw new ApiError(400, "too_much", "That is more than is still owed.");
    if (loan.terms.flatMap((x) => x.extras).length >= 500) throw new ApiError(409, "too_many", "You can record up to 500 extra payments on a loan.");
    await recordDue(db, c.at.budget, today);
    const { rowCount } = await db.query(
      `insert into loan_extras (id, user_id, terms_id, on_date, amount)
       select coalesce($1::uuid, gen_random_uuid()), $2, id, $4, $5 from loan_terms where loan_id = $3 order by as_of desc limit 1 on conflict (id) do nothing`,
      [b.id ?? null, c.at.budget, id, today, b.amount],
    );
    if (!rowCount) throw new ApiError(409, "id_taken", "Could not save that. Try again.");
    await followLoan(db, id, today);
  });
  return null;
});
