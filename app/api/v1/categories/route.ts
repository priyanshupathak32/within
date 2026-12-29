import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, onPgError, route } from "@/lib/http";
import { categoryName, limitAmount, month } from "@/lib/schemas";
import { listCategories, setLimit } from "@/lib/store";

const MAX_CATEGORIES = 100;

export const GET = route(async (c) => {
  const m = month.parse(c.query.get("month") ?? "");
  return { categories: await withUser(c.at, (db) => listCategories(db, m)) };
});

export const POST = route(async (c) => {
  const b = await c.body(z.object({ name: categoryName, limit: limitAmount, from: month }));
  const id = await withUser(c.at, async (db) => {
    const { rows: n } = await db.query("select count(*)::int as n from categories");
    if (n[0].n >= MAX_CATEGORIES) throw new ApiError(409, "too_many", `You can have up to ${MAX_CATEGORIES} categories.`);
    const { rows } = await db.query("insert into categories (user_id, name) values ($1, $2) returning id", [c.at.budget, b.name]);
    await setLimit(db, c.at.budget, rows[0].id, { limit: b.limit }, b.from);
    return rows[0].id;
  }).catch(onPgError("23505", new ApiError(409, "name_taken", `You already have a category called ${b.name}.`)));
  return Response.json({ id }, { status: 201 });
});
