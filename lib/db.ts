import pg from "pg";
import { env } from "./env";
import { ApiError } from "./errors";

// bigint → number: amounts are capped far below 2^53. date → "YYYY-MM-DD".
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1082, (v) => v);

const g = globalThis as unknown as { withinPool?: pg.Pool };

export function pool() {
  if (!g.withinPool) {
    g.withinPool = new pg.Pool({
      connectionString: env().DATABASE_URL,
      max: env().DB_POOL_MAX,
      connectionTimeoutMillis: 5_000,
      query_timeout: 15_000,
    });
    g.withinPool.on("error", (e) => console.error("idle database connection failed", e.message));
  }
  return g.withinPool;
}

export type Db = pg.PoolClient;

async function transaction<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const db = await pool().connect();
  let broken: Error | undefined;
  try {
    await db.query("begin");
    const out = await fn(db);
    await db.query("commit");
    return out;
  } catch (e) {
    await db.query("rollback").catch((err) => (broken = err));
    throw e;
  } finally {
    db.release(broken);
  }
}

/** Which budget to open, and who is opening it. */
export type At = { budget: string; person: string };

/**
 * The only way to reach limits, transactions, goals and accounts. It opens a
 * budget only if the person belongs to it, in the same transaction as the
 * work, then drops to the within_app role so that Postgres itself hides every
 * other budget. SET LOCAL ends with the transaction, which keeps it safe
 * behind poolers. (The column is called user_id: a personal budget's id is
 * its owner's.)
 */
export const withUser = <T>(at: At, fn: (db: Db, members: string[]) => Promise<T>) =>
  transaction(async (db) => {
    const { rows } = await db.query(
      `select set_config('app.user_id', m.budget_id::text, true),
              array(select person_id::text from members where budget_id = m.budget_id) as members
         from members m where m.budget_id = $1 and m.person_id = $2`,
      [at.budget, at.person],
    );
    if (!rows[0]) throw new ApiError(403, "no_budget", "You no longer have access to that budget.");
    await db.query("set local role within_app");
    return fn(db, rows[0].members);
  });

/** For account tables (users, sessions, email_tokens, budgets, members, invites) only. */
export const asSystem = transaction;
