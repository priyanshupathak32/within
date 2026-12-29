import { z } from "zod";
import { withUser } from "@/lib/db";
import { route } from "@/lib/http";
import { month } from "@/lib/schemas";
import { summary } from "@/lib/store";

/** Spend against limit per category, for `months` months ending at `month`. */
export const GET = route(async (c) => {
  const m = month.parse(c.query.get("month") ?? "");
  const n = z.coerce.number().int().min(1).max(24).catch(1).parse(c.query.get("months") ?? 1);
  return withUser(c.at, (db) => summary(db, m, n, c.at.budget !== c.at.person));
});
