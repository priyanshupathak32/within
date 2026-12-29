import { roleIn } from "@/lib/budgets";
import { asSystem } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";

/** The owner removes someone, or a member leaves. What they recorded stays. */
export const DELETE = route(async (c) => {
  const id = pathId(c), person = pathId(c, "person");
  await asSystem(async (db) => {
    const role = await roleIn(db, id, c.user.id);
    if (person !== c.user.id && role !== "owner") throw new ApiError(403, "owner_only", "Only the person who owns this budget can do that.");
    if (person === c.user.id && role === "owner") throw new ApiError(409, "owner", "You own this budget, so you can’t leave it. You can delete it instead.");
    const { rowCount } = await db.query("delete from members where budget_id = $1 and person_id = $2", [id, person]);
    if (!rowCount) throw new ApiError(404, "not_found", "They are no longer in this budget.");
    // Bills they were down to pay fall to the owner from now on.
    await db.query("update repeats set paid_by = (select person_id from members where budget_id = $1 and role = 'owner') where user_id = $1 and paid_by = $2", [id, person]);
  });
  return null;
});
