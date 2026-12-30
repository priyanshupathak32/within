"use client";
import { useEffect, useRef, useState } from "react";
import { api, dayName, messageOf, useRefresh, useSubmit } from "@/lib/client";
import { useApp } from "./shell";
import { INCOME, TransactionForm, type Transaction } from "./transaction-form";

type Category = { id: string; name: string; archived: boolean };
type Props = { month: string; categories: Category[]; filter: string; setFilter: (id: string) => void; version: number; changed: (message: string, undo?: () => Promise<unknown>) => void };

export function TransactionList({ month, categories, filter, setFilter, version, changed }: Props) {
  const { money, user, people } = useApp();
  const who = (id?: string | null) => (id === user.id ? "you" : people.find((p) => p.id === id)?.name ?? "someone who left");
  const how = (t: Transaction) => {
    if (t.split) return `, for ${Object.keys(t.split).filter((id) => t.split![id]).map(who).join(" and ")}`;
    const lent = t.lend?.reduce((n, l) => n + l.amount, 0) ?? 0;
    return lent > 0 ? `${t.note ? ", " : " "}your share, ${money(lent)} paid for others` : lent < 0 ? `${t.note ? ", " : " "}your share, a friend paid` : "";
  };
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Transaction[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [failed, setFailed] = useState("");
  const [seen, setSeen] = useState(0);
  const more = useSubmit();

  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const base = `/transactions?${new URLSearchParams({ month, category: filter, q: search })}`;
  // Ignores a "Show more" reply that arrives after the list has changed.
  const latest = useRef(0);
  useEffect(() => {
    const ctl = new AbortController();
    latest.current++;
    api(base, "GET", undefined, ctl.signal).then(
      (d) => { setRows(d.transactions); setNext(d.next); setFailed(""); },
      (e) => { if (!ctl.signal.aborted) setFailed(messageOf(e)); },
    );
    return () => ctl.abort();
  }, [base, version, seen]);
  useRefresh(() => setSeen((n) => n + 1));

  const loadMore = () => more.run(async () => {
    const at = latest.current;
    const d = await api(`${base}&cursor=${next}`);
    if (at !== latest.current) return;
    setRows((r) => [...r!, ...d.transactions]);
    setNext(d.next);
  });

  const names = new Map<string | null, string>([[null, "Income"], ...categories.map((c) => [c.id, c.name] as const)]);
  const days = Map.groupBy(rows ?? [], (t) => t.spentOn);
  const remove = async (t: Transaction) => {
    await api(`/transactions/${t.id}`, "DELETE");
    setEditing(null);
    const { id, categoryId, amount, spentOn, note } = t;
    const paidBy = people.some((p) => p.role && p.id === t.paidBy) ? t.paidBy : undefined;
    const split = t.split && Object.keys(t.split).every((x) => people.some((p) => p.role && p.id === x)) ? t.split : undefined;
    changed(`Deleted ${money(t.amount)}.`, () => api("/transactions", "POST", { id, categoryId, amount, spentOn, note, paidBy, split, lend: t.lend ?? undefined }));
  };

  return (
    <section>
      <h2>Transactions</h2>
      <div className="row" style={{ marginTop: 14, flexWrap: "nowrap" }}>
        <input type="search" aria-label="Search notes" placeholder="Search notes" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <select aria-label="Show category" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value={INCOME}>Income</option>
        </select>
      </div>
      {failed && <p className="error" role="alert" style={{ marginTop: 16 }}>{failed}</p>}
      {rows && !rows.length && !failed && (
        <p className="mute" style={{ marginTop: 20 }}>{search || filter ? "Nothing matches." : "Nothing logged this month yet."}</p>
      )}
      {[...days].map(([d, list]) => (
        <div key={d}>
          <h3 className="day">{dayName(d)}</h3>
          <ul className="tx">
            {list.map((t) => (
              <li key={t.id}>
                <button onClick={() => setEditing(t)}>
                  <span>
                    <span className="vh">Edit </span>
                    <strong>{names.get(t.categoryId)}</strong>
                    {t.note && <span className="note"> {t.note}</span>}
                    {people.length > 1 && <span className="note">{t.note ? ", " : " "}{t.categoryId ? "paid by" : "received by"} {who(t.paidBy)}</span>}
                    <span className="note">{how(t)}</span>
                  </span>
                  <strong className={t.categoryId ? undefined : "in"}>{t.categoryId ? "" : "+"}{money(t.amount)}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {next && <p style={{ marginTop: 20 }}><button className="btn plain" disabled={more.busy} onClick={loadMore}>{more.busy ? "Loading…" : "Show more"}</button></p>}
      {more.error && <p className="error" role="alert">{more.error}</p>}
      {editing && (
        <EditDialog key={editing.id} t={editing} close={() => setEditing(null)} remove={remove}
          options={categories.filter((c) => !c.archived || c.id === editing.categoryId)}
          saved={() => { setEditing(null); changed("Saved."); }} />
      )}
    </section>
  );
}

function EditDialog({ t, options, close, saved, remove }: { t: Transaction; options: Category[]; close: () => void; saved: () => void; remove: (t: Transaction) => Promise<void> }) {
  const box = useRef<HTMLDialogElement>(null);
  const del = useSubmit();
  useEffect(() => box.current?.showModal(), []);
  return (
    <dialog ref={box} onClose={close} aria-labelledby="edit-title">
      <h2 id="edit-title" style={{ marginBottom: 16 }}>Edit expense</h2>
      <TransactionForm editing={t} options={options} onSaved={saved}>
        <button type="button" className="btn plain" onClick={() => box.current?.close()}>Cancel</button>
        <button type="button" className="link" style={{ marginInlineStart: "auto" }} disabled={del.busy} onClick={() => del.run(() => remove(t))}>Delete</button>
      </TransactionForm>
      {del.error && <p className="error" role="alert">{del.error}</p>}
    </dialog>
  );
}
