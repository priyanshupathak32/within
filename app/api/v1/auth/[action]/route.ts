import { z } from "zod";
import {
  checkPassword, createEmailToken, createSession, endSession, endSessions, hashPassword,
  sessionCookie, useEmailToken, userColumns, type User,
} from "@/lib/auth";
import { asSystem, pool } from "@/lib/db";
import { ApiError, onPgError, publicRoute, rateLimit } from "@/lib/http";
import { resetMail, verifyMail } from "@/lib/mail";
import { currency, email, newPassword, password, personName, token } from "@/lib/schemas";

// client: "mobile" gets the token in the body for its secure storage.
// Browsers get an HttpOnly cookie that page scripts cannot read.
const client = z.enum(["web", "mobile"]).default("web");

function signedIn(user: User, session: string, kind: "web" | "mobile", status = 200) {
  return Response.json(kind === "mobile" ? { user, token: session } : { user }, {
    status,
    headers: kind === "web" ? { "set-cookie": sessionCookie(session) } : {},
  });
}

const badLink = () => new ApiError(400, "bad_token", "This link has expired or was already used. Ask for a new one.");

const actions: Record<string, Parameters<typeof publicRoute>[0]> = {
  async signup(c) {
    const b = await c.body(z.object({ email, password: newPassword, name: personName.default(""), currency: currency.default("INR"), client }));
    await rateLimit(`signup:${c.ip}`, 40, 3600);
    const hash = await hashPassword(b.password);
    const out = await asSystem(async (db) => {
      const { rows } = await db.query(
        `insert into users (email, password_hash, name, currency) values ($1, $2, $3, $4) returning ${userColumns}`,
        [b.email, hash, b.name, b.currency],
      );
      const user = rows[0] as User;
      return { user, session: await createSession(db, user.id), verify: await createEmailToken(db, user.id, "verify") };
    }).catch(onPgError("23505", new ApiError(409, "email_taken", "That email already has an account. Sign in instead.")));
    verifyMail(out.user.email, out.verify);
    return signedIn(out.user, out.session, b.client, 201);
  },

  async login(c) {
    const b = await c.body(z.object({ email, password, client }));
    await rateLimit(`login-ip:${c.ip}`, 60, 900);
    // Tight per address and place, loose per address, so that a stranger
    // guessing from elsewhere cannot lock the owner out.
    await rateLimit(`login:${b.email.toLowerCase()}:${c.ip}`, 15, 900);
    await rateLimit(`login:${b.email.toLowerCase()}`, 200, 900);
    const { rows } = await pool().query(`select password_hash, ${userColumns} from users where lower(email) = lower($1)`, [b.email]);
    if (!(await checkPassword(b.password, rows[0]?.password_hash)))
      throw new ApiError(401, "bad_login", "That email and password do not match.");
    const { password_hash: _, ...user } = rows[0];
    return signedIn(user, await createSession(pool() as any, user.id), b.client);
  },

  async logout(c) {
    const t = (c as any).token as string;
    if (t) await endSession(t);
    return new Response(null, { status: 204, headers: { "set-cookie": sessionCookie(null) } });
  },

  async forgot(c) {
    const b = await c.body(z.object({ email }));
    await rateLimit(`forgot-ip:${c.ip}`, 20, 3600);
    await rateLimit(`forgot:${b.email.toLowerCase()}:${c.ip}`, 5, 3600);
    await rateLimit(`forgot:${b.email.toLowerCase()}`, 20, 3600);
    const { rows } = await pool().query("select id, email from users where lower(email) = lower($1)", [b.email]);
    if (rows[0]) resetMail(rows[0].email, await asSystem((db) => createEmailToken(db, rows[0].id, "reset")));
    return null; // The same answer whether or not the account exists.
  },

  async reset(c) {
    const b = await c.body(z.object({ token, password: newPassword }));
    await rateLimit(`token:${c.ip}`, 30, 900);
    const hash = await hashPassword(b.password);
    await asSystem(async (db) => {
      const id = await useEmailToken(db, b.token, "reset");
      if (!id) throw badLink();
      // Receiving the link also proves the address.
      await db.query("update users set password_hash = $2, email_verified_at = coalesce(email_verified_at, now()) where id = $1", [id, hash]);
      await endSessions(db, id);
    });
    return null;
  },

  async verify(c) {
    const b = await c.body(z.object({ token }));
    await rateLimit(`token:${c.ip}`, 30, 900);
    await asSystem(async (db) => {
      const id = await useEmailToken(db, b.token, "verify");
      if (!id) throw badLink();
      await db.query("update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1", [id]);
    });
    return null;
  },
};

export const POST = publicRoute(async (c) => {
  const name = c.params.action!;
  if (!Object.hasOwn(actions, name)) throw new ApiError(404, "not_found", "Not found.");
  return actions[name]!(c);
});
