import { roleIn } from "@/lib/budgets";
import { asSystem } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";

/** Cancels an invitation, so its link stops working. */
export const DELETE = route(async (c) => {
  const id = pathId(c), invite = pathId(c, "invite");
  await asSystem(async (db) => {
    await roleIn(db, id, c.user.id, "owner");
    const { rowCount } = await db.query("delete from invites where id = $1 and budget_id = $2", [invite, id]);
    if (!rowCount) throw new ApiError(404, "not_found", "That invitation was already used or cancelled.");
  });
  return null;
});
