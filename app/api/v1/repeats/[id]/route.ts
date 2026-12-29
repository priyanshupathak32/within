import { withUser } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";
import { transactionPatch } from "@/lib/schemas";

const missing = () => new ApiError(404, "not_found", "That repeating payment no longer exists.");

/** Changes payments still to come. Those already recorded stay as they are. */
export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(transactionPatch.pick({ amount: true, note: true }));
  const { rowCount } = await withUser(c.user.id, (db) =>
    db.query("update repeats set amount = coalesce($2, amount), note = coalesce($3, note) where id = $1", [id, b.amount ?? null, b.note ?? null]),
  );
  if (!rowCount) throw missing();
  return null;
});

export const DELETE = route(async (c) => {
  const id = pathId(c);
  const { rowCount } = await withUser(c.user.id, (db) => db.query("delete from repeats where id = $1", [id]));
  if (!rowCount) throw missing();
  return null;
});
