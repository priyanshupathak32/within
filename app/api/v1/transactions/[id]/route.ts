import { withUser } from "@/lib/db";
import { ApiError, onPgError, pathId, route } from "@/lib/http";
import { transactionPatch } from "@/lib/schemas";
import { checkSplit, payer, transactionColumns } from "@/lib/store";

const missing = () => new ApiError(404, "not_found", "That transaction no longer exists.");

export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(transactionPatch);
  const row = await withUser(c.at, async (db, members) => {
    const { rows: was } = await db.query("select split from transactions where id = $1 for update", [id]);
    if (!was[0]) throw missing();
    const { rows } = await db.query(
      `update transactions set category_id = case when $6 then $2::uuid else category_id end, amount = coalesce($3, amount),
              spent_on = coalesce($4, spent_on), note = coalesce($5, note), paid_by = coalesce($7, paid_by),
              split = case when $6 and $2::uuid is null then null when $8 then $9::jsonb else split end
        where id = $1 returning ${transactionColumns}`,
      [id, b.categoryId ?? null, b.amount ?? null, b.spentOn ?? null, b.note ?? null, b.categoryId !== undefined, b.paidBy ? payer(b.paidBy, members, c.user.id) : null, b.split !== undefined, b.split ? JSON.stringify(b.split) : null],
    );
    checkSplit(rows[0].split, rows[0].amount, members, was[0].split); // Fails the whole change if it no longer adds up.
    // The khata shows when and what the expense was.
    await db.query("update contact_entries set on_date = $2, note = $3 where transaction_id = $1", [id, rows[0].spentOn, rows[0].note]);
    return rows[0];
  }).catch(onPgError("23503", new ApiError(400, "bad_category", "Choose one of your categories.")));
  if (!row) throw missing();
  return { transaction: row };
});

export const DELETE = route(async (c) => {
  const id = pathId(c);
  const { rowCount } = await withUser(c.at, (db) => db.query("delete from transactions where id = $1", [id]));
  if (!rowCount) throw missing();
  return null;
});
