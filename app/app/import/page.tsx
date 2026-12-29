"use client";
import Link from "next/link";
import { useState } from "react";
import { LoadError, useApp } from "@/components/shell";
import { INCOME } from "@/components/transaction-form";
import type { Summary } from "@/lib/budget";
import { api, dayName, useApi, useSubmit } from "@/lib/client";
import { guesser, type Known } from "@/lib/guess";
import { readStatement, type StatementRow } from "@/lib/statement";

type Row = StatementRow & { to: string };
const SKIP = "skip";
const PAGE = 100;

export default function ImportPage() {
  const { money, today, user } = useApp();
  const cats = useApi<Summary>(`/summary?month=${today.slice(0, 7)}`);
  const history = useApi<{ notes: Known[] }>("/suggestions");
  const { busy, error, setError, run } = useSubmit();
  const [rows, setRows] = useState<Row[]>([]);
  const [unread, setUnread] = useState(0);
  const [shown, setShown] = useState(PAGE);
  const [done, setDone] = useState<{ added: number; skipped: number } | null>(null);
  if (cats.error && !cats.data) return <LoadError message={cats.error} retry={cats.reload} />;
  const options = cats.data?.categories.filter((c) => !c.archived) ?? [];

  const open = (file: File | undefined) => {
    if (!file) return;
    setDone(null);
    setRows([]);
    if (/\.(xlsx?|pdf)$/i.test(file.name)) return setError("That’s an Excel or PDF file. Download the statement as CSV, or open it in a spreadsheet and save it as CSV.");
    if (file.size > 3_000_000) return setError("That file is too large. Export a shorter period, such as three months.");
    run(async () => {
      // Banks also export in older encodings; those are never valid UTF-8.
      const bytes = await file.arrayBuffer();
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1252").decode(bytes); }
      let s;
      try { s = readStatement(text, user.currency === "USD"); } catch (e) { return setError((e as Error).message); }
      if (s.rows.length > 2000) return setError(`This file has ${s.rows.length} payments. Import up to 2,000 at a time.`);
      const guess = guesser(history.data?.notes ?? [], options);
      const named = new Map(options.map((c) => [c.name.toLowerCase(), c.id]));
      setRows(s.rows.map((r) => ({ ...r, to: r.income ? INCOME : named.get(r.category.toLowerCase()) ?? guess(r.note) ?? "" })));
      setUnread(s.unread);
      setShown(PAGE);
    });
  };

  // Rows with the same description belong together, so one choice settles them all.
  const choose = (i: number, to: string) => setRows((all) => all.map((r, j) => (j === i || (r.note && r.note === all[i]!.note && r.income === all[i]!.income && (!r.to || r.to === all[i]!.to)) ? { ...r, to } : r)));
  const open_ = rows.filter((r) => !r.to).length;
  const ready = rows.filter((r) => r.to && r.to !== SKIP);
  const save = () => run(async () => {
    setDone(await api("/transactions/import", "POST", { items: ready.map((r) => ({ categoryId: r.to === INCOME ? null : r.to, amount: r.amount, spentOn: r.spentOn, note: r.note })) }));
    setRows([]);
    history.reload(); // The next file can use the categories just chosen.
  });

  return (
    <main className="page">
      <h1>Import a bank statement</h1>
      <p className="mute">Download your statement from your bank as a CSV file, then choose it here. It’s read on this device, and nothing is saved until you check the list.</p>
      {/* Guesses need the categories and history, so a file cannot be chosen before both arrive. */}
      {!cats.data || (!history.data && !history.error) ? <p className="mute" style={{ marginTop: 24 }}>Loading…</p> : <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); open(e.dataTransfer.files[0]); }}>
        <span>{rows.length ? "Choose a different CSV file" : "Choose a CSV file"}</span>
        <input type="file" accept=".csv,text/csv,text/plain,.txt" disabled={busy} onChange={(e) => { open(e.target.files?.[0]); e.target.value = ""; }} />
      </label>}
      {error && <p className="error" role="alert">{error}</p>}
      {done && (
        <div className="stack" role="status" style={{ marginTop: 24 }}>
          <h2>{done.added ? `${done.added} added` : "Nothing new to add"}</h2>
          {done.skipped > 0 && <p>{done.skipped} {done.skipped === 1 ? "was" : "were"} already here, so {done.skipped === 1 ? "it was" : "they were"} left out.</p>}
          <p><Link className="btn" href="/app">See this month</Link></p>
        </div>
      )}
      {rows.length > 0 && (
        <section style={{ marginTop: 28 }}>
          <h2>Check {rows.length} {rows.length === 1 ? "payment" : "payments"}</h2>
          {unread > 0 && <p className="error small">{unread} dated {unread === 1 ? "line has" : "lines have"} no amount this app could read, and {unread === 1 ? "is" : "are"} not listed.</p>}
          {open_ > 0 && (
            <label className="rest"><span>{open_} still {open_ === 1 ? "needs" : "need"} a category. Put all of them in:</span>
              <select value="" onChange={(e) => { const to = e.target.value; setRows((all) => all.map((r) => (r.to ? r : { ...r, to }))); }}>
                <option value="" disabled>Choose…</option>
                {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value={SKIP}>Don’t import</option>
              </select>
            </label>
          )}
          <ul className="cards">
            {rows.slice(0, shown).map((r, i) => (
              <li key={i} className={r.to ? undefined : "todo"}>
                <div><strong>{r.income ? "+" : ""}{money(r.amount)}</strong><p className="small mute">{dayName(r.spentOn)}{r.note && `, ${r.note}`}</p></div>
                <select aria-label={`Category for ${money(r.amount)}${r.note ? `, ${r.note}` : ""}`} value={r.to} onChange={(e) => choose(i, e.target.value)}>
                  <option value="" disabled>Choose…</option>
                  {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  <option value={INCOME}>Income</option>
                  <option value={SKIP}>Don’t import</option>
                </select>
              </li>
            ))}
          </ul>
          {rows.length > shown && <p style={{ marginTop: 16 }}><button className="btn plain" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</button></p>}
          <div className="save">
            <button className="btn" disabled={busy || !ready.length} onClick={save}>{busy ? "Importing…" : `Import ${ready.length}`}</button>
            {open_ > 0 && <span className="small">{open_} without a category will be left out.</span>}
          </div>
        </section>
      )}
    </main>
  );
}
