import { withUser } from "@/lib/db";
import { ApiError, route } from "@/lib/http";
import { contact } from "@/lib/schemas";

export const GET = route(async (c) =>
  withUser(c.at, async (db) => ({
    contacts: (
      await db.query(
        `select c.id, c.name, c.phone, c.due_on as "dueOn", coalesce(sum(e.amount), 0)::bigint as balance, max(e.on_date) as "lastOn"
           from contacts c left join contact_entries e on e.contact_id = c.id group by c.id order by lower(c.name), c.id`,
      )
    ).rows,
  })),
);

export const POST = route(async (c) => {
  const b = await c.body(contact);
  const id = await withUser(c.at, async (db) => {
    const { rows: n } = await db.query("select count(*)::int as n from contacts");
    if (n[0].n >= 500) throw new ApiError(409, "full", "You can keep up to 500 people.");
    const { rows } = await db.query("insert into contacts (user_id, name, phone, due_on) values ($1, $2, $3, $4) returning id", [c.at.budget, b.name, b.phone, b.dueOn]);
    return rows[0].id;
  });
  return Response.json({ id }, { status: 201 });
});
