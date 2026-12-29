// Applies migrations/*.sql in name order, each once, each in a transaction.
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

// Preview deployments build unmerged code: they must not change the live database.
if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") process.exit(0);

// Stop a deploy that could not run, and say why, rather than publish a broken site.
if (process.env.VERCEL_ENV) {
  const missing = ["DATABASE_URL", "SMTP_URL", "MAIL_FROM"].filter((k) => !process.env[k]?.trim());
  if (missing.length) throw new Error(`Add these environment variables for Production, then redeploy: ${missing.join(", ")}`);
  if (process.env.APP_URL && !/^https:\/\/[^/]+\/?$/.test(process.env.APP_URL))
    throw new Error("APP_URL must be the full address, like https://example.com");
}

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
  await proveIsolation();
} finally {
  await db.end();
}

/** Refuses to release a version on a database where users could see each other. */
async function proveIsolation() {
  const { rows: open } = await db.query(`
    select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
     where c.relkind = 'r' and c.relnamespace = current_schema()::regnamespace
       and not c.relrowsecurity and c.relname not in ('sessions', 'email_tokens')`);
  if (open.length) throw new Error(`No row-level security on: ${open.map((r) => r.relname).join(", ")}`);
  const { rows: role } = await db.query("select rolsuper or rolbypassrls as bypass from pg_roles where rolname = 'within_app'");
  if (role[0]?.bypass !== false) throw new Error("The within_app role can bypass row-level security");

  const { rows: tables } = await db.query("select relname from pg_class where relkind = 'r' and relrowsecurity and relnamespace = current_schema()::regnamespace");
  await db.query("begin read only");
  await db.query("set local role within_app");
  for (const { relname } of tables) {
    // A made-up user, so any row at all belongs to somebody else.
    await db.query("select set_config('app.user_id', gen_random_uuid()::text, true)");
    const { rowCount } = await db.query(`select from "${relname}" limit 1`);
    if (rowCount) throw new Error(`Rows in ${relname} are visible to the wrong user`);
  }
  await db.query("rollback");
  console.log(`isolation holds on ${tables.length} tables`);
}
