"use client";
import { useEffect, useState } from "react";
import { Meters } from "@/components/meters";
import { Setup } from "@/components/setup";
import { LoadError, MonthNav, useApp, useMonth } from "@/components/shell";
import { TransactionForm, type Saved } from "@/components/transaction-form";
import { TransactionList } from "@/components/transaction-list";
import { daysIn, dueIn, monthView, type Repeat, type Summary } from "@/lib/budget";
import { dayName, messageOf, monthName, useApi } from "@/lib/client";

type Toast = { text: string; undo?: () => Promise<unknown> };

export default function MonthPage() {
  const { money, today } = useApp();
  const { month, current } = useMonth();
  const { data, error, reload } = useApi<Summary>(`/summary?month=${month}`);
  const repeats = useApi<{ repeats: Repeat[] }>("/repeats");
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 10_000 : 5_000);
    return () => clearTimeout(t);
  }, [toast]);

  if (error && !data) return <LoadError message={error} retry={reload} />;
  if (!data) return <div className="band" style={{ minHeight: 240 }}><div className="wrap"><MonthNav /><p className="mute">Loading…</p></div></div>;

  const active = data.categories.filter((c) => !c.archived);
  if (!active.length && !data.categories.some((c) => c.spent[0]! > 0) && !data.income[0]) return <Setup month={current} done={reload} />;

  const v = monthView(data);
  const refresh = (t: Toast) => { reload(); repeats.reload(); setVersion((n) => n + 1); setToast(t); };
  const added = ({ transaction: t, message }: Saved) => {
    if (!t) return refresh({ text: message ?? "Saved." });
    const m = t.spentOn.slice(0, 7);
    let text = `Added ${money(t.amount)}.`;
    if (!t.categoryId) text = `Added ${money(t.amount)} of income${m === month ? "" : ` to ${monthName(m)}`}.`;
    else if (m !== month) text = `Added ${money(t.amount)} to ${monthName(m)}.`;
    else {
      const line = v.lines.find((l) => l.id === t.categoryId);
      if (line) {
        const left = line.left - t.amount;
        text += left < 0 ? ` ${line.name} is ${money(-left)} over its limit.` : ` ${line.name} has ${money(left)} left.`;
      }
    }
    refresh({ text });
  };
  const undo = (t: Toast) => t.undo!().then(() => refresh({ text: "Restored." }), (e) => setToast({ text: messageOf(e) }));

  const days = daysIn(month);
  const day = month === current ? +today.slice(8) : month < current ? days : 0;
  const toGo = days - day;
  const due = month >= current ? dueIn(repeats.data?.repeats ?? [], month) : [];
  const bills = due.filter((d) => d.repeat.categoryId).reduce((t, d) => t + d.repeat.amount, 0);
  const free = v.left - bills;
  const income = data.income[0]!;
  const names = new Map(data.categories.map((c) => [c.id, c.name]));
  const spentShare = v.limit ? v.spent / v.limit : v.spent ? 1 : 0;

  return (
    <main>
      <div className="band">
        <div className="wrap">
          <MonthNav />
          <h1>{v.left < 0 ? `${money(-v.left)} over your limits` : `${money(v.left)} left`}</h1>
          <p className="mute" style={{ marginTop: 8 }}>
            {money(v.spent)} spent of {money(v.limit)}{v.carried > 0 && `, which includes ${money(v.carried)} carried over`}
            {month === current && (toGo ? `, with ${toGo} ${toGo === 1 ? "day" : "days"} to go` : ", on the last day")}
          </p>
          <div className="big" aria-hidden="true">
            <i className={v.left < 0 ? "over" : ""} style={{ width: `${Math.min(spentShare, 1) * 100}%` }} />
            {month === current && <b style={{ left: `${(day / days) * 100}%` }} />}
          </div>
          {month === current && (
            <p className="small mute pace">
              The yellow mark is today.{" "}
              {bills > 0 && v.left > 0 && (free > 0 ? `${money(bills)} is for bills still to come. ` : `Bills still to come are ${money(bills)}, which is more than is left. `)}
              {free > 0 && toGo > 0 && `You can spend about ${money(Math.floor(free / (toGo + 1) / 100) * 100)} a day until month end.`}
            </p>
          )}
          {income > 0 && (
            <p className="small mute pace">
              {money(income)} came in this month. {income >= v.spent ? `You’ve kept ${money(income - v.spent)} of it.` : `You’ve spent ${money(v.spent - income)} more than that.`}
            </p>
          )}
        </div>
      </div>
      <div className="add">
        <div className="wrap">
          <h2 className="vh">Add an expense</h2>
          <TransactionForm options={active} onSaved={added} />
        </div>
      </div>
      <div className="wrap cols">
        <section>
          {due.length > 0 && (
            <div className="due">
              <h2>Still to come</h2>
              <ul>
                {due.slice(0, 8).map(({ repeat: r, on }) => (
                  <li key={r.id + on}>
                    <span><strong>{r.note || (r.categoryId ? names.get(r.categoryId) : "Income")}</strong> <span className="small mute">{dayName(on)}</span></span>
                    <strong className={r.categoryId ? undefined : "in"}>{r.categoryId ? "" : "+"}{money(r.amount)}</strong>
                  </li>
                ))}
              </ul>
              {due.length > 8 && <p className="small mute">And {due.length - 8} more.</p>}
            </div>
          )}
          <h2>Limits</h2>
          <Meters lines={v.lines} money={money} onPick={(id) => setFilter(filter === id ? "" : id)} />
        </section>
        <TransactionList key={month} month={month} categories={data.categories} filter={filter} setFilter={setFilter} version={version}
          changed={(text, u) => refresh({ text, undo: u })} />
      </div>
      <div role="status">
        {toast && (
          <div className="toast">
            {toast.text}
            {toast.undo && <button className="link" onClick={() => undo(toast)}>Undo</button>}
          </div>
        )}
      </div>
    </main>
  );
}
