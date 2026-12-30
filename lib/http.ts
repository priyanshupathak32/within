import { randomUUID } from "node:crypto";
import { z } from "zod";
import { cookieName, findSession, type User } from "./auth";
import { pool, type At } from "./db";
import { ApiError } from "./errors";
import { env } from "./env";
import { later } from "./later";

export { ApiError };

type Base = {
  req: Request;
  params: Record<string, string>;
  query: URLSearchParams;
  ip: string;
  body: <S extends z.ZodType>(schema: S, maxBytes?: number) => Promise<z.output<S>>;
};
/** `at` is the budget the request is about: the one named by ?budget=, else the personal one. */
type Authed = Base & { user: User; token: string; at: At };
type Result = Response | object | null;

const MAX_BODY = 32_768;

function clientIp(req: Request) {
  const chain = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  // Only entries added by our own proxies are trustworthy; the rest is client input.
  return chain[Math.max(0, chain.length - env().TRUSTED_PROXY_HOPS)] ?? "unknown";
}

function readCookie(req: Request) {
  const prefix = cookieName() + "=";
  return req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(prefix))?.slice(prefix.length);
}

const fail = (e: ApiError) =>
  Response.json({ error: { code: e.code, message: e.message } }, { status: e.status, headers: e.headers });

/** Fixed-window counter in Postgres, so limits hold across instances. */
export async function rateLimit(key: string, max: number, seconds: number) {
  const { rows } = await pool().query(
    `insert into rate_limits (key, bucket)
     values ($1, to_timestamp(floor(extract(epoch from now()) / $2::int) * $2::int))
     on conflict (key, bucket) do update set hits = rate_limits.hits + 1
     returning hits, ceil(extract(epoch from bucket) + $2::int - extract(epoch from now()))::int as retry`,
    [key, seconds],
  );
  if (Date.now() - swept > 3600_000) {
    swept = Date.now();
    later(sweep);
  }
  if (rows[0].hits > max)
    throw new ApiError(429, "rate_limited", "Too many attempts. Wait a few minutes and try again.", {
      "Retry-After": String(rows[0].retry),
    });
}

let swept = 0;
/** Clears what has run out. The privacy page says how long each is kept. */
export async function sweep() {
  try {
    await pool().query("delete from rate_limits where bucket < now() - interval '1 day'");
    await pool().query("delete from sessions where expires_at < now()");
    await pool().query("delete from email_tokens where expires_at < now()");
    await pool().query("delete from invites where expires_at < now()");
  } catch (e) {
    console.error("cleanup failed", e);
  }
}

function make(auth: boolean, fn: (c: Authed) => Promise<Result>) {
  return async (req: Request, seg: { params: Promise<any> }): Promise<Response> => {
    const id = randomUUID();
    let res: Response;
    try {
      const mutates = req.method !== "GET" && req.method !== "HEAD";
      const origin = req.headers.get("origin");
      const bearer = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
      const cookie = bearer ? undefined : readCookie(req);

      // CSRF: a browser always sends Origin on writes. Native clients use Bearer.
      if (mutates && !bearer && (origin || cookie) && origin !== new URL(env().APP_URL).origin)
        throw new ApiError(403, "bad_origin", "This request did not come from the app.");

      const ctx = {
        req,
        params: (await seg?.params) ?? {},
        query: new URL(req.url).searchParams,
        ip: clientIp(req),
        token: bearer ?? cookie ?? "",
        async body(schema: z.ZodType, max = MAX_BODY) {
          if (Number(req.headers.get("content-length") ?? 0) > max)
            throw new ApiError(413, "too_large", "That request is too large.");
          const text = await req.text();
          if (text.length > max) throw new ApiError(413, "too_large", "That request is too large.");
          let json;
          try {
            json = JSON.parse(text || "{}");
          } catch {
            throw new ApiError(400, "bad_json", "The request body is not valid JSON.");
          }
          return schema.parse(json);
        },
      } as Authed;

      if (auth) {
        const user = await findSession(ctx.token);
        if (!user) throw new ApiError(401, "signed_out", "Sign in to continue.");
        ctx.user = user;
        const budget = ctx.query.get("budget") || user.id;
        if (!z.uuid().safeParse(budget).success) throw new ApiError(403, "no_budget", "You no longer have access to that budget.");
        ctx.at = { budget, person: user.id };
        if (mutates) await rateLimit(`write:${user.id}`, 240, 60);
      }
      const out = await fn(ctx);
      res = out instanceof Response ? out : out === null ? new Response(null, { status: 204 }) : Response.json(out);
    } catch (e) {
      if (req.signal.aborted) res = new Response(null, { status: 499 }); // They left the page; nobody is waiting.
      else if (e instanceof ApiError) res = fail(e);
      else if ((e as any)?.code === "22021" || (e as any)?.code === "22P05") res = fail(new ApiError(400, "invalid", "That text contains characters that cannot be saved."));
      else if (e instanceof z.ZodError) res = fail(new ApiError(400, "invalid", e.issues[0]?.message ?? "Check what you entered."));
      else {
        console.error(JSON.stringify({ level: "error", id, method: req.method, path: new URL(req.url).pathname, error: String((e as Error)?.stack ?? e) }));
        res = fail(new ApiError(500, "server_error", "Something went wrong on our side. Try again."));
      }
    }
    res.headers.set("x-request-id", id);
    if (!res.headers.has("cache-control")) res.headers.set("cache-control", "no-store");
    return res;
  };
}

export const publicRoute = (fn: (c: Base) => Promise<Result>) => make(false, fn as any);
export const route = (fn: (c: Authed) => Promise<Result>) => make(true, fn);

/** The id in the address. Anything that is not an id cannot exist. */
export function pathId(c: Base, name = "id") {
  const id = z.uuid().safeParse(c.params[name]);
  if (!id.success) throw new ApiError(404, "not_found", "Not found.");
  return id.data;
}

/** Turns a Postgres constraint failure into a message for the user. */
export const onPgError = (code: string, err: ApiError) => (e: any) => {
  throw e?.code === code ? err : e;
};
