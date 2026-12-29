import { z } from "zod";
import { eraseBudget, roleIn } from "@/lib/budgets";
import { asSystem } from "@/lib/db";
import { pathId, route } from "@/lib/http";
import { budgetName, currency } from "@/lib/schemas";

/** Everyone in the budget, and anyone who left but has payments in it. */
export const GET = route(async (c) => {
  const id = pathId(c);
  return asSystem(async (db) => {
    const role = await roleIn(db, id, c.user.id);
    const { rows: people } = await db.query(
      `select u.id, coalesce(nullif(u.name, ''), u.email) as name, u.email, m.role, to_char(m.joined_at at time zone 'UTC', 'YYYY-MM') as joined
         from users u left join members m on m.person_id = u.id and m.budget_id = $1
        where m.person_id is not null or u.id in (select paid_by from transactions where user_id = $1)
        order by m.role is null, m.role desc, m.joined_at`,
      [id],
    );
    const invites =
      role === "owner"
        ? (await db.query(`select id, email, expires_at as "expiresAt" from invites where budget_id = $1 and expires_at > now() order by expires_at`, [id])).rows
        : [];
    // Someone who left keeps their name here, but no longer shares their address.
    return { people: people.map((p) => (p.role ? p : { ...p, email: null, name: p.name === p.email ? "Someone who left" : p.name })), invites };
  });
});

export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(z.object({ name: budgetName, currency }).partial());
  await asSystem(async (db) => {
    await roleIn(db, id, c.user.id, "owner");
    await db.query("update budgets set name = coalesce($2, name), currency = coalesce($3, currency) where id = $1", [id, b.name ?? null, b.currency ?? null]);
  });
  return null;
});

/** Erases the budget for everyone in it. */
export const DELETE = route(async (c) => {
  const id = pathId(c);
  await asSystem(async (db) => {
    await roleIn(db, id, c.user.id, "owner");
    await eraseBudget(db, id);
  });
  return null;
});
