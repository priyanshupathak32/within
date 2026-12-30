import { z } from "zod";
import { checkPassword, endSessions, hashPassword, sessionCookie, userColumns } from "@/lib/auth";
import { eraseBudget } from "@/lib/budgets";
import { asSystem, pool } from "@/lib/db";
import { ApiError, rateLimit, route } from "@/lib/http";
import { currency, newPassword, password, personName, upi } from "@/lib/schemas";

async function confirmPassword(userId: string, given: string) {
  await rateLimit(`confirm:${userId}`, 10, 900);
  const { rows } = await pool().query("select password_hash from users where id = $1", [userId]);
  if (!(await checkPassword(given, rows[0]?.password_hash)))
    throw new ApiError(403, "bad_password", "Your current password is not right.");
}

export const GET = route(async (c) => ({ user: c.user }));

export const PATCH = route(async (c) => {
  const b = await c.body(
    z.object({ name: personName, currency, upi, password: newPassword, currentPassword: password }).partial(),
  );
  let hash: string | null = null;
  if (b.password) {
    await confirmPassword(c.user.id, b.currentPassword ?? "");
    hash = await hashPassword(b.password);
  }
  return asSystem(async (db) => {
    const { rows } = await db.query(
      `update users set name = coalesce($2, name), currency = coalesce($3, currency),
              password_hash = coalesce($4, password_hash), upi = case when $5 then $6 else upi end where id = $1 returning ${userColumns}`,
      [c.user.id, b.name ?? null, b.currency ?? null, hash, b.upi !== undefined, b.upi ?? null],
    );
    if (hash) await endSessions(db, c.user.id, c.token);
    return { user: rows[0] };
  });
});

export const DELETE = route(async (c) => {
  const b = await c.body(z.object({ currentPassword: password }));
  await confirmPassword(c.user.id, b.currentPassword);
  await asSystem(async (db) => {
    // A shared budget passes to whoever has been in it longest, or goes if empty.
    const { rows: owned } = await db.query(
      `select b.id, (select person_id from members n where n.budget_id = b.id and n.person_id <> $1 order by joined_at limit 1) as heir
         from budgets b join members m on m.budget_id = b.id and m.person_id = $1 and m.role = 'owner'
        where b.personal_of is null for update of b`,
      [c.user.id],
    );
    for (const { id, heir } of owned) {
      if (!heir) { await eraseBudget(db, id); continue; }
      await db.query("delete from members where budget_id = $1 and person_id = $2", [id, c.user.id]);
      await db.query("update members set role = 'owner' where budget_id = $1 and person_id = $2", [id, heir]);
    }
    await eraseBudget(db, c.user.id);
    await db.query("delete from rate_limits where position(lower($1) in key) > 0", [c.user.email]);
    await db.query("delete from users where id = $1", [c.user.id]);
  });
  return new Response(null, { status: 204, headers: { "set-cookie": sessionCookie(null) } });
});
