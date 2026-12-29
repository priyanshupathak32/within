import { withUser } from "@/lib/db";
import { ApiError, route } from "@/lib/http";
import { goal } from "@/lib/schemas";

export const GET = route(async (c) =>
  withUser(c.user.id, async (db) => ({
    goals: (
      await db.query(
        `select g.id, g.name, g.target, g.due_on as "dueOn", coalesce(sum(e.amount), 0)::bigint as saved
           from goals g left join goal_entries e on e.goal_id = g.id group by g.id order by g.created_at, g.id`,
      )
    ).rows,
  })),
);

export const POST = route(async (c) => {
  const b = await c.body(goal);
  const id = await withUser(c.user.id, async (db) => {
    const { rows: n } = await db.query("select count(*)::int as n from goals");
    if (n[0].n >= 50) throw new ApiError(409, "too_many", "You can have up to 50 goals.");
    const { rows } = await db.query("insert into goals (user_id, name, target, due_on) values ($1, $2, $3, $4) returning id", [c.user.id, b.name, b.target, b.dueOn]);
    return rows[0].id;
  });
  return Response.json({ id }, { status: 201 });
});
