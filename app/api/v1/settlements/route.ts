import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, route } from "@/lib/http";
import { month, transactionAmount } from "@/lib/schemas";

/**
 * Records that one person paid another back for a month. `seen` is how many
 * settlements the sender's screen showed for it: if someone else has recorded
 * one since, the debt on that screen is out of date and must not be paid twice.
 */
export const POST = route(async (c) => {
  const person = z.uuid("Choose someone in this budget.");
  const b = await c.body(z.object({ month, fromPerson: person, toPerson: person, amount: transactionAmount, seen: z.int().min(0) }));
  const id = await withUser(c.at, async (db, members) => {
    if (b.fromPerson === b.toPerson || !members.includes(b.fromPerson) || !members.includes(b.toPerson))
      throw new ApiError(400, "bad_person", "Choose two people in this budget.");
    await db.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`settle:${c.at.budget}`]);
    const { rows: n } = await db.query("select count(*)::int as n from settlements where month = ($1 || '-01')::date", [b.month]);
    if (n[0].n !== b.seen) throw new ApiError(409, "changed", "Someone just updated this. Here is where it stands now.");
    if (n[0].n >= 200) throw new ApiError(409, "full", "This month has too many settlements.");
    const { rows } = await db.query(
      "insert into settlements (user_id, month, from_person, to_person, amount) values ($1, ($2 || '-01')::date, $3, $4, $5) returning id",
      [c.at.budget, b.month, b.fromPerson, b.toPerson, b.amount],
    );
    return rows[0].id;
  });
  return Response.json({ id }, { status: 201 });
});
