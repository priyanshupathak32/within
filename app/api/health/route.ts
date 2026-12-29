import { pool } from "@/lib/db";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Says which half is broken; the detail goes to the server log only. */
export async function GET() {
  let checking = "configuration";
  try {
    env();
    checking = "database";
    await pool().query("select 1 from schema_migrations limit 1");
    return Response.json({ ok: true });
  } catch (e) {
    console.error(`health check failed: ${checking}`, (e as Error).message);
    return Response.json({ ok: false, problem: checking }, { status: 503 });
  }
}
