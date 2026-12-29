import { z } from "zod";
import { budgetsOf } from "@/lib/budgets";
import { asSystem } from "@/lib/db";
import { ApiError, route } from "@/lib/http";
import { budgetName, currency, month } from "@/lib/schemas";

export const GET = route(async (c) => ({ budgets: await budgetsOf(c.user.id) }));

/** Starts a shared budget, optionally with a copy of the owner's own limits. */
export const POST = route(async (c) => {
  const b = await c.body(z.object({ name: budgetName, currency, copyLimitsFrom: month.optional() }));
  const id = await asSystem(async (db) => {
    await db.query("select from users where id = $1 for update", [c.user.id]);
    const { rows: n } = await db.query(
      "select count(*)::int as n from members m join budgets b on b.id = m.budget_id where m.person_id = $1 and m.role = 'owner' and b.personal_of is null",
      [c.user.id],
    );
    if (n[0].n >= 5) throw new ApiError(409, "too_many", "You can own up to 5 shared budgets.");
    const { rows } = await db.query("insert into budgets (name, currency) values ($1, $2) returning id", [b.name, b.currency]);
    const budget = rows[0].id;
    await db.query("insert into members (budget_id, person_id, role) values ($1, $2, 'owner')", [budget, c.user.id]);
    if (b.copyLimitsFrom) {
      await db.query(
        `with old as (
           select c.name, c.created_at, coalesce(
                    (select amount from category_limits l where l.category_id = c.id and l.effective_from <= ($3 || '-01')::date order by effective_from desc limit 1),
                    (select amount from category_limits l where l.category_id = c.id order by effective_from limit 1), 0) as amount
             from categories c where c.user_id = $1 and c.archived_at is null),
         made as (insert into categories (user_id, name, created_at) select $2, name, created_at from old returning id, name)
         insert into category_limits (user_id, category_id, effective_from, amount)
         select $2, made.id, ($3 || '-01')::date, old.amount from made join old on old.name = made.name`,
        [c.user.id, budget, b.copyLimitsFrom],
      );
    }
    return budget;
  });
  return Response.json({ id }, { status: 201 });
});
