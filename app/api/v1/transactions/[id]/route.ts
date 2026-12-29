import { withUser } from "@/lib/db";
import { ApiError, onPgError, pathId, route } from "@/lib/http";
import { transactionPatch } from "@/lib/schemas";
import { payer, transactionColumns } from "@/lib/store";

const missing = () => new ApiError(404, "not_found", "That transaction no longer exists.");

export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(transactionPatch);
  const row = await withUser(c.at, async (db, members) =>
    (
      await db.query(
        `update transactions set category_id = case when $6 then $2::uuid else category_id end, amount = coalesce($3, amount),
                spent_on = coalesce($4, spent_on), note = coalesce($5, note),
                paid_by = coalesce($7, paid_by)
          where id = $1 returning ${transactionColumns}`,
        [id, b.categoryId ?? null, b.amount ?? null, b.spentOn ?? null, b.note ?? null, b.categoryId !== undefined, b.paidBy ? payer(b.paidBy, members, c.user.id) : null],
      )
    ).rows[0],
  ).catch(onPgError("23503", new ApiError(400, "bad_category", "Choose one of your categories.")));
  if (!row) throw missing();
  return { transaction: row };
});

export const DELETE = route(async (c) => {
  const id = pathId(c);
  const { rowCount } = await withUser(c.at, (db) => db.query("delete from transactions where id = $1", [id]));
  if (!rowCount) throw missing();
  return null;
});
