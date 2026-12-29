import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await pool().query("select 1 from schema_migrations limit 1");
    return Response.json({ ok: true });
  } catch (e) {
    console.error("health check failed", (e as Error).message);
    return Response.json({ ok: false }, { status: 503 });
  }
}
