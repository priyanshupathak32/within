import { useMemo, useState } from "react";
import { parseMoney, plainMoney, type Every, type SummaryCategory } from "../../lib/budget";
import { guesser, type Known } from "../../lib/guess";
import { dayName } from "./format";
import { newId, useApp, useChange, useGet } from "./state";
import { Button, Chips, Confirm, DatePick, Field, Problem, Row, Sheet, type Say } from "./ui";

export type Transaction = { id: string; categoryId: string | null; amount: number; spentOn: string; note: string; paidBy: string | null; split?: Record<string, number> | null; lend?: { contactId: string; amount: number }[] | null };
const INCOME = "income";

/** One form for spending, income and anything that repeats; also edits what is already there. */
export function EntrySheet({ categories, editing, repeating, onClose, say }: {
  categories: SummaryCategory[]; editing?: Transaction; repeating?: boolean; onClose: () => void; say: Say;
}) {
  const { today, money, user, people, save } = useApp();
  const { busy, error, setError, change } = useChange();
  const options = categories.filter((c) => !c.archived || c.id === editing?.categoryId);
  const members = people.filter((p) => p.role);
  const [amount, setAmount] = useState(editing ? plainMoney(editing.amount) : "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [category, setCategory] = useState<string | null>(editing ? editing.categoryId ?? INCOME : null);
  const [picked, setPicked] = useState(!!editing); // A person's choice always beats a guess.
  const [date, setDate] = useState(editing?.spentOn ?? today);
  const [paidBy, setPaidBy] = useState(editing ? editing.paidBy : user.id);
  const [every, setEvery] = useState<Every | "no">(repeating ? "month" : "no");
  const [times, setTimes] = useState("");
  const [id] = useState(newId);
  const history = useGet<{ notes: Known[] }>(editing ? null : "/suggestions");
  const guess = useMemo(() => guesser(history.data?.notes ?? [], options), [history.data, categories]);
  const income = category === INCOME;
  const inBudget = members.some((p) => p.id === paidBy);

  const submit = async () => {
    const minor = parseMoney(amount);
    if (!minor) return setError("Enter an amount above zero, like 250 or 99.50.");
    if (!category) return setError("Choose a category.");
    const body = { categoryId: income ? null : category, amount: minor, note: note.trim(), ...(inBudget && paidBy ? { paidBy } : {}) };
    if (editing) {
      if (await change(`/transactions/${editing.id}`, "PATCH", { ...body, spentOn: date })) { say("Saved."); onClose(); }
      return;
    }
    if (every !== "no") {
      const count = times.trim() ? Number(times) : null;
      if (count !== null && (!Number.isInteger(count) || count < 1 || count > 1000)) return setError("Enter how many payments as a whole number, like 12.");
      const r = await change("/repeats", "POST", { ...body, id, every, startsOn: date, times: count, today });
      if (r) { say(`${money(minor)} repeats every ${every}${r.recorded ? "" : ` from ${dayName(date)}`}.`); onClose(); }
      return;
    }
    await save({ ...body, id, spentOn: date });
    say(`${income ? "Income" : "Expense"} of ${money(minor)} added.`);
    onClose();
  };
  const remove = async () => {
    const t = editing!;
    if (!(await change(`/transactions/${t.id}`, "DELETE"))) return;
    const { id, categoryId, amount, spentOn, note } = t;
    say(`Deleted ${money(t.amount)}.`, { title: "Undo", run: () => void save({ id, categoryId, amount, spentOn, note, ...(inBudget && t.paidBy ? { paidBy: t.paidBy } : {}), ...(t.split ? { split: t.split } : {}), ...(t.lend ? { lend: t.lend } : {}) }) });
    onClose();
  };

  return (
    <Sheet title={editing ? "Edit" : repeating ? "Add a repeating payment" : "Add"} onClose={onClose}>
      <Field label="Amount" keyboardType="decimal-pad" autoFocus={!editing} placeholder="0" value={amount} onChangeText={setAmount} />
      <Field label="Note (optional)" maxLength={200} value={note} onChangeText={(text) => {
        setNote(text);
        const found = picked ? null : guess(text);
        if (found) setCategory(found);
      }} />
      <Chips label="Category" value={category} onPick={(c) => { setCategory(c); setPicked(true); }}
        options={[...options.map((c) => ({ id: c.id, name: c.name })), { id: INCOME, name: "Income", income: true }]} />
      <DatePick label={every === "no" ? "Date" : "First date"} value={date} today={today} onPick={setDate} />
      {members.length > 1 && <Chips label={income ? "Received by" : "Paid by"} value={paidBy} onPick={setPaidBy} options={members.map((p) => ({ id: p.id, name: p.id === user.id ? "Me" : p.name }))} />}
      {!editing && <Chips<Every | "no"> label="Repeats" value={every} onPick={setEvery} options={[...(repeating ? [] : [{ id: "no" as const, name: "Never" }]), { id: "week", name: "Every week" }, { id: "month", name: "Every month" }, { id: "year", name: "Every year" }]} />}
      {every !== "no" && <Field label="Number of payments (optional)" keyboardType="number-pad" placeholder="No end" value={times} onChangeText={setTimes} />}
      <Problem>{error}</Problem>
      <Row>
        <Button title={editing ? "Save changes" : every !== "no" ? "Add repeating" : income ? "Add income" : "Add expense"} busy={busy} onPress={() => void submit()} style={{ flexGrow: 1 }} />
        {editing && <Confirm title="Delete" label="Delete this entry" busy={busy} onConfirm={() => void remove()} />}
      </Row>
    </Sheet>
  );
}
