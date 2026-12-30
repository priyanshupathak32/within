import { withUser } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";
import { followLoan, lockLoan } from "@/lib/loans";
import { believableToday, recordDue } from "@/lib/repeats";
import { date } from "@/lib/schemas";

export const DELETE = route(async (c) => {
  const id = pathId(c), extra = pathId(c, "extra");
  const today = believableToday(date.catch("2100-01-01").parse(c.query.get("today")));
  await withUser(c.at, async (db) => {
    await lockLoan(db, id);
    await recordDue(db, c.at.budget, today);
    const { rowCount } = await db.query("delete from loan_extras where id = $1 and terms_id in (select id from loan_terms where loan_id = $2)", [extra, id]);
    if (!rowCount) throw new ApiError(404, "not_found", "That payment was already removed.");
    await followLoan(db, id, today);
  });
  return null;
});
