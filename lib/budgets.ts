import type { Db } from "./db";
import { pool } from "./db";
import { ApiError } from "./errors";

export const MAX_MEMBERS = 10;
export type Budget = { id: string; name: string; currency: string; personal: boolean; role: "owner" | "member" };

/** Personal first, then shared ones in the order they were joined. */
export async function budgetsOf(person: string): Promise<Budget[]> {
  const { rows } = await pool().query(
    `select b.id, b.name, coalesce(b.currency, u.currency) as currency, b.personal_of is not null as personal, m.role
       from members m join budgets b on b.id = m.budget_id join users u on u.id = m.person_id
      where m.person_id = $1 order by b.personal_of is null, m.joined_at`,
    [person],
  );
  return rows;
}

/**
 * Locks a shared budget and returns the caller's role in it. A budget they do
 * not belong to looks exactly like one that does not exist.
 */
export async function roleIn(db: Pick<Db, "query">, budget: string, person: string, need?: "owner") {
  const { rows } = await db.query(
    `select m.role from budgets b join members m on m.budget_id = b.id and m.person_id = $2
      where b.id = $1 and b.personal_of is null for update of b`,
    [budget, person],
  );
  if (!rows[0]) throw new ApiError(404, "not_found", "That shared budget no longer exists.");
  if (need && rows[0].role !== need) throw new ApiError(403, "owner_only", "Only the person who owns this budget can do that.");
  return rows[0].role as "owner" | "member";
}

export async function eraseBudget(db: Db, id: string) {
  // Transactions first: they hold a plain reference to categories.
  await db.query("delete from transactions where user_id = $1", [id]);
  await db.query("delete from budgets where id = $1", [id]);
}
