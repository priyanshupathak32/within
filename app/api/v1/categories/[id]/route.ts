import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, onPgError, pathId, route } from "@/lib/http";
import { categoryName, limitAmount, month } from "@/lib/schemas";
import { setLimit } from "@/lib/store";

const missing = () => new ApiError(404, "not_found", "That category no longer exists.");

export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(
    z
      .object({ name: categoryName, limit: limitAmount, carry: z.boolean(), from: month, archived: z.boolean() })
      .partial()
      .refine((v) => (v.limit === undefined && v.carry === undefined) || v.from, "Say which month the new limit starts from."),
  );
  await withUser(c.at, async (db) => {
    const { rowCount } = await db.query(
      `update categories set name = coalesce($2, name),
              archived_at = case when $3::boolean is null then archived_at when $3 then coalesce(archived_at, now()) end
        where id = $1`,
      [id, b.name ?? null, b.archived ?? null],
    );
    if (!rowCount) throw missing();
    if (b.limit !== undefined || b.carry !== undefined) await setLimit(db, c.at.budget, id, b, b.from!);
  }).catch(onPgError("23505", new ApiError(409, "name_taken", "You already have a category with that name.")));
  return null;
});

/** Removes an unused category. One with transactions is archived, so past months stay whole. */
export const DELETE = route(async (c) => {
  const id = pathId(c);
  return withUser(c.at, async (db) => {
    const { rowCount } = await db.query("select from categories where id = $1 for update", [id]);
    if (!rowCount) throw missing();
    if ((await db.query("select from repeats where category_id = $1 and next_on is not null limit 1", [id])).rowCount)
      throw new ApiError(409, "repeats", "A repeating payment uses this category. Stop it under Plan, Repeating first.");
    const used = (await db.query("select from transactions where category_id = $1 limit 1", [id])).rowCount;
    await db.query(used ? "update categories set archived_at = coalesce(archived_at, now()) where id = $1" : "delete from categories where id = $1", [id]);
    return { archived: !!used };
  });
});
