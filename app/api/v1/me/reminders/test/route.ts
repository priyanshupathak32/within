import { z } from "zod";
import { pool } from "@/lib/db";
import { ApiError, rateLimit, route } from "@/lib/http";
import { deliver } from "@/lib/push";

/** Sends one to this device now, so that a person can see it works. */
export const POST = route(async (c) => {
  const b = await c.body(z.object({ endpoint: z.string().max(1000) }));
  await rateLimit(`push-test:${c.user.id}`, 10, 900);
  const { rows } = await pool().query("select endpoint, p256dh, auth from push_devices where endpoint = $1 and person_id = $2", [b.endpoint, c.user.id]);
  const out = rows[0] ? await deliver(rows[0], { title: "Reminders are on", body: "This is how a reminder from Within looks.", url: "/app/settings" }) : "gone";
  if (out === "gone") throw new ApiError(409, "gone", "This device is no longer signed up for reminders. Turn them off and on again.");
  if (out === "later") throw new ApiError(502, "not_sent", "The notification service did not take it. Try again in a few minutes.");
  return null;
});
