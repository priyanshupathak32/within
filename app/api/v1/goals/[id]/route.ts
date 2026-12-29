import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";
import { goal, transactionAmount } from "@/lib/schemas";

const missing = () => new ApiError(404, "not_found", "That goal no longer exists.");

/** Replaces the goal's name, target and date. */
export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(goal);
  const { rowCount } = await withUser(c.user.id, (db) => db.query("update goals set name = $2, target = $3, due_on = $4 where id = $1", [id, b.name, b.target, b.dueOn]));
  if (!rowCount) throw missing();
  return null;
});

/** Puts money towards the goal, or takes some back out. */
export const POST = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(z.object({ amount: transactionAmount, take: z.boolean().default(false) }));
  await withUser(c.user.id, async (db) => {
    // The lock keeps two withdrawals from both passing the check below.
    if (!(await db.query("select from goals where id = $1 for update", [id])).rowCount) throw missing();
    const { rows } = await db.query("select coalesce(sum(amount), 0)::bigint as saved from goal_entries where goal_id = $1", [id]);
    if (b.take && b.amount > rows[0].saved) throw new ApiError(400, "not_enough", "That is more than you have saved for this goal.");
    if ((await db.query("select from goal_entries where goal_id = $1", [id])).rowCount! >= 2000) throw new ApiError(409, "full", "This goal has too many entries. Start a new one.");
    await db.query("insert into goal_entries (user_id, goal_id, amount) values ($1, $2, $3)", [c.user.id, id, b.take ? -b.amount : b.amount]);
  });
  return null;
});

export const DELETE = route(async (c) => {
  const id = pathId(c);
  const { rowCount } = await withUser(c.user.id, (db) => db.query("delete from goals where id = $1", [id]));
  if (!rowCount) throw missing();
  return null;
});
