import { withUser } from "@/lib/db";
import { ApiError, onPgError, route } from "@/lib/http";
import { transactionPatch, uuid } from "@/lib/schemas";
import { transactionColumns } from "@/lib/store";

const missing = () => new ApiError(404, "not_found", "That transaction no longer exists.");

export const PATCH = route(async (c) => {
  const id = uuid.parse(c.params.id);
  const b = await c.body(transactionPatch);
  const row = await withUser(c.user.id, async (db) =>
    (
      await db.query(
        `update transactions set category_id = coalesce($2, category_id), amount = coalesce($3, amount),
                spent_on = coalesce($4, spent_on), note = coalesce($5, note)
          where id = $1 returning ${transactionColumns}`,
        [id, b.categoryId ?? null, b.amount ?? null, b.spentOn ?? null, b.note ?? null],
      )
    ).rows[0],
  ).catch(onPgError("23503", new ApiError(400, "bad_category", "Choose one of your categories.")));
  if (!row) throw missing();
  return { transaction: row };
});

export const DELETE = route(async (c) => {
  const id = uuid.parse(c.params.id);
  const { rowCount } = await withUser(c.user.id, (db) => db.query("delete from transactions where id = $1", [id]));
  if (!rowCount) throw missing();
  return null;
});
