import type { Db } from "./db";
import { env } from "./env";
import { ApiError } from "./errors";
import type { Summary } from "./budget";
import { addMonths } from "./budget";

/** The limit in force in month m; months before the first limit use that first one. */
const limitAt = (m: string) => `coalesce(
  (select l.amount from category_limits l where l.category_id = c.id and l.effective_from <= ${m} order by l.effective_from desc limit 1),
  (select l.amount from category_limits l where l.category_id = c.id order by l.effective_from limit 1),
  0)`;

export async function summary(db: Db, month: string, count: number, shared = false): Promise<Summary> {
  const months = Array.from({ length: count }, (_, i) => addMonths(month, i - count + 1));
  const { rows } = await db.query(
    `with m as (select (x || '-01')::date as d, i from unnest($1::text[]) with ordinality as t(x, i)),
          s as (select category_id, date_trunc('month', spent_on)::date as d, sum(amount)::bigint as total
                  from transactions
                 where spent_on >= (($1::text[])[1] || '-01')::date
                   and spent_on < (($1::text[])[$2::int] || '-01')::date + interval '1 month'
                 group by 1, 2)
     select c.id, c.name, c.archived_at is not null as archived,
            array_agg(${limitAt("m.d")} order by m.i)::text[] as limits,
            array_agg(coalesce(s.total, 0) order by m.i)::text[] as spent
       from categories c cross join m
       left join s on s.category_id = c.id and s.d = m.d
      group by c.id
      order by c.created_at, c.id`,
    [months, count],
  );
  const income = await db.query(
    `select coalesce(sum(t.amount), 0)::bigint as total from unnest($1::text[]) with ordinality m(x, i)
       left join transactions t on t.category_id is null
        and t.spent_on >= (m.x || '-01')::date and t.spent_on < (m.x || '-01')::date + interval '1 month'
      group by m.i order by m.i`,
    [months],
  );
  const paid = shared
    ? (
        await db.query(
          `select paid_by as id, sum(amount)::bigint as spent from transactions
            where category_id is not null and spent_on >= ($1 || '-01')::date and spent_on < ($1 || '-01')::date + interval '1 month'
            group by paid_by order by 2 desc`,
          [month],
        )
      ).rows
    : [];
  return {
    months,
    paid,
    income: income.rows.map((r) => r.total),
    categories: rows.map((r) => ({ ...r, limits: r.limits.map(Number), spent: r.spent.map(Number) })),
  };
}

export async function listCategories(db: Db, month: string) {
  const { rows } = await db.query(
    `select c.id, c.name, c.archived_at is not null as archived,
            ${limitAt("($1 || '-01')::date")} as "limit",
            (select json_build_object('month', to_char(l.effective_from, 'YYYY-MM'), 'limit', l.amount)
               from category_limits l
              where l.category_id = c.id and l.effective_from > ($1 || '-01')::date
                and exists (select from category_limits e where e.category_id = c.id and e.effective_from <= ($1 || '-01')::date)
              order by l.effective_from limit 1) as next
       from categories c order by c.created_at, c.id`,
    [month],
  );
  return rows;
}

/** Applies from this month onward; earlier months keep the limit they had. */
export async function setLimit(db: Db, userId: string, categoryId: string, limit: number, from: string) {
  await db.query("delete from category_limits where category_id = $1 and effective_from >= ($2 || '-01')::date", [categoryId, from]);
  // Nothing to record when this is already the limit, as when a planned change is cancelled.
  await db.query(
    `insert into category_limits (user_id, category_id, effective_from, amount)
     select $1::uuid, $2::uuid, ($3 || '-01')::date, $4::bigint
      where $4::bigint is distinct from (
        select amount from category_limits where category_id = $2::uuid and effective_from < ($3 || '-01')::date
         order by effective_from desc limit 1)
     on conflict (category_id, effective_from) do update set amount = excluded.amount`,
    [userId, categoryId, from, limit],
  );
}

export const transactionColumns = `id, category_id as "categoryId", amount, spent_on as "spentOn", note, created_at as "createdAt", repeat_id as "repeatId", paid_by as "paidBy"`;

/** How many more transactions this user may record. */
export async function room(db: Db) {
  const { rows } = await db.query("select count(*)::int as n from transactions");
  return env().MAX_TRANSACTIONS_PER_USER - rows[0].n;
}
export async function needRoom(db: Db, count: number) {
  if ((await room(db)) < count)
    throw new ApiError(409, "full", `You can keep up to ${env().MAX_TRANSACTIONS_PER_USER.toLocaleString("en")} transactions. Delete some older ones to add more.`);
}

/** Only someone in the budget can be named as paying. */
export function payer(given: string | null | undefined, members: string[], fallback: string) {
  if (given && !members.includes(given)) throw new ApiError(400, "bad_payer", "Choose someone in this budget.");
  return given ?? fallback;
}
