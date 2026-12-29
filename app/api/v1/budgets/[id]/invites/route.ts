import { z } from "zod";
import { hashToken, newToken } from "@/lib/auth";
import { MAX_MEMBERS, roleIn } from "@/lib/budgets";
import { asSystem } from "@/lib/db";
import { ApiError, pathId, rateLimit, route } from "@/lib/http";
import { inviteMail, link } from "@/lib/mail";
import { email } from "@/lib/schemas";

/** Makes a link that lets one person join, and emails it if an address is given. */
export const POST = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(z.object({ email: email.optional() }));
  if (b.email && !c.user.emailVerified) throw new ApiError(403, "unverified", "Confirm your own email before sending invitations. You can still copy a link.");
  await rateLimit(`invite:${c.user.id}`, 20, 86_400);
  const token = newToken();
  await asSystem(async (db) => {
    await roleIn(db, id, c.user.id, "owner");
    await db.query("delete from invites where budget_id = $1 and expires_at <= now()", [id]);
    const { rows } = await db.query(
      "select (select count(*) from members where budget_id = $1)::int + (select count(*) from invites where budget_id = $1)::int as n",
      [id],
    );
    if (rows[0].n >= MAX_MEMBERS) throw new ApiError(409, "full", `A shared budget can have up to ${MAX_MEMBERS} people, counting invitations.`);
    await db.query(
      "insert into invites (token_hash, budget_id, invited_by, email, expires_at) values ($1, $2, $3, $4, now() + interval '7 days')",
      [hashToken(token), id, c.user.id, b.email ?? null],
    );
  });
  if (b.email) inviteMail(b.email, c.user.email, token);
  return Response.json({ link: link("/join", token) }, { status: 201 });
});
