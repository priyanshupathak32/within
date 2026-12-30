"use client";
import Link from "next/link";
import { Meters } from "@/components/meters";
import { WhoPaid } from "@/components/paid";
import { LoadError, MonthNav, useApp, useMonth } from "@/components/shell";
import { addMonths, advice, daysIn, monthView, type Advice, type Summary } from "@/lib/budget";
import { withWaiting } from "@/lib/outbox";
import { api, monthName, useApi, useSubmit } from "@/lib/client";

type Category = { id: string; limit: number; next: { month: string; limit: number } | null };

/** On a phone the table is wider than the screen: start at the newest month. */
const toLatest = (el: HTMLElement | null) => {
  if (el) el.scrollLeft = el.scrollWidth;
};

export default function ReviewPage() {
  const { money, today, budget, waiting } = useApp();
  const { month, current } = useMonth();
  const { data: known, error, reload } = useApi<Summary>(`/summary?month=${month}&months=6`);
  const cats = useApi<{ categories: Category[] }>(`/categories?month=${current}`);
  const { busy, error: applyError, run } = useSubmit();

  const data = known && withWaiting(known, waiting.filter((w) => w.budget === (budget.personal ? "" : budget.id)));
  if (error && !data) return <LoadError message={error} retry={reload} />;
  if (!data) return <div className="band" style={{ minHeight: 240 }}><div className="wrap"><MonthNav /><p className="mute">Loading…</p></div></div>;

  const v = monthView(data);
  const name = monthName(month, "long", false);
  const lines = [...v.lines].sort((a, b) => a.left - b.left);
  const over = lines.filter((l) => l.left < 0);
  const open = month >= current; // Not finished yet, so nothing here is final.
  const toGo = daysIn(month) - +today.slice(8);
  const income = data.income.at(-1)!;
  const empty = v.spent === 0;

  const title = empty
    ? `Nothing logged in ${name}`
    : v.left < 0
      ? `You ${open ? "are" : "went"} ${money(-v.left)} over in ${name}`
      : open
        ? `You have ${money(v.left)} left in ${name}`
        : `You finished ${name} with ${money(v.left)} to spare`;

  // Suggestions describe now, so they are left off older months.
  const now = new Map(cats.data?.categories.map((c) => [c.id, c.next?.limit ?? c.limit]));
  const tips = month < addMonths(current, -1) || month > current ? [] : advice(data, current).filter((a) => {
    const limit = now.get(a.id);
    return limit !== undefined && (a.kind === "raise" ? limit < a.suggested : limit > a.suggested);
  });
  const from = addMonths(current, 1);
  const apply = (a: Advice) => run(async () => {
    await api(`/categories/${a.id}`, "PATCH", { limit: a.suggested, from });
    cats.reload();
  });

  const used = data.months.map((_, i) => data.categories.some((c) => c.spent[i]! > 0));
  const shown = data.categories.filter((c) => !c.archived || c.spent.some((s) => s > 0));
  const number = (n: number) => money(Math.round(n / 100) * 100).replace(/^[^\d-]+/, "");

  return (
    <main>
      <div className="band">
        <div className="wrap">
          <MonthNav />
          <h1 className="verdict">{title}</h1>
          {empty ? (
            <p className="lede">Pick another month, or <Link href="/app">add an expense</Link>.</p>
          ) : (
            <p className="lede">
              {over.length
                ? `${lines.length - over.length} of ${lines.length} categories ${open ? "are" : "stayed"} within their limit. ${over[0]!.name} ${open ? "is" : "went"} furthest over, by ${money(-over[0]!.left)}.`
                : `Every category ${open ? "is" : "stayed"} within its limit.`}
              {income > 0 && (income >= v.spent
                ? ` You ${open ? "have kept" : "kept"} ${money(income - v.spent)} of the ${money(income)} that came in.`
                : ` You ${open ? "have spent" : "spent"} ${money(v.spent - income)} more than the ${money(income)} that came in.`)}
              {month === current && toGo > 0 && ` The month has ${toGo} ${toGo === 1 ? "day" : "days"} to go, so this can still change.`}
            </p>
          )}
        </div>
      </div>
      <div className="wrap" style={{ paddingBottom: 48 }}>
        {!empty && (
          <section className="block">
            <h2>Against each limit</h2>
            <p className="mute small" style={{ marginTop: 4 }}>The upright line is the limit. Categories furthest over come first.</p>
            <Meters lines={lines} money={money} />
          </section>
        )}
        {!budget.personal && <WhoPaid data={data} reload={reload} />}
        {tips.length > 0 && (
          <section className="block">
            <h2>Limits worth changing</h2>
            <ul className="advice">
              {tips.map((a) => (
                <li key={a.id}>
                  <p>
                    <strong>{a.name}</strong>{" "}
                    {a.kind === "raise"
                      ? `went over in ${a.over} of the last ${a.months} finished months. You spend ${money(a.average)} on average against a limit of ${money(now.get(a.id)!)}.`
                      : `never went over in the last ${a.months} finished months, and averaged ${money(a.average)} against a limit of ${money(now.get(a.id)!)}.`}
                  </p>
                  <button className="btn plain" disabled={busy} onClick={() => apply(a)}>
                    {a.kind === "raise" ? "Raise" : "Lower"} to {money(a.suggested)} from {monthName(from, "long", false)}
                  </button>
                </li>
              ))}
            </ul>
            {applyError && <p className="error" role="alert">{applyError}</p>}
          </section>
        )}
        {used.some(Boolean) && (
          <section className="block">
            <div className="row between"><h2>Six months side by side</h2><Link href={`/app/year?year=${month.slice(0, 4)}`}>See all of {month.slice(0, 4)}</Link></div>
            <p className="mute small" style={{ marginTop: 4 }}>What you spent each month. Red cells went over the limit set for that month.</p>
            <div className="scroll" ref={toLatest} tabIndex={0} role="region" aria-label="Spending by month">
              <table>
                <thead>
                  <tr><th scope="col">Category</th>{data.months.map((m) => <th key={m} scope="col">{monthName(m, "short", false)}</th>)}</tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id}>
                      <th scope="row">{c.name}</th>
                      {c.spent.map((s, i) => <Cell key={i} used={used[i]!} over={s > c.limits[i]! + c.carried[i]!} text={number(s)} />)}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Total spent</th>
                    {data.months.map((m, i) => {
                      const t = monthView(data, i);
                      return <Cell key={m} used={used[i]!} over={t.left < 0} text={number(t.spent)} />;
                    })}
                  </tr>
                  {data.income.some((n) => n > 0) && (
                    <>
                      <tr><th scope="row">Income</th>{data.income.map((n, i) => <Cell key={i} used={used[i]! || n > 0} over={false} text={number(n)} />)}</tr>
                      <tr><th scope="row">Kept</th>{data.income.map((n, i) => {
                        const kept = n - monthView(data, i).spent;
                        return <Cell key={i} used={used[i]! || n > 0} over={false} text={(kept < 0 ? "−" : "") + number(Math.abs(kept))} />;
                      })}</tr>
                    </>
                  )}
                </tfoot>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

function Cell({ used, over, text }: { used: boolean; over: boolean; text: string }) {
  if (!used) return <td className="none">–</td>;
  return <td className={over ? "over" : ""}>{text}{over && <span className="vh"> over limit</span>}</td>;
}
