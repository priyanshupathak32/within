import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { env } from "./env";
import { pool, type Db } from "./db";

const SESSION_DAYS = 30;

// OWASP's scrypt setting: 64 MB per hash.
const N = 2 ** 16, R = 8, P = 2;
const derive = (pw: string, salt: Buffer, n = N, r = R, p = P) =>
  new Promise<Buffer>((ok, no) =>
    scrypt(pw.normalize("NFKC"), salt, 32, { N: n, r, p, maxmem: 256 * n * r }, (e, k) => (e ? no(e) : ok(k))),
  );

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return ["scrypt", N, R, P, salt.toString("base64"), (await derive(pw, salt)).toString("base64")].join("$");
}

export async function checkPassword(pw: string, stored: string | undefined) {
  if (!stored) {
    // Same work for an unknown email, so timing does not reveal who has an account.
    await derive(pw, Buffer.alloc(16));
    return false;
  }
  const [, n, r, p, salt, key] = stored.split("$");
  const want = Buffer.from(key!, "base64");
  return timingSafeEqual(want, await derive(pw, Buffer.from(salt!, "base64"), +n!, +r!, +p!));
}

export const hashToken = (t: string) => createHash("sha256").update(t).digest();
export const newToken = () => randomBytes(32).toString("base64url");

export type User = { id: string; email: string; name: string; currency: string; upi: string | null; emailVerified: boolean };
export const userColumns = `id, email, name, currency, upi, email_verified_at is not null as "emailVerified"`;

type Q = Pick<Db, "query">;

export async function createSession(db: Q, userId: string) {
  const token = newToken();
  await db.query(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))`,
    [hashToken(token), userId, SESSION_DAYS],
  );
  return token;
}

export async function findSession(token: string | undefined): Promise<User | null> {
  if (!token || token.length > 100) return null;
  const hash = hashToken(token);
  const { rows } = await pool().query(
    `select ${userColumns.replace("id,", "u.id,")}, s.last_used_at < now() - interval '1 day' as stale
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [hash],
  );
  if (!rows[0]) return null;
  const { stale, ...user } = rows[0];
  if (stale)
    await pool().query(
      `update sessions set last_used_at = now(), expires_at = now() + make_interval(days => $2) where token_hash = $1`,
      [hash, SESSION_DAYS],
    );
  return user;
}

export const endSession = (token: string) => pool().query("delete from sessions where token_hash = $1", [hashToken(token)]);

/** Signs the user out everywhere, except the session given. */
export const endSessions = (db: Q, userId: string, except?: string) =>
  db.query("delete from sessions where user_id = $1 and token_hash is distinct from $2", [
    userId,
    except ? hashToken(except) : null,
  ]);

export async function createEmailToken(db: Q, userId: string, purpose: "verify" | "reset") {
  const token = newToken();
  await db.query("delete from email_tokens where user_id = $1 and purpose = $2", [userId, purpose]);
  await db.query(
    `insert into email_tokens (token_hash, user_id, purpose, expires_at)
     values ($1, $2, $3, now() + make_interval(hours => $4))`,
    [hashToken(token), userId, purpose, purpose === "reset" ? 1 : 72],
  );
  return token;
}

/** Single use: the update matches at most once, even for two requests at once. */
export async function useEmailToken(db: Q, token: string, purpose: "verify" | "reset"): Promise<string | null> {
  const { rows } = await db.query(
    `update email_tokens set used_at = now()
      where token_hash = $1 and purpose = $2 and used_at is null and expires_at > now()
      returning user_id`,
    [hashToken(token), purpose],
  );
  return rows[0]?.user_id ?? null;
}

// Cookie ------------------------------------------------------------------

const https = () => env().APP_URL.startsWith("https:");
export const cookieName = () => (https() ? "__Host-session" : "session");
export const sessionCookie = (token: string | null) =>
  `${cookieName()}=${token ?? ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? 31536000 : 0}${https() ? "; Secure" : ""}`;
