// Applies migrations/*.sql in name order, each once, each in a transaction.
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

// Preview deployments build unmerged code: they must not change the live database.
if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") process.exit(0);

const url = process.env.MIGRATE_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const dir = new URL("../migrations/", import.meta.url);
const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  // Two deploys starting together must not both migrate.
  await db.query("select pg_advisory_lock(72019)");
  await db.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query("select name from schema_migrations")).rows.map((r) => r.name));
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    await db.query("begin");
    try {
      await db.query(await readFile(new URL(name, dir), "utf8"));
      await db.query("insert into schema_migrations (name) values ($1)", [name]);
      await db.query("commit");
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
    console.log(`applied ${name}`);
  }
  console.log("database is up to date");
} finally {
  await db.end();
}
