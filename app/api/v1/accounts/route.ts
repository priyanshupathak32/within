import { z } from "zod";
import { addMonths } from "@/lib/budget";
import { withUser } from "@/lib/db";
import { ApiError, route } from "@/lib/http";
import { owedOn } from "@/lib/loan";
import { listLoans } from "@/lib/loans";
import { believableToday } from "@/lib/repeats";
import { accountName, balance, date, month } from "@/lib/schemas";

/** Latest balances, loans, and what was owned and owed at the end of each of 12 months. */
export const GET = route(async (c) => {
  const m = month.parse(c.query.get("month") ?? "");
  const months = Array.from({ length: 12 }, (_, i) => addMonths(m, i - 11));
  const today = believableToday(date.catch(new Date().toISOString().slice(0, 10)).parse(c.query.get("today")));
  return withUser(c.at, async (db) => {
    const loans = await listLoans(db);
    const accounts = (
      await db.query(
        `select a.id, a.name, a.kind, b.amount as balance, b.on_date as "on" from accounts a
           join lateral (select amount, on_date from balances where account_id = a.id order by on_date desc limit 1) b on true
          order by a.created_at, a.id`,
      )
    ).rows;
    const trend = (
      await db.query(
        `select t.m as month, coalesce(sum(b.amount) filter (where a.kind = 'own'), 0)::bigint as own,
                coalesce(sum(b.amount) filter (where a.kind = 'owe'), 0)::bigint as owe, count(b.amount)::int as known
           from unnest($1::text[]) with ordinality t(m, i)
           left join accounts a on true
           left join lateral (select amount from balances where account_id = a.id and on_date < (t.m || '-01')::date + interval '1 month'
                               order by on_date desc limit 1) b on true
          group by t.m, t.i order by t.i`,
        [months],
      )
    ).rows;
    for (const t of trend) {
      const end = `${t.month}-31` < today ? `${t.month}-31` : today; // Later EMIs this month are not paid yet.
      for (const loan of loans) {
        const owed = owedOn(loan, end);
        if (owed !== null) { t.owe += owed; t.known++; }
      }
    }
    return { accounts, trend, loans: loans.map((l) => ({ id: l.id, name: l.name, balance: owedOn(l, today) ?? l.terms[0]!.balance })) };
  });
});

export const POST = route(async (c) => {
  const b = await c.body(z.object({ name: accountName, kind: z.enum(["own", "owe"]), balance, on: date }));
  const id = await withUser(c.at, async (db) => {
    const { rows: n } = await db.query("select count(*)::int as n from accounts");
    if (n[0].n >= 100) throw new ApiError(409, "too_many", "You can have up to 100 accounts.");
    const { rows } = await db.query("insert into accounts (user_id, name, kind) values ($1, $2, $3) returning id", [c.at.budget, b.name, b.kind]);
    await db.query("insert into balances (user_id, account_id, on_date, amount) values ($1, $2, $3, $4)", [c.at.budget, rows[0].id, b.on, b.balance]);
    return rows[0].id;
  });
  return Response.json({ id }, { status: 201 });
});
