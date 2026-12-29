import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, onPgError, rateLimit, route } from "@/lib/http";
import { newTransaction } from "@/lib/schemas";
import { needRoom } from "@/lib/store";

/**
 * Adds many transactions at once, all or none. Rows that were already in the
 * app before this import are skipped, so importing a file twice is harmless,
 * while two identical purchases within one file are both kept.
 */
export const POST = route(async (c) => {
  const b = await c.body(z.object({ items: z.array(newTransaction.omit({ id: true })).min(1, "There is nothing to import.").max(2000, "Import up to 2,000 rows at a time.") }), 1_000_000);
  await rateLimit(`import:${c.user.id}`, 60, 3600);
  const { rowCount } = await withUser(c.at, async (db) => {
    await needRoom(db, b.items.length);
    return db.query(
      `with items as (
         select * from rows from (jsonb_to_recordset($2::jsonb) as ("categoryId" uuid, amount bigint, "spentOn" date, note text)) with ordinality as x("categoryId", amount, "spentOn", note, ord)),
       numbered as (
         select *, row_number() over (partition by amount, "spentOn", lower(note), "categoryId" is null order by ord) as nth from items),
       have as (
         select amount, spent_on, lower(note) as note, category_id is null as income, count(*) as n from transactions
          where spent_on between (select min("spentOn") from items) and (select max("spentOn") from items)
          group by 1, 2, 3, 4)
       insert into transactions (user_id, category_id, amount, spent_on, note, paid_by)
       select $1, i."categoryId", i.amount, i."spentOn", i.note, $3
         from numbered i left join have h on h.amount = i.amount and h.spent_on = i."spentOn" and h.note = lower(i.note) and h.income = (i."categoryId" is null)
        where i.nth > coalesce(h.n, 0)
        order by i.ord desc`,
      [c.at.budget, JSON.stringify(b.items), c.user.id],
    );
  }).catch(onPgError("23503", new ApiError(400, "bad_category", "One of the categories no longer exists. Reload and try again.")));
  return { added: rowCount!, skipped: b.items.length - rowCount! };
});
