"use client";
import { evenOut, type Paid } from "@/lib/budget";
import { useApp } from "./shell";

/** Who paid what this month, and what would make it even. */
export function WhoPaid({ paid }: { paid: Paid[] }) {
  const { people, money } = useApp();
  const members = people.filter((p) => p.role);
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? "Someone who left";
  const spent = (id: string) => paid.find((p) => p.id === id)?.spent ?? 0;
  const rows = [...members.map((m) => ({ id: m.id as string | null, spent: spent(m.id) })), ...paid.filter((p) => !members.some((m) => m.id === p.id))].sort((a, b) => b.spent - a.spent);
  const most = Math.max(1, ...rows.map((r) => r.spent));
  const moves = evenOut(paid, members.map((m) => m.id));
  if (members.length < 2 && rows.length < 2) return null;
  return (
    <section className="block">
      <h2>Who paid</h2>
      <ul className="paid">
        {rows.map((r) => (
          <li key={r.id ?? "gone"}>
            <span>{name(r.id)}</span><strong>{money(r.spent)}</strong>
            <div className="track" aria-hidden="true"><i style={{ width: `${(r.spent / most) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
      {members.length > 1 && (
        <p style={{ marginTop: 16 }}>
          {moves.length ? <>To split it evenly: {moves.map((m, i) => <span key={i}>{i > 0 && ", "}<strong>{name(m.from)} gives {name(m.to)} {money(m.amount)}</strong></span>)}.</> : "Everyone has paid the same."}
        </p>
      )}
    </section>
  );
}
