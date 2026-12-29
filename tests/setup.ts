import { execFileSync } from "node:child_process";
import pg from "pg";

// Recreates a separate database each run. Point TEST_DATABASE_URL at a
// server where the user may create databases.
export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://within:within@localhost:5432/within_test");
  const name = url.pathname.slice(1);
  if (!name.endsWith("_test")) throw new Error("The test database name must end in _test: it gets dropped");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const db = new pg.Client({ connectionString: admin.href });
  await db.connect();
  await db.query(`drop database if exists "${name}" with (force)`);
  await db.query(`create database "${name}"`);
  await db.end();
  Object.assign(process.env, { DATABASE_URL: url.href, APP_URL: "http://localhost:3000", SMTP_URL: "" });
  execFileSync("node", ["scripts/migrate.mjs"], { env: { ...process.env, MIGRATE_DATABASE_URL: url.href }, stdio: "inherit" });
}
