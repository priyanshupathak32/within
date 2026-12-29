import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, onPgError, route } from "@/lib/http";
import { believableToday, recordDue, repeatColumns } from "@/lib/repeats";
import { date, newTransaction } from "@/lib/schemas";
import { needRoom, payer } from "@/lib/store";

export const GET = route(async (c) =>
  withUser(c.at, async (db) => ({
    repeats: (await db.query(`select ${repeatColumns} from repeats order by next_on nulls last, created_at`)).rows,
  })),
);

/** Adds a repeating payment and records any that are already due. */
export const POST = route(async (c) => {
  const b = await c.body(
    newTransaction.omit({ spentOn: true }).extend({
      every: z.enum(["week", "month", "year"], "Choose how often it repeats."),
      startsOn: date,
      times: z.int("Enter a whole number of payments.").min(1, "Enter at least 1 payment.").max(1000, "Enter 1000 payments or fewer.").nullable().default(null),
      today: date,
    }),
  );
  const out = await withUser(c.at, async (db, members) => {
    const { rows: n } = await db.query("select count(*)::int as n from repeats");
    if (n[0].n >= 200) throw new ApiError(409, "too_many", "You can have up to 200 repeating payments.");
    await needRoom(db, 1);
    await db.query(
      `insert into repeats (id, user_id, category_id, amount, note, every, starts_on, times, next_on, paid_by)
       values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8, $7, $9) on conflict (id) do nothing`,
      [b.id ?? null, c.at.budget, b.categoryId, b.amount, b.note, b.every, b.startsOn, b.times, payer(b.paidBy, members, c.user.id)],
    );
    // Nothing there means the id belongs to someone else.
    if (b.id && !(await db.query("select from repeats where id = $1", [b.id])).rowCount) throw new ApiError(409, "id_taken", "Could not save that. Try again.");
    return { recorded: await recordDue(db, c.at.budget, believableToday(b.today)) };
  }).catch(onPgError("23503", new ApiError(400, "bad_category", "Choose one of your categories.")));
  return Response.json(out, { status: 201 });
});
