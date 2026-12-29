import { createEmailToken } from "@/lib/auth";
import { asSystem } from "@/lib/db";
import { rateLimit, route } from "@/lib/http";
import { verifyMail } from "@/lib/mail";

export const POST = route(async (c) => {
  if (c.user.emailVerified) return null;
  await rateLimit(`verify:${c.user.id}`, 5, 3600);
  verifyMail(c.user.email, await asSystem((db) => createEmailToken(db, c.user.id, "verify")));
  return null;
});
