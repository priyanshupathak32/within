import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, onPgError, route } from "@/lib/http";
import { checkTerms, followLoan, listLoans, setTerms, startRepeat } from "@/lib/loans";
import { believableToday } from "@/lib/repeats";
import { loan } from "@/lib/schemas";

export const GET = route(async (c) => withUser(c.at, async (db) => ({ loans: await listLoans(db) })));

export const POST = route(async (c) => {
  const b = await c.body(loan.extend({ id: z.uuid().optional() }));
  const today = believableToday(b.today);
  const id = await withUser(c.at, async (db) => {
    const { rows: n } = await db.query("select count(*)::int as n from loans");
    if (n[0].n >= 50) throw new ApiError(409, "too_many", "You can have up to 50 loans.");
    const terms = checkTerms(b, today);
    const { rows } = await db.query("insert into loans (id, user_id, name) values (coalesce($1::uuid, gen_random_uuid()), $2, $3) on conflict (id) do nothing returning id", [b.id ?? null, c.at.budget, b.name]);
    if (!rows[0]) { // A retry of a save whose reply was lost, or an id belonging to someone else.
      if ((await db.query("select from loans where id = $1", [b.id])).rowCount) return b.id;
      throw new ApiError(409, "id_taken", "Could not save that. Try again.");
    }
    await setTerms(db, c.at.budget, rows[0].id, terms);
    if (b.categoryId) await startRepeat(db, c.at.budget, c.user.id, rows[0].id, b);
    await followLoan(db, rows[0].id, today);
    return rows[0].id;
  }).catch(onPgError("23503", new ApiError(400, "bad_category", "Choose one of your categories.")));
  return Response.json({ id }, { status: 201 });
});
