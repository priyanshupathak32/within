"use client";
import { useState } from "react";
import { ConfirmButton, PlanNav } from "@/components/plan";
import { LoadError, useApp } from "@/components/shell";
import { TransactionForm } from "@/components/transaction-form";
import { parseMoney, plainMoney, type Repeat, type Summary } from "@/lib/budget";
import { api, dayName, useApi, useSubmit } from "@/lib/client";

const perMonth = { week: 52 / 12, month: 1, year: 1 / 12 };

export default function RepeatingPage() {
  const { money, today } = useApp();
  const { data, error, reload } = useApi<{ repeats: Repeat[] }>("/repeats");
  const cats = useApi<Summary>(`/summary?month=${today.slice(0, 7)}`);
  const [status, setStatus] = useState("");
  const names = new Map(cats.data?.categories.map((c) => [c.id, c.name]));
  if (error && !data) return <LoadError message={error} retry={reload} />;

  const live = data?.repeats.filter((r) => r.nextOn) ?? [];
  const bills = Math.round(live.filter((r) => r.categoryId).reduce((t, r) => t + r.amount * perMonth[r.every], 0) / 100) * 100;
  return (
    <main className="page">
      <PlanNav />
      <h1>Repeating</h1>
      <p className="mute">
        {!data ? "Loading…" : live.length ? `Bills and subscriptions come to about ${money(bills)} a month. Each one is recorded for you on its date.` : "Add rent, EMIs, subscriptions or your salary once. Each is recorded for you on its date."}
      </p>
      <ul className="cards">
        {live.map((r) => <Row key={`${r.id}:${r.amount}`} r={r} name={r.categoryId ? names.get(r.categoryId) ?? "" : "Income"} reload={reload} />)}
      </ul>
      {cats.data && (
        <section className="panel">
          <h2 style={{ marginBottom: 14 }}>Add a repeating payment</h2>
          <TransactionForm startRepeat="month" options={cats.data.categories.filter((c) => !c.archived)}
            onSaved={(s) => { setStatus(s.message ?? "Saved."); reload(); }} />
          <p role="status" style={{ marginTop: 12 }}>{status}</p>
        </section>
      )}
    </main>
  );
}

function Row({ r, name, reload }: { r: Repeat; name: string; reload: () => void }) {
  const { money } = useApp();
  const { busy, error, setError, run } = useSubmit();
  const [amount, setAmount] = useState(plainMoney(r.amount));
  const title = r.note || name;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const minor = parseMoney(amount);
    if (!minor) return setError("Enter an amount above zero.");
    run(async () => { await api(`/repeats/${r.id}`, "PATCH", { amount: minor }); reload(); });
  };
  return (
    <li>
      <div>
        <strong>{title}</strong>
        <p className="small mute">
          {r.note && `${name}. `}{money(r.amount)} every {r.every}. Next on {dayName(r.nextOn!)}{r.times ? `, ${r.times - r.done} left` : ""}.
        </p>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <form className="row" onSubmit={save} noValidate>
        <input aria-label={`Amount for ${title}`} inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        {parseMoney(amount) !== r.amount && <button className="btn" disabled={busy}>Save</button>}
        <ConfirmButton label={`Stop ${title}`} disabled={busy} onConfirm={() => run(async () => { await api(`/repeats/${r.id}`, "DELETE"); reload(); })}>Stop</ConfirmButton>
      </form>
    </li>
  );
}
