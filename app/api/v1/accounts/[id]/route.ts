import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";
import { accountName, balance, date } from "@/lib/schemas";

const missing = () => new ApiError(404, "not_found", "That account no longer exists.");

export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(
    z.object({ name: accountName, balance, on: date }).partial().refine((v) => v.balance === undefined || v.on, "Say which day the balance is from."),
  );
  await withUser(c.user.id, async (db) => {
    const { rowCount } = await db.query("update accounts set name = coalesce($2, name) where id = $1", [id, b.name ?? null]);
    if (!rowCount) throw missing();
    if (b.balance !== undefined) {
      if ((await db.query("select from balances where account_id = $1 and on_date <> $2", [id, b.on])).rowCount! >= 4000)
        throw new ApiError(409, "full", "This account has too many past balances. Start a new one.");
      await db.query(
        `insert into balances (user_id, account_id, on_date, amount) values ($1, $2, $3, $4)
         on conflict (account_id, on_date) do update set amount = excluded.amount`,
        [c.user.id, id, b.on, b.balance],
      );
    }
  });
  return null;
});

export const DELETE = route(async (c) => {
  const id = pathId(c);
  const { rowCount } = await withUser(c.user.id, (db) => db.query("delete from accounts where id = $1", [id]));
  if (!rowCount) throw missing();
  return null;
});
