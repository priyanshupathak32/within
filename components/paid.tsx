"use client";
import Link from "next/link";
import { owed, type Summary, type Transfer } from "@/lib/budget";
import { api, monthName, useSubmit } from "@/lib/client";
import { useApp } from "./shell";

/** Who paid what this month, who owes whom, and marking it as paid back. */
export function WhoPaid({ data, reload }: { data: Summary; reload: () => void }) {
  const { people, money, user } = useApp();
  const { busy, error, run } = useSubmit();
  const last = data.months.length - 1;
  const month = data.months[last]!;
  const paid = data.paid[last] ?? [];
  const settled = data.settled.filter((s) => s.month === month);
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? "Someone who left";
  const members = people.filter((p) => p.role);
  const rows = [
    ...members.map((m) => ({ id: m.id as string | null, spent: paid.find((p) => p.id === m.id)?.spent ?? 0 })),
    ...paid.filter((p) => !members.some((m) => m.id === p.id)),
  ].sort((a, b) => b.spent - a.spent);
  const most = Math.max(1, ...rows.map((r) => r.spent));
  const moves = owed(data, last, people);
  const earlier = data.months.slice(0, last).map((m, i) => ({ month: m, moves: owed(data, i, people) })).filter((e) => e.moves.length);
  if (rows.length < 2 && !settled.length && !earlier.length) return null;

  const settle = (t: Transfer) => run(async () => {
    try {
      await api("/settlements", "POST", { month, fromPerson: t.from, toPerson: t.to, amount: t.amount, seen: settled.length });
    } finally {
      reload(); // After a clash too, so that the message sits beside the current state.
    }
  });
  const undo = (id: string) => run(async () => {
    try { await api(`/settlements/${id}`, "DELETE"); } finally { reload(); }
  });

  return (
    <section className="block">
      <h2>Who paid</h2>
      <ul className="paid">
        {rows.map((r) => (
          <li key={r.id ?? "gone"}>
            <span>{name(r.id)}{r.id === user.id && " (you)"}</span><strong>{money(r.spent)}</strong>
            <div className="track" aria-hidden="true"><i style={{ width: `${(r.spent / most) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
      <ul className="cards">
        {moves.map((m) => (
          <li key={m.from + m.to}>
            <div><strong>{name(m.from)} owes {name(m.to)} {money(m.amount)}</strong><p className="small mute">So that everyone has paid their share for {monthName(month, "long", false)}</p></div>
            <button className="btn" disabled={busy} aria-label={`Mark as paid: ${name(m.from)} to ${name(m.to)}, ${money(m.amount)}`} onClick={() => settle(m)}>Mark as paid</button>
          </li>
        ))}
        {settled.map((s) => (
          <li key={s.id}>
            <div>{name(s.from)} paid {name(s.to)} {money(s.amount)} back</div>
            <button className="btn plain" disabled={busy} aria-label={`Undo: ${name(s.from)} to ${name(s.to)}, ${money(s.amount)}`} onClick={() => undo(s.id)}>Undo</button>
          </li>
        ))}
      </ul>
      {!moves.length && <p style={{ marginTop: 14 }}>{settled.length ? "All settled for this month." : "Nobody owes anything for this month."}</p>}
      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      {earlier.length > 0 && (
        <p style={{ marginTop: 14 }}>
          Not settled yet: {earlier.map((e, i) => <span key={e.month}>{i > 0 && ", "}<Link href={`/app/review?month=${e.month}`}>{monthName(e.month)}</Link></span>)}
        </p>
      )}
    </section>
  );
}
