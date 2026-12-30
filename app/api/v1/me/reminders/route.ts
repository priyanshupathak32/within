import { z } from "zod";
import { pool } from "@/lib/db";
import { route } from "@/lib/http";
import { endpoint, keepDevice, pushKeys, timeZone } from "@/lib/push";

export const GET = route(async (c) => {
  const { rows } = await pool().query("select remind_days as days from users where id = $1", [c.user.id]);
  return { key: (await pushKeys()).publicKey, days: rows[0].days };
});

/** Remembers this device, or brings it up to date. */
export const POST = route(async (c) => {
  const key = z.string().regex(/^[\w-]{10,200}={0,2}$/, "That device cannot be used for reminders.");
  const b = await c.body(z.object({ endpoint, p256dh: key, auth: key, timeZone }));
  await keepDevice(c.user.id, c.token, b);
  return null;
});

export const PATCH = route(async (c) => {
  const b = await c.body(z.object({ days: z.int().min(0).max(7) }));
  await pool().query("update users set remind_days = $2 where id = $1", [c.user.id, b.days]);
  return null;
});

export const DELETE = route(async (c) => {
  const b = await c.body(z.object({ endpoint: z.string().max(1000) }));
  await pool().query("delete from push_devices where endpoint = $1 and person_id = $2", [b.endpoint, c.user.id]);
  return null;
});
