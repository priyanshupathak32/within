import { z } from "zod";
import { addMonths } from "@/lib/budget";
import { withUser } from "@/lib/db";
import { ApiError, onPgError, route } from "@/lib/http";
import { month, newTransaction, uuid } from "@/lib/schemas";
import { checkSplit, needRoom, payer, transactionColumns } from "@/lib/store";

const cursorShape = z.tuple([z.iso.date(), z.iso.datetime(), z.uuid()]);

function readCursor(raw: string) {
  try {
    return cursorShape.parse(JSON.parse(Buffer.from(raw, "base64url").toString()));
  } catch {
    throw new ApiError(400, "bad_cursor", "That page is no longer available. Reload the list.");
  }
}

export const GET = route(async (c) => {
  const q = c.query;
  const size = z.coerce.number().int().min(1).max(200).catch(50).parse(q.get("limit") ?? 50);
  const args: unknown[] = [];
  const where: string[] = [];
  const add = (sql: (n: number) => string, v: unknown) => where.push(sql(args.push(v)));

  if (q.get("month")) {
    const m = month.parse(q.get("month"));
    add((n) => `spent_on >= $${n}::date`, `${m}-01`);
    add((n) => `spent_on < $${n}::date`, `${addMonths(m, 1)}-01`);
  }
  if (q.get("category") === "income") where.push("category_id is null");
  else if (q.get("category")) add((n) => `category_id = $${n}`, uuid.parse(q.get("category")));
  if (q.get("q")) add((n) => `note ilike $${n}`, `%${q.get("q")!.slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`);
  if (q.get("cursor")) {
    const [d, at, id] = readCursor(q.get("cursor")!);
    args.push(d, at, id);
    const n = args.length;
    where.push(`(spent_on, created_at, id) < ($${n - 2}::date, $${n - 1}::timestamptz, $${n}::uuid)`);
  }
  args.push(size + 1);
  const rows = await withUser(c.at, async (db) =>
    (
      await db.query(
        `select ${transactionColumns} from transactions ${where.length ? "where " + where.join(" and ") : ""}
          order by spent_on desc, created_at desc, id desc limit $${args.length}`,
        args,
      )
    ).rows,
  );
  const page = rows.slice(0, size);
  const last = page.at(-1);
  const next =
    rows.length > size ? Buffer.from(JSON.stringify([last.spentOn, last.createdAt.toISOString(), last.id])).toString("base64url") : null;
  return { transactions: page, next };
});

export const POST = route(async (c) => {
  const b = await c.body(newTransaction);
  const row = await withUser(c.at, async (db, members) => {
    await needRoom(db, 1);
    const split = b.categoryId && members.length > 1 ? b.split ?? null : null;
    checkSplit(split, b.amount, members);
    const { rows } = await db.query(
      `insert into transactions (id, user_id, category_id, amount, spent_on, note, paid_by, split)
       values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8)
       on conflict (id) do nothing returning ${transactionColumns}`,
      [b.id ?? null, c.at.budget, b.categoryId, b.amount, b.spentOn, b.note, payer(b.paidBy, members, c.user.id), split],
    );
    // Only alongside a new row, so a retry does not lend twice.
    if (rows[0] && b.categoryId && b.lend?.length) {
      await db.query(
        `insert into contact_entries (user_id, contact_id, amount, on_date, note, transaction_id)
         select $1, x."contactId", x.amount, $2, $3, $4 from jsonb_to_recordset($5::jsonb) as x("contactId" uuid, amount bigint)`,
        [c.at.budget, b.spentOn, b.note, rows[0].id, JSON.stringify(b.lend)],
      );
    }
    // A retry of a save that already went through returns the saved row.
    return rows[0] ?? (await db.query(`select ${transactionColumns} from transactions where id = $1`, [b.id])).rows[0];
  }).catch((e) => {
    if (e?.code === "23503" && e.table === "contact_entries") throw new ApiError(400, "bad_person", "Someone you split this with is no longer in your list.");
    return onPgError("23503", new ApiError(400, "bad_category", "Choose one of your categories."))(e);
  });
  if (!row) throw new ApiError(409, "id_taken", "Could not save that. Try again.");
  return Response.json({ transaction: row }, { status: 201 });
});
