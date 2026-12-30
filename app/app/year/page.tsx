"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LoadError, useApp } from "@/components/shell";
import { monthView, type Summary } from "@/lib/budget";
import { monthName, useApi } from "@/lib/client";

export default function YearPage() {
  const { money, today } = useApp();
  const asked = useSearchParams().get("year") ?? "";
  const now = +today.slice(0, 4);
  const year = /^20\d\d$/.test(asked) ? +asked : now;
  const { data, error, reload } = useApi<Summary>(`/summary?month=${year}-12&months=12`);
  if (error && !data) return <LoadError message={error} retry={reload} />;

  const months = data ? data.months.map((month, i) => ({ month, income: data.income[i]!, ...monthView(data, i) })) : [];
  const total = months.reduce((t, m) => t + m.spent, 0), income = months.reduce((t, m) => t + m.income, 0);
  const active = months.filter((m) => m.spent > 0);
  const most = Math.max(1, ...months.map((m) => m.spent));
  const cats = (data?.categories ?? []).map((c) => ({ id: c.id, name: c.name, spent: c.spent.reduce((a, b) => a + b, 0), over: c.spent.filter((s, i) => s > c.limits[i]! + c.carried[i]!).length }))
    .filter((c) => c.spent > 0).sort((a, b) => b.spent - a.spent);
  const round = (n: number) => money(Math.round(n / 100) * 100);
  return (
    <main>
      <div className="band">
        <div className="wrap">
          <nav className="months" aria-label="Year">
            <Link href={`/app/year?year=${year - 1}`} aria-label="Previous year">‹</Link>
            <span aria-live="polite" style={{ minWidth: "4em" }}>{year}</span>
            <Link href={`/app/year?year=${year + 1}`} aria-label="Next year">›</Link>
          </nav>
          <h1>{!data ? "Loading…" : total ? `${round(total)} spent in ${year}` : `Nothing logged in ${year}`}</h1>
          {total > 0 && (
            <p className="lede">
              That’s {round(total / active.length)} on average over the {active.length === 1 ? "one month" : `${active.length} months`} with spending.
              {income > 0 && (income >= total ? ` You kept ${round(income - total)} of the ${round(income)} that came in.` : ` You spent ${round(total - income)} more than the ${round(income)} that came in.`)}
            </p>
          )}
        </div>
      </div>
      {total > 0 && (
        <div className="wrap cols">
          <section>
            <h2>Month by month</h2>
            <ul className="paid">
              {months.filter((m) => m.spent || m.month <= today.slice(0, 7)).map((m) => (
                <li key={m.month}>
                  <Link href={`/app/review?month=${m.month}`}>{monthName(m.month, "long", false)}</Link>
                  <span>{m.spent > 0 && m.left < 0 && <span className="small error">{round(-m.left)} over </span>}<strong>{round(m.spent)}</strong></span>
                  <div className="track" aria-hidden="true"><i className={m.left < 0 ? "past" : ""} style={{ width: `${(m.spent / most) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2>Where it went</h2>
            <ul className="paid">
              {cats.map((c) => (
                <li key={c.id}>
                  <span>{c.name} <span className="small mute">{Math.round((c.spent / total) * 100)}%{c.over > 0 && `, over its limit in ${c.over} ${c.over === 1 ? "month" : "months"}`}</span></span>
                  <strong>{round(c.spent)}</strong>
                  <div className="track" aria-hidden="true"><i style={{ width: `${(c.spent / cats[0]!.spent) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </main>
  );
}
