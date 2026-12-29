import { z } from "zod";
import { withUser } from "@/lib/db";
import { route } from "@/lib/http";
import { believableToday, recordDue } from "@/lib/repeats";
import { date } from "@/lib/schemas";

/** Records whatever has come due. Clients call this when they open. */
export const POST = route(async (c) => {
  const { today } = await c.body(z.object({ today: date }));
  return { recorded: await withUser(c.user.id, (db) => recordDue(db, c.user.id, believableToday(today))) };
});
