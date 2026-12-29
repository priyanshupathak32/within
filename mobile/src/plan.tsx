import { useState } from "react";
import { View } from "react-native";
import { addMonths, monthlyToGoal, parseMoney, plainMoney, type Repeat, type Summary } from "../../lib/budget";
import { EntrySheet } from "./add";
import { dayName, monthName } from "./format";
import { Page } from "./page";
import { useApp, useChange, useGet } from "./state";
import { Button, Card, Chips, Confirm, DatePick, Field, Loading, onBand, Problem, Row, Switch, Text, Track, type Say } from "./ui";

type Part = "limits" | "repeating" | "goals";
export function PlanScreen({ say }: { say: Say }) {
  const [part, setPart] = useState<Part>("limits");
  const Body = { limits: Limits, repeating: Repeating, goals: Goals }[part];
  return (
    <Page top={<Text kind="h1" color={onBand.ink}>Plan</Text>}>
      <Chips<Part> label="Show" value={part} onPick={setPart} options={[{ id: "limits", name: "Limits" }, { id: "repeating", name: "Repeating" }, { id: "goals", name: "Goals" }]} />
      <Body say={say} />
    </Page>
  );
}

type Category = { id: string; name: string; limit: number; carry: boolean; archived: boolean; next: { month: string; limit: number } | null };
function Limits() {
  const { today, money } = useApp();
  const got = useGet<{ categories: Category[] }>(`/categories?month=${today.slice(0, 7)}`);
  const { busy, error, setError, change } = useChange();
  const [name, setName] = useState("");
  const [limit, setLimit] = useState("");
  if (!got.data) return got.error ? <Problem>{got.error}</Problem> : <Loading />;
  const live = got.data.categories.filter((c) => !c.archived), old = got.data.categories.filter((c) => c.archived);
  const add = async () => {
    const amount = parseMoney(limit);
    if (!name.trim()) return setError("Give the category a name.");
    if (amount === null) return setError("Enter a limit like 5000 or 499.50.");
    if (await change("/categories", "POST", { name, limit: amount, from: today.slice(0, 7) })) { setName(""); setLimit(""); }
  };
  return (
    <>
      <View>
        <Text>{money(live.reduce((n, c) => n + c.limit, 0))} a month across {live.length} {live.length === 1 ? "category" : "categories"}.</Text>
        {live.map((c) => <Limit key={`${c.id}:${c.name}:${c.limit}`} c={c} />)}
      </View>
      <View style={{ gap: 12 }}>
        <Text kind="h2">Add a category</Text>
        <Field label="Name" maxLength={40} value={name} onChangeText={setName} />
        <Field label="Monthly limit" keyboardType="decimal-pad" value={limit} onChangeText={setLimit} />
        <Problem>{error}</Problem>
        <Button title="Add category" busy={busy} onPress={() => void add()} />
      </View>
      {old.length > 0 && (
        <View>
          <Text kind="h2">Archived</Text>
          {old.map((c) => <Card key={c.id} style={{ flexDirection: "row", alignItems: "center" }}><Text style={{ flex: 1 }}>{c.name}</Text><Button plain title="Restore" label={`Restore ${c.name}`} busy={busy} onPress={() => void change(`/categories/${c.id}`, "PATCH", { archived: false })} /></Card>)}
        </View>
      )}
    </>
  );
}
function Limit({ c }: { c: Category }) {
  const { today, money } = useApp();
  const { busy, error, setError, change } = useChange();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(c.name);
  const [limit, setLimit] = useState(plainMoney(c.limit));
  const [from, setFrom] = useState(today.slice(0, 7));
  const save = async () => {
    const amount = parseMoney(limit);
    if (amount === null) return setError("Enter a limit like 5000 or 499.50.");
    if (await change(`/categories/${c.id}`, "PATCH", { name, ...(amount !== c.limit ? { limit: amount, from } : {}) })) setOpen(false);
  };
  return (
    <Card>
      <Row style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <View style={{ flex: 1 }}>
          <Text kind="strong">{c.name}</Text>
          <Text kind="small">{money(c.limit)} a month{c.carry ? ", unused moves to the next" : ""}{c.next ? `. ${money(c.next.limit)} from ${monthName(c.next.month)}` : ""}</Text>
        </View>
        <Button plain title={open ? "Cancel" : "Change"} label={`${open ? "Cancel changes to" : "Change"} ${c.name}`} onPress={() => setOpen(!open)} />
      </Row>
      {open && (
        <View style={{ gap: 12 }}>
          <Field label="Name" maxLength={40} value={name} onChangeText={setName} />
          <Field label="Monthly limit" keyboardType="decimal-pad" value={limit} onChangeText={setLimit} />
          <Chips label="New limit starts from" value={from} onPick={setFrom} options={[today.slice(0, 7), addMonths(today.slice(0, 7), 1)].map((m) => ({ id: m, name: monthName(m) }))} />
          <Switch label={`Add what’s left of ${c.name} to next month`} value={c.carry} disabled={busy} onChange={(carry) => void change(`/categories/${c.id}`, "PATCH", { carry, from: today.slice(0, 7) })} />
          <Row><Button title="Save" busy={busy} onPress={() => void save()} style={{ flexGrow: 1 }} /><Confirm title="Remove" label={`Remove ${c.name}`} busy={busy} onConfirm={() => void change(`/categories/${c.id}`, "DELETE")} /></Row>
        </View>
      )}
      <Problem>{error}</Problem>
    </Card>
  );
}

function Repeating({ say }: { say: Say }) {
  const { today, money } = useApp();
  const got = useGet<{ repeats: Repeat[] }>("/repeats");
  const cats = useGet<Summary>(`/summary?month=${today.slice(0, 7)}`);
  const { busy, error, change } = useChange();
  const [adding, setAdding] = useState(false);
  if (!got.data || !cats.data) return got.error ? <Problem>{got.error}</Problem> : <Loading />;
  const names = new Map(cats.data.categories.map((c) => [c.id, c.name]));
  return (
    <View style={{ gap: 14 }}>
      <Text>Rent, EMIs, subscriptions and pay. Each is recorded for you on its date.</Text>
      <View>
        {got.data.repeats.filter((r) => r.nextOn).map((r) => {
          const title = r.note || (r.categoryId ? names.get(r.categoryId) : "Income") || "";
          return (
            <Card key={r.id} style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1 }}><Text kind="strong">{title}</Text><Text kind="small">{money(r.amount)} every {r.every}. Next on {dayName(r.nextOn!)}{r.times ? `, ${r.times - r.done} left` : ""}.</Text></View>
              <Confirm title="Stop" label={`Stop ${title}`} busy={busy} onConfirm={() => void change(`/repeats/${r.id}`, "DELETE")} />
            </Card>
          );
        })}
      </View>
      <Problem>{error}</Problem>
      <Button title="Add a repeating payment" onPress={() => setAdding(true)} />
      {adding && <EntrySheet repeating categories={cats.data.categories} onClose={() => setAdding(false)} say={say} />}
    </View>
  );
}

type Goal = { id: string; name: string; target: number; dueOn: string | null; saved: number };
function Goals() {
  const { today } = useApp();
  const got = useGet<{ goals: Goal[] }>("/goals");
  const { busy, error, setError, change } = useChange();
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [due, setDue] = useState("");
  if (!got.data) return got.error ? <Problem>{got.error}</Problem> : <Loading />;
  const add = async () => {
    const amount = parseMoney(target);
    if (!name.trim()) return setError("Give the goal a name.");
    if (!amount) return setError("Enter how much you want to save.");
    if (await change("/goals", "POST", { name, target: amount, dueOn: due || null })) { setName(""); setTarget(""); setDue(""); }
  };
  return (
    <>
      <View><Text>Money put aside here isn’t counted as spending.</Text>{got.data.goals.map((g) => <GoalRow key={g.id} g={g} />)}</View>
      <View style={{ gap: 12 }}>
        <Text kind="h2">Add a goal</Text>
        <Field label="Saving for" maxLength={40} value={name} onChangeText={setName} />
        <Field label="Target" keyboardType="decimal-pad" value={target} onChangeText={setTarget} />
        <DatePick label="By (optional)" none="No date" value={due} today={today} onPick={setDue} />
        <Problem>{error}</Problem>
        <Button title="Add goal" busy={busy} onPress={() => void add()} />
      </View>
    </>
  );
}
function GoalRow({ g }: { g: Goal }) {
  const { money, today } = useApp();
  const { busy, error, setError, change } = useChange();
  const [amount, setAmount] = useState("");
  const left = g.target - g.saved;
  const move = async (take: boolean) => {
    const minor = parseMoney(amount);
    if (!minor) return setError("Enter an amount above zero.");
    if (await change(`/goals/${g.id}`, "POST", { amount: minor, take })) setAmount("");
  };
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}><Text kind="strong">{g.name}</Text><Text kind="strong">{money(g.saved)} of {money(g.target)}</Text></Row>
      <Track share={g.saved / g.target} />
      <Text kind="small">{left <= 0 ? "You’ve reached this goal." : !g.dueOn ? `${money(left)} to go.` : g.dueOn < today ? `${money(left)} to go. The date, ${monthName(g.dueOn)}, has passed.` : `${money(left)} to go. Put aside ${money(monthlyToGoal(left, today, g.dueOn))} a month to get there by ${monthName(g.dueOn)}.`}</Text>
      <Field label={`Amount for ${g.name}`} hideLabel placeholder="Amount" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      <Row><Button title="Add money" label={`Add money to ${g.name}`} busy={busy} onPress={() => void move(false)} />{g.saved > 0 && <Button plain title="Take out" label={`Take money out of ${g.name}`} busy={busy} onPress={() => void move(true)} />}<Confirm title="Delete" label={`Delete ${g.name}`} busy={busy} onConfirm={() => void change(`/goals/${g.id}`, "DELETE")} /></Row>
      <Problem>{error}</Problem>
    </Card>
  );
}
