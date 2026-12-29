import pg from "pg";
import { env } from "./env";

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

/**
 * The only way to reach categories, limits and transactions. Drops to the
 * within_app role with the user's id set, so Postgres itself filters rows.
 * SET LOCAL ends with the transaction, which keeps it safe behind poolers.
 */
export const withUser = <T>(userId: string, fn: (db: Db) => Promise<T>) =>
  transaction(async (db) => {
    await db.query("select set_config('app.user_id', $1, true)", [userId]);
    await db.query("set local role within_app");
    return fn(db);
  });

/** For account tables (users, sessions, email_tokens) only. */
export const asSystem = transaction;
