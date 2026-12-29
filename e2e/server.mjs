// The production build with an empty database and a mailbox made of files.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import pg from "pg";
import { SMTPServer } from "smtp-server";

const url = new URL(process.env.E2E_DATABASE_URL ?? "postgres://within:within@localhost:5432/within_e2e_test");
const name = url.pathname.slice(1);
if (!name.endsWith("_test")) throw new Error("The test database name must end in _test: it gets dropped");
const admin = new URL(url);
admin.pathname = "/postgres";
const db = new pg.Client({ connectionString: admin.href });
await db.connect();
await db.query(`drop database if exists "${name}" with (force)`);
await db.query(`create database "${name}"`);
await db.end();
const env = { ...process.env, DATABASE_URL: url.href, MIGRATE_DATABASE_URL: url.href, APP_URL: "http://localhost:3200", SMTP_URL: "smtp://127.0.0.1:3225" };
execFileSync("node", ["scripts/migrate.mjs"], { env, stdio: "inherit" });

const box = new URL("./.mail/", import.meta.url);
rmSync(box, { recursive: true, force: true });
mkdirSync(box);
let n = 0;
new SMTPServer({
  disabledCommands: ["AUTH", "STARTTLS"],
  onData(stream, session, done) {
    let raw = "";
    stream.on("data", (d) => (raw += d));
    stream.on("end", () => {
      const to = session.envelope.rcptTo[0].address;
      const text = raw.replace(/=\r\n/g, "").replace(/=3D/g, "=");
      writeFileSync(new URL(`${String(++n).padStart(4, "0")}.json`, box), JSON.stringify({ to, text }));
      done();
    });
  },
}).listen(3225, "127.0.0.1");

const app = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3200"], { env, stdio: ["ignore", "ignore", "inherit"] });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { app.kill(); process.exit(); });
app.on("exit", (c) => process.exit(c ?? 1));
