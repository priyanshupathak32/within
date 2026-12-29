import { z } from "zod";
import { hashToken } from "@/lib/auth";
import { asSystem } from "@/lib/db";
import { ApiError, rateLimit, route } from "@/lib/http";
import { token } from "@/lib/schemas";

/** Shows what an invitation is for, or with `accept` joins and uses it up. */
export const POST = route(async (c) => {
  const b = await c.body(z.object({ token, accept: z.boolean().default(false) }));
  await rateLimit(`join:${c.user.id}`, 30, 900);
  return asSystem(async (db) => {
    const { rows } = await db.query(
      `select i.id as invite, b.id, b.name, coalesce(nullif(u.name, ''), u.email) as by
         from invites i join budgets b on b.id = i.budget_id join users u on u.id = i.invited_by
        where i.token_hash = $1 and i.expires_at > now() for update of i`,
      [hashToken(b.token)],
    );
    if (!rows[0]) throw new ApiError(404, "bad_token", "This invitation has expired or was already used. Ask for a new one.");
    const { invite, ...budget } = rows[0];
    if (b.accept) {
      // Someone already in it opening the link must not use up another's invitation.
      const { rowCount } = await db.query("insert into members (budget_id, person_id, role) values ($1, $2, 'member') on conflict do nothing", [budget.id, c.user.id]);
      if (rowCount) await db.query("delete from invites where id = $1", [invite]);
    }
    return { budget };
  });
});
