"use client";
import { useState } from "react";
import { ConfirmButton } from "@/components/plan";
import { useApp } from "@/components/shell";
import type { Budget } from "@/lib/budgets";
import { api, dayName, useApi, useSubmit } from "@/lib/client";

type Details = { people: { id: string; name: string; email: string | null; role: string | null }[]; invites: { id: string; email: string | null; expiresAt: string }[] };

export default function SharingPage() {
  const { budgets } = useApp();
  const shared = budgets.filter((b) => !b.personal);
  return (
    <main className="page">
      <h1>Shared budgets</h1>
      <p className="mute" style={{ marginBottom: 28 }}>
        Run a budget with family, a partner or flatmates. Everyone in it sees and edits the same limits, payments, goals and balances. Your personal budget stays private.
      </p>
      {shared.map((b) => <Card key={b.id} b={b} />)}
      <NewBudget />
    </main>
  );
}

function Card({ b }: { b: Budget }) {
  const { user, budget, openBudget, reloadBudgets } = useApp();
  const { data, error, reload } = useApi<Details>(`/budgets/${b.id}`);
  const { busy, error: failed, run } = useSubmit();
  const owner = b.role === "owner";
  const people = data?.people.filter((p) => p.role) ?? [];
  // Leaving the budget on screen has to land somewhere the person can still see.
  const gone = async () => { if (budget.id === b.id) openBudget(user.id); await reloadBudgets(); };
  return (
    <section className="panel">
      <div className="row between">
        <h2>{b.name}</h2>
        {budget.id === b.id ? <span className="mute">Open now</span> : <button className="btn" aria-label={`Open ${b.name}`} onClick={() => openBudget(b.id)}>Open</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="cards" aria-label={`People in ${b.name}`}>
        {people.map((p) => (
          <li key={p.id}>
            <div><strong>{p.name}{p.id === user.id && " (you)"}</strong><p className="small mute">{p.role === "owner" ? "Owner" : "Member"}{p.email !== p.name && `, ${p.email}`}</p></div>
            {owner && p.id !== user.id && (
              <ConfirmButton label={`Remove ${p.name}`} disabled={busy} onConfirm={() => run(async () => { await api(`/budgets/${b.id}/members/${p.id}`, "DELETE"); reload(); })}>Remove</ConfirmButton>
            )}
          </li>
        ))}
        {data?.invites.map((i) => (
          <li key={i.id}>
            <div><strong>{i.email ?? "Invitation link"}</strong><p className="small mute">Not used yet. Works until {dayName(i.expiresAt.slice(0, 10))}.</p></div>
            <button className="btn plain" disabled={busy} aria-label={`Cancel invitation ${i.email ?? "link"}`} onClick={() => run(async () => { await api(`/budgets/${b.id}/invites/${i.id}`, "DELETE"); reload(); })}>Cancel</button>
          </li>
        ))}
      </ul>
      {owner && <Invite b={b} reload={reload} />}
      {failed && <p className="error" role="alert">{failed}</p>}
      <div className="row" style={{ marginTop: 18 }}>
        {owner ? (
          <ConfirmButton label={`Delete for everyone: ${b.name}`} disabled={busy} onConfirm={() => run(async () => { await api(`/budgets/${b.id}`, "DELETE"); await gone(); })}>Delete for everyone</ConfirmButton>
        ) : (
          <ConfirmButton label={`Leave this budget: ${b.name}`} disabled={busy} onConfirm={() => run(async () => { await api(`/budgets/${b.id}/members/${user.id}`, "DELETE"); await gone(); })}>Leave this budget</ConfirmButton>
        )}
        <span className="small mute">{owner ? "Erases it and everything in it." : "What you recorded stays in it."}</span>
      </div>
    </section>
  );
}

function Invite({ b, reload }: { b: Budget; reload: () => void }) {
  const [email, setEmail] = useState("");
  const [link, setLink] = useState("");
  const [status, setStatus] = useState("");
  const { busy, error, run } = useSubmit();
  const invite = (to?: string) => run(async () => {
    setLink("");
    setStatus("");
    const r = await api(`/budgets/${b.id}/invites`, "POST", to ? { email: to } : {});
    reload();
    if (to) { setEmail(""); return setStatus(`Invitation sent to ${to}.`); }
    setLink(r.link);
    await navigator.clipboard?.writeText(r.link).then(() => setStatus("Link copied. It works once, for 7 days."), () => setStatus("Copy the link below. It works once, for 7 days."));
  });
  return (
    <div className="stack" style={{ gap: 10, marginTop: 18 }}>
      <form className="row" style={{ flexWrap: "nowrap", alignItems: "end" }} onSubmit={(e) => { e.preventDefault(); if (email.trim()) invite(email.trim()); }}>
        <label style={{ flex: 1 }}><span>Invite by email</span><input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <button className="btn" disabled={busy}>Send</button>
      </form>
      <p><button className="btn plain" disabled={busy} onClick={() => invite()}>Copy an invitation link</button> <span className="small mute">to send on WhatsApp or SMS</span></p>
      {link && <input readOnly aria-label="Invitation link" value={link} onFocus={(e) => e.target.select()} />}
      <p role="status">{status}</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

function NewBudget() {
  const { user, today, budgets, openBudget, reloadBudgets } = useApp();
  const [name, setName] = useState("");
  const [copy, setCopy] = useState(false);
  const { busy, error, setError, run } = useSubmit();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Give the budget a name.");
    run(async () => {
      const { id } = await api("/budgets", "POST", { name, currency: user.currency, ...(copy ? { copyLimitsFrom: today.slice(0, 7) } : {}) });
      await reloadBudgets();
      openBudget(id);
    });
  };
  return (
    <section className="panel">
      <form className="stack" onSubmit={submit} noValidate>
        <h2>{budgets.length > 1 ? "Start another" : "Start one"}</h2>
        <label><span>Name</span><input maxLength={40} autoComplete="off" placeholder="Home" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="tick"><input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} /><span>Start with a copy of my personal limits</span></label>
        {error && <p className="error" role="alert">{error}</p>}
        <p><button className="btn" disabled={busy}>Create shared budget</button></p>
      </form>
    </section>
  );
}
