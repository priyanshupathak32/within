import { hashToken } from "@/lib/auth";
import { ApiError, publicRoute } from "@/lib/http";
import { remindAll } from "@/lib/reminders";
import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called by the schedule in vercel.json, morning and evening in India, which
 * between them reach daytime everywhere. Calling it more often sends nothing
 * extra, so it needs no secret; set CRON_SECRET to require one anyway.
 */
export const GET = publicRoute(async (c) => {
  const secret = process.env.CRON_SECRET;
  if (secret && !timingSafeEqual(hashToken(c.req.headers.get("authorization") ?? ""), hashToken(`Bearer ${secret}`))) throw new ApiError(401, "no", "Not allowed.");
  await remindAll();
  return { ok: true };
});
