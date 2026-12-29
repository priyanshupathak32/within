import { withUser } from "@/lib/db";
import { rateLimit, route } from "@/lib/http";

// Quoted, and never starting with a character a spreadsheet would run as a formula.
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;

export const GET = route(async (c) => {
  await rateLimit(`export:${c.user.id}`, 20, 3600);
  const { rows } = await withUser(c.user.id, (db) =>
    db.query(
      `select t.spent_on, coalesce(c.name, 'Income') as name, t.amount, t.note from transactions t left join categories c on c.id = t.category_id
        order by t.spent_on, t.created_at`,
    ),
  );
  const lines = rows.map((r) => [r.spent_on, cell(r.name), (r.amount / 100).toFixed(2), c.user.currency, cell(r.note)].join(","));
  return new Response("\ufeff" + ["Date,Category,Amount,Currency,Note", ...lines].join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="expenses.csv"' },
  });
});
