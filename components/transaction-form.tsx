"use client";
import { useId, useMemo, useRef, useState } from "react";
import { parseMoney, plainMoney, type Every } from "@/lib/budget";
import { api, dayName, newId, useApi, useSubmit } from "@/lib/client";
import { guesser, type Known } from "@/lib/guess";
import type { Entry } from "@/lib/outbox";
import { useApp } from "./shell";
import { FriendSplit, ME, sharesOf, SplitRows, work, type Shares } from "./split";

export type Transaction = { id: string; categoryId: string | null; amount: number; spentOn: string; note: string; paidBy?: string | null; split?: Record<string, number> | null; lend?: { contactId: string; amount: number }[] | null };
type Option = { id: string; name: string };
/** `waiting` means it is kept on this device for now. */
export type Saved = { transaction?: Transaction; message?: string; waiting?: boolean };
/** Stands for "no category" in form controls. */
export const INCOME = "income";

/** One form for spending, income and anything that repeats. */
export function TransactionForm({ options, editing, startRepeat = "", onSaved, children }: {
  options: Option[];
  editing?: Transaction;
  startRepeat?: Every | "";
  onSaved: (s: Saved) => void;
  children?: React.ReactNode;
}) {
  const { today, money, user, people, budget, save } = useApp();
  const members = people.filter((p) => p.role);
  const [paidBy, setPaidBy] = useState(editing ? editing.paidBy ?? "" : user.id);
  const canPay = members.some((p) => p.id === paidBy);
  const { busy, error, setError, run } = useSubmit();
  const [amount, setAmount] = useState(editing ? plainMoney(editing.amount) : "");
  const [category, setCategory] = useState(editing ? editing.categoryId ?? INCOME : "");
  const [picked, setPicked] = useState(!!editing); // A person's choice always beats a guess.
  const [note, setNote] = useState(editing?.note ?? "");
  const [date, setDate] = useState(editing?.spentOn ?? ""); // Empty means today, whenever it is saved.
  const [repeat, setRepeat] = useState<Every | "">(startRepeat);
  const [times, setTimes] = useState("");
  const [learned, setLearned] = useState<Known[]>([]);
  const history = useApi<{ notes: Known[] }>(editing ? null : "/suggestions");
  const guess = useMemo(() => guesser([...(history.data?.notes ?? []), ...learned], options), [history.data, learned, options]);
  const id = useRef(newId()); // Kept across retries, so a lost reply cannot double an entry.
  const amountBox = useRef<HTMLInputElement>(null);
  const group = useId();
  const income = category === INCOME;
  const { personal } = budget;
  // With friends in a personal budget; between its members in a shared one.
  const nobody: Shares = personal ? { in: [ME], typed: {} } : { in: members.map((p) => p.id), typed: {} };
  const [shares, setShares] = useState<Shares | null>(editing?.split ? sharesOf(editing.split) : null);
  const [payer, setPayer] = useState(ME); // Of a bill split with friends.
  const canSplit = !income && !repeat && (personal ? !editing : members.length > 1);
  const split = canSplit ? shares : null;

  const typeNote = (text: string) => {
    setNote(text);
    if (picked) return;
    const found = guess(text);
    if (found) setCategory(found);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const minor = parseMoney(amount);
    if (!category) return setError("Choose a category.");
    if (!minor) {
      amountBox.current?.focus();
      return setError("Enter an amount above zero, like 250 or 99.50.");
    }
    const count = times.trim() ? Number(times) : null;
    if (repeat && count !== null && (!Number.isInteger(count) || count < 1 || count > 1000)) return setError("Enter how many payments as a whole number, like 12.");
    const on = date || today;
    let mine = minor, extra: Partial<Entry> = {};
    if (split) {
      const each = work(minor, split);
      if (!split.in.length) return setError("Choose who this was for.");
      if (!each) return setError(`The shares don’t add up to ${money(minor)}.`);
      const friends = split.in.filter((x) => x !== ME);
      if (!personal) {
        const everyone = split.in.length === members.length && members.every((p) => each[p.id] !== undefined) && !split.in.some((x) => split.typed[x]?.trim());
        extra = { split: everyone ? null : each };
      } else if (friends.length) {
        if (!each[ME]) return setError("None of this is your own spending. Add it under People instead.");
        mine = each[ME];
        const from = friends.includes(payer) ? payer : ME;
        extra = { lend: from === ME ? friends.filter((x) => each[x]).map((x) => ({ contactId: x, amount: each[x]! })) : [{ contactId: from, amount: -mine }] };
      }
    } else if (editing?.split) extra = { split: null };
    const body = { categoryId: income ? null : category, amount: mine, note, ...(canPay ? { paidBy } : {}), ...extra };
    run(async () => {
      if (editing) return onSaved(await api(`/transactions/${editing.id}`, "PATCH", { ...body, spentOn: on }));
      let saved: Saved;
      if (repeat) {
        const { recorded } = await api("/repeats", "POST", { ...body, id: id.current, every: repeat, startsOn: on, times: count, today });
        saved = { message: `${money(minor)} repeats every ${repeat}${recorded ? "" : ` from ${dayName(on)}`}.${recorded ? ` ${recorded === 1 ? "The first is" : `${recorded} are`} recorded.` : ""}` };
      } else {
        const entry = { ...body, spentOn: on, id: id.current };
        saved = { waiting: !(await save(entry)), transaction: entry };
      }
      if (note.trim() && !income) setLearned((l) => [...l, { note: note.trim().toLowerCase(), categoryId: category }]);
      id.current = newId();
      setAmount("");
      setNote("");
      setTimes("");
      setShares(null);
      setPayer(ME);
      setRepeat(startRepeat);
      setPicked(false);
      amountBox.current?.focus();
      onSaved(saved);
    });
  };

  const verb = repeat ? "Add repeating" : income ? "Add income" : "Add expense";
  return (
    <form onSubmit={submit} noValidate>
      <fieldset>
        <legend className="label">Category</legend>
        <div className="chips">
          {[...options, { id: INCOME, name: "Income" }].map((o) => (
            <label key={o.id} className={o.id === INCOME ? "in" : undefined}>
              <input type="radio" name={group} checked={category === o.id} onChange={() => { setCategory(o.id); setPicked(true); }} />
              <span>{o.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className={editing ? "fields" : "fields full"}>
        <label><span>Amount</span>
          <input ref={amountBox} className="money" inputMode="decimal" autoComplete="off" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="wide" style={{ order: editing ? 1 : undefined }}><span>Note (optional)</span>
          <input maxLength={200} autoComplete="off" value={note} onChange={(e) => typeNote(e.target.value)} />
        </label>
        <label><span>{repeat ? "First date" : "Date"}</span>
          <input type="date" min="2000-01-01" max="2100-12-31" value={date || today} onChange={(e) => setDate(e.target.value)} />
        </label>
        {!editing && (
          <label><span>Repeats</span>
            <select value={repeat} onChange={(e) => setRepeat(e.target.value as Every | "")}>
              {!startRepeat && <option value="">Never</option>}
              <option value="week">Every week</option>
              <option value="month">Every month</option>
              <option value="year">Every year</option>
            </select>
          </label>
        )}
        {members.length > 1 && (
          <label><span>{income ? "Received by" : "Paid by"}</span>
            <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {!canPay && <option value={paidBy}>{people.find((p) => p.id === paidBy)?.name ?? "Someone who left"}</option>}
              {members.map((p) => <option key={p.id} value={p.id}>{p.id === user.id ? "Me" : p.name}</option>)}
            </select>
          </label>
        )}
        {repeat && (
          <label><span>Payments (optional)</span>
            <input inputMode="numeric" autoComplete="off" placeholder="No end" value={times} onChange={(e) => setTimes(e.target.value)} />
          </label>
        )}
        {!editing && !split && <button className="btn" disabled={busy}>{busy ? "Saving…" : verb}</button>}
      </div>
      {canSplit && (
        <div style={{ marginTop: 14 }}>
          <button type="button" className="link" aria-expanded={!!split} onClick={() => { setShares(split ? null : nobody); setPayer(ME); }}>
            {split ? (personal ? "Don’t split" : "Split equally between everyone") : personal ? "Split with friends" : "Split another way"}
          </button>
          {split && (
            <div className="split stack">
              {personal
                ? <FriendSplit shares={split} set={setShares} total={parseMoney(amount)} payer={payer} setPayer={setPayer} />
                : <SplitRows people={people.filter((p) => p.role || editing?.split?.[p.id] !== undefined).map((p) => ({ id: p.id, name: p.id === user.id ? "Me" : p.name }))} shares={split} set={setShares} total={parseMoney(amount)} />}
            </div>
          )}
          {split && !editing && <p style={{ marginTop: 14 }}><button className="btn" disabled={busy}>{busy ? "Saving…" : verb}</button></p>}
        </div>
      )}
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
