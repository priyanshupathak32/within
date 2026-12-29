"use client";
import { useState } from "react";
import { parseMoney } from "@/lib/budget";
import { api, RequestError, useSubmit } from "@/lib/client";
import { useApp } from "./shell";

const starters = ["Groceries", "Eating out", "Rent", "Bills", "Transport", "Shopping", "Health", "Fun"];

export function Setup({ month, done }: { month: string; done: () => void }) {
  const { user, money, budget } = useApp();
  const [rows, setRows] = useState(starters.map((name) => ({ name, limit: "" })));
  const { busy, error, setError, run } = useSubmit();
  const edit = (i: number, patch: object) => setRows(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  const total = rows.reduce((t, r) => t + (parseMoney(r.limit) ?? 0), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = rows.filter((r) => r.limit.trim());
    if (!chosen.length) return setError("Enter a limit for at least one category.");
    const bad = chosen.find((r) => parseMoney(r.limit) === null || !r.name.trim());
    if (bad) return setError(bad.name.trim() ? `Check the limit for ${bad.name}.` : "Give every category with a limit a name.");
    run(async () => {
      for (const r of chosen)
        await api("/categories", "POST", { name: r.name, limit: parseMoney(r.limit), from: month }).catch((e) => {
          // Already saved by an earlier try that failed part-way.
          if (!(e instanceof RequestError && e.status === 409)) throw e;
        });
      done();
    });
  };

  return (
    <main className="page">
      <h1>{budget.personal ? "Set your monthly limits" : `Set limits for ${budget.name}`}</h1>
      <p className="mute">Fill in the ones you use and rename any of them. Rows without a limit are skipped.</p>
      <form className="stack" style={{ marginTop: 24, maxWidth: 560 }} onSubmit={submit} noValidate>
        <div className="setup">
          <span className="label">Category</span><span className="label">Limit ({budget.personal ? user.currency : budget.currency})</span>
          {rows.map((r, i) => [
            <input key={`n${i}`} aria-label={`Category ${i + 1}`} maxLength={40} value={r.name} onChange={(e) => edit(i, { name: e.target.value })} />,
            <input key={`l${i}`} aria-label={`Limit for ${r.name || `category ${i + 1}`}`} inputMode="decimal" autoComplete="off" value={r.limit} onChange={(e) => edit(i, { limit: e.target.value })} />,
          ])}
        </div>
        <div className="row between">
          <button type="button" className="link" onClick={() => setRows([...rows, { name: "", limit: "" }])}>Add another category</button>
          <strong>{money(total)} a month</strong>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <p><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save limits"}</button></p>
      </form>
    </main>
  );
}
