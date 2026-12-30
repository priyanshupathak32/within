import { withUser } from "@/lib/db";
import { ApiError, onPgError, pathId, route } from "@/lib/http";
import { outlook } from "@/lib/loan";
import { checkTerms, followLoan, lockLoan, setTerms, startRepeat } from "@/lib/loans";
import { believableToday, recordDue } from "@/lib/repeats";
import { loan } from "@/lib/schemas";

/** Renames it, or sets what is owed today and how it is paid from here. Earlier months keep what they had. */
export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(loan);
  const today = believableToday(b.today);
  await withUser(c.at, async (db) => {
    const was = await lockLoan(db, id);
    await recordDue(db, c.at.budget, today); // EMIs already due go in at the old amount.
    const t = was.terms.at(-1)!, now = outlook(was, today);
    await db.query("update loans set name = $2 where id = $1", [id, b.name]);
    if (!now || now.balance !== b.balance || now.nextOn !== b.nextOn || t.rate !== b.rate || t.emi !== b.emi) {
      if (t.asOf > today) throw new ApiError(409, "bad_date", "This loan was updated with a later date. Check the date on this device.");
      await setTerms(db, c.at.budget, id, checkTerms(b, today));
    }
    if (b.categoryId && !was.repeats) await startRepeat(db, c.at.budget, c.user.id, id, b);
    await followLoan(db, id, today);
  }).catch(onPgError("23503", new ApiError(400, "bad_category", "Choose one of your categories.")));
  return null;
});

/** Also stops recording its EMIs. Those already recorded stay. */
export const DELETE = route(async (c) => {
  const id = pathId(c);
  await withUser(c.at, async (db) => {
    await lockLoan(db, id);
    await db.query("delete from repeats where id = (select repeat_id from loans where id = $1)", [id]);
    await db.query("delete from loans where id = $1", [id]);
  });
  return null;
});
