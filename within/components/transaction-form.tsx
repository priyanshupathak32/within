"use client";
import { useId, useRef, useState } from "react";
import { parseMoney, plainMoney } from "@/lib/budget";
import { api, newId, useSubmit } from "@/lib/client";
import { useApp } from "./shell";

export type Transaction = { id: string; categoryId: string; amount: number; spentOn: string; note: string };
type Option = { id: string; name: string };

export function TransactionForm({ options, editing, onSaved, children }: {
  options: Option[];
  editing?: Transaction;
  onSaved: (t: Transaction) => void;
  children?: React.ReactNode;
}) {
  const { today } = useApp();
  const { busy, error, setError, run } = useSubmit();
  const [amount, setAmount] = useState(editing ? plainMoney(editing.amount) : "");
  const [category, setCategory] = useState(editing?.categoryId ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [date, setDate] = useState(editing?.spentOn ?? ""); // Empty means today, whenever it is saved.
  const id = useRef(newId()); // Kept across retries, so a lost reply cannot double an entry.
  const amountBox = useRef<HTMLInputElement>(null);
  const group = useId();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const minor = parseMoney(amount);
    if (!category) return setError("Choose a category.");
    if (!minor) {
      amountBox.current?.focus();
      return setError("Enter an amount above zero, like 250 or 99.50.");
    }
    const body = { categoryId: category, amount: minor, spentOn: date || today, note };
    run(async () => {
      const { transaction } = editing
        ? await api(`/transactions/${editing.id}`, "PATCH", body)
        : await api("/transactions", "POST", { ...body, id: id.current });
      if (!editing) {
        id.current = newId();
        setAmount("");
        setNote("");
        amountBox.current?.focus();
      }
      onSaved(transaction);
    });
  };

  return (
    <form onSubmit={submit} noValidate>
      <fieldset>
        <legend className="label">Category</legend>
        <div className="chips">
          {options.map((o) => (
            <label key={o.id}>
              <input type="radio" name={group} checked={category === o.id} onChange={() => setCategory(o.id)} />
              <span>{o.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="fields">
        <label><span>Amount</span>
          <input ref={amountBox} className="money" inputMode="decimal" autoComplete="off" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="wide" style={{ order: editing ? 1 : undefined }}><span>Note (optional)</span>
          <input maxLength={200} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label><span>Date</span>
          <input type="date" min="2000-01-01" max="2100-12-31" value={date || today} onChange={(e) => setDate(e.target.value)} />
        </label>
        {!editing && <button className="btn" disabled={busy}>{busy ? "Saving…" : "Add expense"}</button>}
      </div>
      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      {editing && (
        <div className="row" style={{ marginTop: 20 }}>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
          {children}
        </div>
      )}
    </form>
  );
}
