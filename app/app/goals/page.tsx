"use client";
import { useState } from "react";
import { ConfirmButton, PlanNav } from "@/components/plan";
import { LoadError, useApp } from "@/components/shell";
import { monthlyToGoal, parseMoney, plainMoney } from "@/lib/budget";
import { api, monthName, useApi, useSubmit } from "@/lib/client";

type Goal = { id: string; name: string; target: number; dueOn: string | null; saved: number };

export default function GoalsPage() {
  const { money } = useApp();
  const { data, error, reload } = useApi<{ goals: Goal[] }>("/goals");
  if (error && !data) return <LoadError message={error} retry={reload} />;
  const total = data?.goals.reduce((t, g) => t + g.saved, 0) ?? 0;
  return (
    <main className="page">
      <PlanNav />
      <h1>Goals</h1>
      <p className="mute">{!data ? "Loading…" : data.goals.length ? `${money(total)} put aside so far. This isn’t counted as spending.` : "Save up for something: a trip, a phone, an emergency fund."}</p>
      <ul className="cards">{data?.goals.map((g) => <Row key={g.id} g={g} reload={reload} />)}</ul>
      {data && (
        <section className="panel">
          <h2 style={{ marginBottom: 14 }}>Add a goal</h2>
          <GoalForm key={data.goals.length} done={reload} />
        </section>
      )}
    </main>
  );
}

function Row({ g, reload }: { g: Goal; reload: () => void }) {
  const { money, today } = useApp();
  const { busy, error, setError, run } = useSubmit();
  const [amount, setAmount] = useState("");
  const [editing, setEditing] = useState(false);
  const left = g.target - g.saved;
  const late = g.dueOn && g.dueOn < today;
  const move = (take: boolean) => {
    const minor = parseMoney(amount);
    if (!minor) return setError("Enter an amount above zero.");
    run(async () => { await api(`/goals/${g.id}`, "POST", { amount: minor, take }); setAmount(""); reload(); });
  };
  if (editing) return <li className="tall"><GoalForm goal={g} done={() => { setEditing(false); reload(); }} cancel={() => setEditing(false)} /></li>;
  return (
    <li className="tall">
      <div className="row between"><strong>{g.name}</strong><strong>{money(g.saved)} of {money(g.target)}</strong></div>
      <div className="track" aria-hidden="true"><i style={{ width: `${Math.min(100, (g.saved / g.target) * 100)}%` }} /></div>
      <p className="small mute">
        {left <= 0 ? "You’ve reached this goal." : !g.dueOn ? `${money(left)} to go.`
          : late ? `${money(left)} to go. The date, ${monthName(g.dueOn)}, has passed.`
          : `${money(left)} to go. Put aside ${money(monthlyToGoal(left, today, g.dueOn))} a month to get there by ${monthName(g.dueOn)}.`}
      </p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); move(false); }} noValidate>
        <input aria-label={`Amount for ${g.name}`} placeholder="Amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <button className="btn" disabled={busy}>Add money</button>
        {g.saved > 0 && <button type="button" className="btn plain" disabled={busy} onClick={() => move(true)}>Take out</button>}
        <button type="button" className="btn plain" aria-label={`Edit ${g.name}`} onClick={() => setEditing(true)}>Edit</button>
        <ConfirmButton label={`Delete ${g.name}`} disabled={busy} onConfirm={() => run(async () => { await api(`/goals/${g.id}`, "DELETE"); reload(); })}>Delete</ConfirmButton>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}

function GoalForm({ goal, done, cancel }: { goal?: Goal; done: () => void; cancel?: () => void }) {
  const { today } = useApp();
  const { busy, error, setError, run } = useSubmit();
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? plainMoney(goal.target) : "");
  const [due, setDue] = useState(goal?.dueOn ?? "");
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const minor = parseMoney(target);
    if (!name.trim()) return setError("Give the goal a name.");
    if (!minor) return setError("Enter how much you want to save.");
    run(async () => {
      await api(goal ? `/goals/${goal.id}` : "/goals", goal ? "PATCH" : "POST", { name, target: minor, dueOn: due || null });
      done();
    });
  };
  return (
    <form onSubmit={submit} noValidate>
      <div className="trio">
        <label><span>Saving for</span><input maxLength={40} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label><span>Target</span><input inputMode="decimal" autoComplete="off" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        <label><span>By (optional)</span><input type="date" min={goal ? undefined : today} max="2100-12-31" value={due} onChange={(e) => setDue(e.target.value)} /></label>
      </div>
      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn" disabled={busy}>{goal ? "Save goal" : "Add goal"}</button>
        {cancel && <button type="button" className="btn plain" onClick={cancel}>Cancel</button>}
      </div>
    </form>
  );
}
