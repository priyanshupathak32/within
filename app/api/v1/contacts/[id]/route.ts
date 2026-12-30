import { z } from "zod";
import { withUser } from "@/lib/db";
import { ApiError, onPgError, pathId, route } from "@/lib/http";
import { contact, date, note, transactionAmount } from "@/lib/schemas";

const missing = () => new ApiError(404, "not_found", "That person is no longer in your list.");
const MAX_ENTRIES = 20_000;

export const GET = route(async (c) => {
  const id = pathId(c);
  return withUser(c.at, async (db) => {
    const { rows } = await db.query(
      `select c.id, c.name, c.phone, c.due_on as "dueOn", (select coalesce(sum(amount), 0)::bigint from contact_entries where contact_id = c.id) as balance
         from contacts c where c.id = $1`,
      [id],
    );
    if (!rows[0]) throw missing();
    const { rows: entries } = await db.query(
      `select id, amount, on_date as "on", note, transaction_id as "transactionId" from contact_entries
        where contact_id = $1 order by on_date desc, created_at desc, id limit 500`,
      [id],
    );
    return { contact: rows[0], entries };
  });
});

/** Replaces the name, number and promised date. */
export const PATCH = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(contact);
  const { rowCount } = await withUser(c.at, (db) => db.query("update contacts set name = $2, phone = $3, due_on = $4 where id = $1", [id, b.name, b.phone, b.dueOn]));
  if (!rowCount) throw missing();
  return null;
});

/** Records money given to them, or with `got` money received. */
export const POST = route(async (c) => {
  const id = pathId(c);
  const b = await c.body(z.object({ id: z.uuid().optional(), amount: transactionAmount, got: z.boolean(), on: date, note: note.default("") }));
  await withUser(c.at, async (db) => {
    const { rows: n } = await db.query("select count(*)::int as n from contact_entries");
    if (n[0].n >= MAX_ENTRIES) throw new ApiError(409, "full", "Your khata is full. Remove people you have settled with to add more.");
    await db.query(
      `insert into contact_entries (id, user_id, contact_id, amount, on_date, note) values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6)
       on conflict (id) do nothing`,
      [b.id ?? null, c.at.budget, id, b.got ? -b.amount : b.amount, b.on, b.note],
    );
    if (b.id && !(await db.query("select from contact_entries where id = $1", [b.id])).rowCount) throw new ApiError(409, "id_taken", "Could not save that. Try again.");
  }).catch(onPgError("23503", missing()));
  return null;
});

export const DELETE = route(async (c) => {
  const id = pathId(c);
  const { rowCount } = await withUser(c.at, (db) => db.query("delete from contacts where id = $1", [id]));
  if (!rowCount) throw missing();
  return null;
});
