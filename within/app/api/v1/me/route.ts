import { z } from "zod";
import { checkPassword, endSessions, hashPassword, sessionCookie, userColumns } from "@/lib/auth";
import { asSystem, pool } from "@/lib/db";
import { ApiError, rateLimit, route } from "@/lib/http";
import { currency, newPassword, password, personName } from "@/lib/schemas";

async function confirmPassword(userId: string, given: string) {
  await rateLimit(`confirm:${userId}`, 10, 900);
  const { rows } = await pool().query("select password_hash from users where id = $1", [userId]);
  if (!(await checkPassword(given, rows[0]?.password_hash)))
    throw new ApiError(403, "bad_password", "Your current password is not right.");
}

export const GET = route(async (c) => ({ user: c.user }));

export const PATCH = route(async (c) => {
  const b = await c.body(
    z.object({ name: personName, currency, password: newPassword, currentPassword: password }).partial(),
  );
  let hash: string | null = null;
  if (b.password) {
    await confirmPassword(c.user.id, b.currentPassword ?? "");
    hash = await hashPassword(b.password);
  }
  return asSystem(async (db) => {
    const { rows } = await db.query(
      `update users set name = coalesce($2, name), currency = coalesce($3, currency),
              password_hash = coalesce($4, password_hash) where id = $1 returning ${userColumns}`,
      [c.user.id, b.name ?? null, b.currency ?? null, hash],
    );
    if (hash) await endSessions(db, c.user.id, c.token);
    return { user: rows[0] };
  });
});

export const DELETE = route(async (c) => {
  const b = await c.body(z.object({ currentPassword: password }));
  await confirmPassword(c.user.id, b.currentPassword);
  await asSystem(async (db) => {
    // Transactions first: they hold a plain reference to categories.
    await db.query("delete from transactions where user_id = $1", [c.user.id]);
    await db.query("delete from users where id = $1", [c.user.id]);
  });
  return new Response(null, { status: 204, headers: { "set-cookie": sessionCookie(null) } });
});
