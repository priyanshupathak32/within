import { addMonths, monthView, occurrence, type Repeat } from "./budget";
import { budgetsOf, type Budget } from "./budgets";
import { pool, withUser, type Db } from "./db";
import { outlook } from "./loan";
import { listLoans } from "./loans";
import { deliver, type Device, type Notice } from "./push";
import { repeatColumns } from "./repeats";
import { summary } from "./store";

/** `key` names one thing on one date, and is what stops a second reminder. */
export type Item = Notice & { key: string };

const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dayWord = (on: string, today: string) =>
  on === today ? "today" : on === plusDays(today, 1) ? "tomorrow"
    : `on ${new Date(`${on}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
const formatter = (currency: string) => {
  const f = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", { style: "currency", currency, currencyDisplay: "narrowSymbol", trailingZeroDisplay: "stripIfInteger" } as Intl.NumberFormatOptions);
  return (n: number) => f.format(n / 100);
};

/** Everything in one budget that falls due from today up to `days` ahead. */
async function dueInBudget(db: Db, b: Budget, today: string, days: number): Promise<Item[]> {
  const money = formatter(b.currency), until = plusDays(today, days);
  const within = (on: string | null): on is string => !!on && on >= today && on <= until;
  const where = b.personal ? "" : ` (${b.name})`;
  const out: Item[] = [];

  const { rows: repeats } = await db.query(
    `select ${repeatColumns}, (select name from categories where id = category_id) as category from repeats where next_on <= $1 and category_id is not null order by next_on, id`, [until]);
  for (const r of repeats as (Repeat & { category: string })[]) {
    // Someone who has not opened the app lately has earlier ones still to be recorded.
    let n = r.done, on = r.nextOn;
    while (on && on < today) {
      n++;
      on = r.times && n >= r.times ? null : occurrence(r.startsOn, r.every, n);
    }
    if (within(on)) out.push({ key: `bill:${r.id}:${on}`, title: `${r.note || r.category} is due ${dayWord(on, today)}${where}`, body: money(r.times && n === r.times - 1 && r.lastAmount ? r.lastAmount : r.amount), url: "/app" });
  }

  for (const l of await listLoans(db)) {
    const on = l.repeats ? null : outlook(l, plusDays(today, -1))?.nextOn ?? null; // The rest were covered above.
    if (within(on)) out.push({ key: `loan:${l.id}:${on}`, title: `${l.name} EMI is due ${dayWord(on, today)}${where}`, body: money(l.terms.at(-1)!.emi), url: "/app/loans" });
  }

  const { rows: people } = await db.query(
    `select c.id, c.name, c.due_on as "on", sum(e.amount)::bigint as balance from contacts c join contact_entries e on e.contact_id = c.id
      where c.due_on between $1 and $2 group by c.id having sum(e.amount) <> 0 order by c.due_on, c.id`, [today, until]);
  for (const p of people)
    out.push({ key: `owe:${p.id}:${p.on}`, url: `/app/people?person=${p.id}`, body: "Tap to see the details.",
      title: p.balance > 0 ? `${p.name} should pay you ${money(p.balance)} ${dayWord(p.on, today)}${where}` : `You should pay ${p.name} ${money(-p.balance)} ${dayWord(p.on, today)}${where}` });

  // In the first days of a month: how the last one went.
  if (b.personal && +today.slice(8) <= 3) {
    const month = addMonths(today.slice(0, 7), -1), v = monthView(await summary(db, month, 1));
    const name = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", timeZone: "UTC" });
    if (v.spent > 0 && v.limit > 0)
      out.push({ key: `month:${month}`, url: `/app/review?month=${month}`, body: "Tap to see which limits held.",
        title: v.left < 0 ? `${name}: ${money(-v.left)} over your limits` : `${name}: ${money(v.left)} left within your limits` });
  }
  return out;
}

export async function dueFor(person: string, today: string, days: number) {
  const out: Item[] = [];
  for (const b of await budgetsOf(person)) out.push(...(await withUser({ budget: b.id, person }, (db) => dueInBudget(db, b, today, days))));
  return out;
}

/** One notice a day, however much is due. */
export function together(items: Item[]): Notice {
  if (items.length === 1) return { title: items[0]!.title, body: items[0]!.body, url: items[0]!.url };
  const lines = items.slice(0, 5).map((i) => (/[₹$€£\d]/.test(i.body) ? `${i.title}: ${i.body}` : i.title));
  if (items.length > 5) lines.push(`And ${items.length - 5} more`);
  return { title: `${items.length} reminders`, body: lines.join("\n"), url: "/app" };
}

/** The date and hour where someone is. */
export function localTime(zone: string, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour! };
}

/**
 * Reminds everyone who asked and is awake. Safe to call at any time, by anyone
 * and twice at once: each person is looked at once an hour at most, and each
 * thing is claimed before it is sent.
 */
export async function remindAll(now = new Date()) {
  const { rows: people } = await pool().query(
    `select distinct on (d.person_id) d.person_id as id, d.time_zone as zone, u.remind_days as days
       from push_devices d join sessions s on s.token_hash = d.session and s.expires_at > now() join users u on u.id = d.person_id
      where u.reminders_checked_at < now() - interval '1 hour' order by d.person_id, d.created_at desc`);
  let sent = 0;
  const one = async (p: { id: string; zone: string; days: number }) => {
    const { day, hour } = localTime(p.zone, now);
    if (hour < 7 || hour >= 22) return;
    const { rowCount } = await pool().query("update users set reminders_checked_at = now() where id = $1 and reminders_checked_at < now() - interval '1 hour'", [p.id]);
    if (!rowCount) return;
    if (await remind(p.id, day, p.days)) sent++;
  };
  for (let i = 0; i < people.length; i += 5)
    await Promise.all(people.slice(i, i + 5).map((p) => one(p).catch((e) => console.error("reminder failed", (e as Error).message)))); // One person's trouble is not another's.
  await pool().query("delete from reminders_sent where sent_at < now() - interval '60 days'");
  return sent;
}

async function remind(person: string, today: string, days: number) {
  const due = await dueFor(person, today, days);
  if (!due.length) return false;
  const { rows } = await pool().query("insert into reminders_sent (person_id, item) select $1, unnest($2::text[]) on conflict do nothing returning item", [person, due.map((d) => d.key)]);
  const fresh = new Set(rows.map((r) => r.item));
  const items = due.filter((d) => fresh.has(d.key));
  if (!items.length) return false;
  const { rows: devices } = await pool().query(
    "select endpoint, p256dh, auth from push_devices d join sessions s on s.token_hash = d.session and s.expires_at > now() where d.person_id = $1", [person]);
  const results = await Promise.all((devices as Device[]).map((d) => deliver(d, together(items))));
  if (results.includes("sent")) return true;
  // Reached nobody: leave it for the next round.
  await pool().query("delete from reminders_sent where person_id = $1 and item = any($2::text[])", [person, items.map((i) => i.key)]);
  return false;
}
