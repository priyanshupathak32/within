import type { Db } from "./db";
import { env } from "./env";
import { ApiError } from "./errors";
import type { Summary } from "./budget";
import { addMonths, carriedInto } from "./budget";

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
          `select to_char(spent_on, 'YYYY-MM') as month, paid_by as id, sum(amount)::bigint as spent from transactions
            where category_id is not null and spent_on >= ($1 || '-01')::date and spent_on < ($2 || '-01')::date + interval '1 month'
            group by 1, 2 order by 3 desc`,
          [months[0], month],
        )
      ).rows
    : [];
  // Shares set by hand, by who paid and who they were for.
  const splits = shared
    ? (
        await db.query(
          `select to_char(t.spent_on, 'YYYY-MM') as month, t.paid_by as payer, s.key as person, sum(s.value::bigint)::bigint as amount
             from transactions t cross join lateral jsonb_each_text(t.split) s
            where t.split is not null and t.category_id is not null and t.spent_on >= ($1 || '-01')::date and t.spent_on < ($2 || '-01')::date + interval '1 month'
            group by 1, 2, 3`,
          [months[0], month],
        )
      ).rows
    : [];
  const settled = shared
    ? (
        await db.query(
          `select id, to_char(month, 'YYYY-MM') as month, from_person as "from", to_person as "to", amount from settlements
            where month between ($1 || '-01')::date and ($2 || '-01')::date order by created_at, id`,
          [months[0], month],
        )
      ).rows
    : [];
  const carried = await carriedFor(db, months);
  return {
    months,
    paid: months.map((m) => paid.filter((p) => p.month === m).map(({ id, spent }) => ({ id, spent }))),
    splits,
    settled,
    income: income.rows.map((r) => r.total),
    categories: rows.map((r) => ({ ...r, limits: r.limits.map(Number), spent: r.spent.map(Number), carried: carried.get(r.id) ?? months.map(() => 0) })),
  };
}

/** Carrying can reach back further than the months asked for, so it is worked out from where it began. */
async function carriedFor(db: Db, months: string[]) {
  const { rows } = await db.query(
    `select category_id as id, to_char(effective_from, 'YYYY-MM') as "from", amount, carry from category_limits
      where category_id in (select category_id from category_limits where carry) order by effective_from`,
  );
  const out = new Map<string, number[]>();
  if (!rows.length) return out;
  const start = rows.find((r) => r.carry)!.from;
  const { rows: spent } = await db.query(
    `select category_id as id, to_char(spent_on, 'YYYY-MM') as month, sum(amount)::bigint as total from transactions
      where category_id = any($1::uuid[]) and spent_on >= ($2 || '-01')::date and spent_on < ($3 || '-01')::date + interval '1 month' group by 1, 2`,
    [[...new Set(rows.map((r) => r.id))], start, months.at(-1)],
  );
  const total = new Map(spent.map((s) => [s.id + s.month, s.total as number]));
  for (const id of new Set<string>(rows.map((r) => r.id)))
    out.set(id, carriedInto(rows.filter((r) => r.id === id), (m) => total.get(id + m) ?? 0, months));
  return out;
}

export async function listCategories(db: Db, month: string) {
  const { rows } = await db.query(
    `select c.id, c.name, c.archived_at is not null as archived,
            ${limitAt("($1 || '-01')::date")} as "limit",
            coalesce((select l.carry from category_limits l where l.category_id = c.id and l.effective_from <= ($1 || '-01')::date order by l.effective_from desc limit 1), false) as carry,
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

/**
 * Applies from a month onward; earlier months keep the limit they had. A new
 * amount replaces any change planned for later. Turning carrying on or off
 * leaves planned amounts alone.
 */
export async function setLimit(db: Db, budget: string, categoryId: string, change: { limit?: number; carry?: boolean }, from: string) {
  await db.query("select from categories where id = $1 for update", [categoryId]); // One change at a time.
  const { rows } = await db.query(
    `select amount, carry from category_limits where category_id = $1
      order by effective_from > ($2 || '-01')::date, abs(effective_from - ($2 || '-01')::date) limit 1`,
    [categoryId, from],
  );
  const amount = change.limit ?? rows[0]?.amount ?? 0, carry = change.carry ?? rows[0]?.carry ?? false;
  if (change.limit !== undefined) await db.query("delete from category_limits where category_id = $1 and effective_from >= ($2 || '-01')::date", [categoryId, from]);
  else await db.query("update category_limits set carry = $3 where category_id = $1 and effective_from >= ($2 || '-01')::date", [categoryId, from, carry]);
  // Nothing to record when this is already so, as when a planned change is cancelled.
  await db.query(
    `insert into category_limits (user_id, category_id, effective_from, amount, carry)
     select $1::uuid, $2::uuid, ($3 || '-01')::date, $4::bigint, $5::boolean
      where not exists (
        select from (select amount, carry from category_limits where category_id = $2::uuid and effective_from < ($3 || '-01')::date
                      order by effective_from desc limit 1) p
         where p.amount = $4::bigint and p.carry = $5::boolean)
     on conflict (category_id, effective_from) do update set amount = excluded.amount, carry = excluded.carry`,
    [budget, categoryId, from, amount, carry],
  );
}

export const transactionColumns = `id, category_id as "categoryId", amount, spent_on as "spentOn", note, created_at as "createdAt", repeat_id as "repeatId", paid_by as "paidBy", split,
  (select json_agg(json_build_object('contactId', e.contact_id, 'amount', e.amount) order by e.id) from contact_entries e where e.transaction_id = transactions.id) as lend`;

/** How many more transactions this user may record. */
export async function room(db: Db) {
  const { rows } = await db.query("select count(*)::int as n from transactions");
  return env().MAX_TRANSACTIONS_PER_USER - rows[0].n;
}
export async function needRoom(db: Db, count: number) {
  if ((await room(db)) < count)
    throw new ApiError(409, "full", `You can keep up to ${env().MAX_TRANSACTIONS_PER_USER.toLocaleString("en")} transactions. Delete some older ones to add more.`);
}

/** Shares must be for people in the budget (or already named, if they have left since) and make up the whole. */
export function checkSplit(split: Record<string, number> | null | undefined, amount: number, members: string[], before?: Record<string, number> | null) {
  if (!split) return;
  if (Object.keys(split).some((id) => !members.includes(id) && !(before && id in before))) throw new ApiError(400, "bad_split", "Split it between people in this budget.");
  if (Object.values(split).reduce((t, n) => t + n, 0) !== amount) throw new ApiError(400, "bad_split", "The shares no longer add up to the amount. Check the split.");
}

/** Only someone in the budget can be named as paying. */
export function payer(given: string | null | undefined, members: string[], fallback: string) {
  if (given && !members.includes(given)) throw new ApiError(400, "bad_payer", "Choose someone in this budget.");
  return given ?? fallback;
}
