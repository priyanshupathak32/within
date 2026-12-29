"use client";
import { useEffect, useState } from "react";
import { PlanNav } from "@/components/plan";
import { LoadError, useApp } from "@/components/shell";
import { addMonths, parseMoney, plainMoney } from "@/lib/budget";
import { api, monthName, useApi, useSubmit } from "@/lib/client";

type Category = { id: string; name: string; limit: number; carry: boolean; archived: boolean; next: { month: string; limit: number } | null };
const BAD = "Enter a limit like 5000 or 499.50.";

export default function LimitsPage() {
  const { money, today } = useApp();
  const current = today.slice(0, 7);
  const [from, setFrom] = useState(current);
  const { data, error, reload } = useApi<{ categories: Category[] }>(`/categories?month=${current}`);
  if (error && !data) return <LoadError message={error} retry={reload} />;
  if (!data) return <main className="page"><PlanNav /><h1>Limits</h1><p className="mute">Loading…</p></main>;

  const active = data.categories.filter((c) => !c.archived);
  const archived = data.categories.filter((c) => c.archived);
  return (
    <main className="page">
      <PlanNav />
      <h1>Limits</h1>
      <p className="mute">{money(active.reduce((t, c) => t + c.limit, 0))} a month across {active.length} {active.length === 1 ? "category" : "categories"}.</p>
      <label style={{ display: "block", maxWidth: 300, margin: "24px 0 12px" }}>
        <span>Changed limits start from</span>
        <select value={from} onChange={(e) => setFrom(e.target.value)}>
          {[current, addMonths(current, 1)].map((m, i) => <option key={m} value={m}>{monthName(m)}{i ? "" : " (this month)"}</option>)}
        </select>
      </label>
      <p className="mute small">Earlier months keep the limits they had. Going over a limit never takes anything from the next month.</p>
      <ul style={{ marginTop: 12 }}>
        {active.map((c) => <Row key={`${c.id}:${c.name}:${c.limit}`} c={c} from={from} reload={reload} />)}
      </ul>
      <h2 style={{ marginTop: 36 }}>Add a category</h2>
      <NewCategory from={from} reload={reload} />
      {archived.length > 0 && (
        <>
          <h2 style={{ marginTop: 36 }}>Archived</h2>
          <p className="mute small">Hidden from new expenses, kept in past months.</p>
          <ul>{archived.map((c) => <Archived key={c.id} c={c} reload={reload} />)}</ul>
        </>
      )}
    </main>
  );
}

function Row({ c, from, reload }: { c: Category; from: string; reload: () => void }) {
  const { money, today } = useApp();
  const [name, setName] = useState(c.name);
  const [limit, setLimit] = useState(plainMoney(c.limit));
  const { busy, error, setError, run } = useSubmit();
  const dirty = name.trim() !== c.name || parseMoney(limit) !== c.limit;
  // Shown at once, and put back only if saving fails.
  const [carry, setCarry] = useState(c.carry);
  useEffect(() => setCarry(c.carry), [c.carry]);
  const toggle = (on: boolean) => {
    setCarry(on);
    run(async () => {
      try {
        await api(`/categories/${c.id}`, "PATCH", { carry: on, from: today.slice(0, 7) });
      } catch (e) {
        setCarry(!on);
        throw e;
      }
      reload();
    });
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseMoney(limit);
    if (amount === null) return setError(BAD);
    run(async () => {
      await api(`/categories/${c.id}`, "PATCH", { name, ...(amount !== c.limit ? { limit: amount, from } : {}) });
      if (from > today.slice(0, 7)) setLimit(plainMoney(c.limit)); // A later limit shows below as upcoming.
      reload();
    });
  };
  return (
    <li>
      <form className="limit" onSubmit={save} noValidate>
        <input aria-label={`Name of ${c.name}`} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label={`Monthly limit for ${c.name}`} inputMode="decimal" autoComplete="off" value={limit} onChange={(e) => setLimit(e.target.value)} />
        <button className="btn" disabled={!dirty || busy}>Save</button>
        <button type="button" className="btn plain" disabled={busy} aria-label={`Remove ${c.name}`}
          onClick={() => run(async () => { await api(`/categories/${c.id}`, "DELETE"); reload(); })}>Remove</button>
        {c.next && (
          <p className="wide small mute">
            Changes to {money(c.next.limit)} in {monthName(c.next.month)}.{" "}
            <button type="button" className="link" disabled={busy} aria-label={`Cancel the change to ${c.name}`}
              onClick={() => run(async () => { await api(`/categories/${c.id}`, "PATCH", { limit: c.limit, from: c.next!.month }); reload(); })}>Cancel change</button>
          </p>
        )}
        <label className="wide tick">
          <input type="checkbox" checked={carry} disabled={busy} aria-label={`Add what’s left of ${c.name} to next month`}
            onChange={(e) => toggle(e.target.checked)} />
          <span>Add what’s left to next month</span>
        </label>
        {error && <p className="wide error" role="alert">{error}</p>}
      </form>
    </li>
  );
}

function NewCategory({ from, reload }: { from: string; reload: () => void }) {
  const [name, setName] = useState("");
  const [limit, setLimit] = useState("");
  const { busy, error, setError, run } = useSubmit();
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseMoney(limit);
    if (!name.trim()) return setError("Give the category a name.");
    if (amount === null) return setError(BAD);
    run(async () => {
      await api("/categories", "POST", { name, limit: amount, from });
      setName("");
      setLimit("");
      reload();
    });
  };
  return (
    <form className="limit" style={{ border: 0 }} onSubmit={add} noValidate>
      <input aria-label="Name" placeholder="Name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      <input aria-label="Monthly limit" placeholder="Monthly limit" inputMode="decimal" autoComplete="off" value={limit} onChange={(e) => setLimit(e.target.value)} />
      <button className="btn" disabled={busy}>Add</button>
      {error && <p className="wide error" role="alert">{error}</p>}
    </form>
  );
}

function Archived({ c, reload }: { c: Category; reload: () => void }) {
  const { busy, error, run } = useSubmit();
  return (
    <li className="row between" style={{ paddingBlock: 12, borderBottom: "1px solid var(--line)" }}>
      <span>{c.name}</span>
      <button className="btn plain" disabled={busy} aria-label={`Restore ${c.name}`}
        onClick={() => run(async () => { await api(`/categories/${c.id}`, "PATCH", { archived: false }); reload(); })}>Restore</button>
      {error && <p className="error" role="alert" style={{ width: "100%" }}>{error}</p>}
    </li>
  );
}
