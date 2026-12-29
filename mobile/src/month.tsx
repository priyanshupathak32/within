import { useState } from "react";
import { Pressable, View } from "react-native";
import { addMonths, daysIn, dueIn, monthView, parseMoney, type Repeat, type Summary } from "../../lib/budget";
import { EntrySheet, type Transaction } from "./add";
import { api, messageOf } from "./api";
import { dayName, monthName } from "./format";
import { withWaiting } from "../../lib/outbox";
import { Page } from "./page";
import { useApp, useChange, useGet } from "./state";
import { Arrow, Button, Card, Field, Loading, Meter, onBand, Problem, Row, Text, useTheme, type Say } from "./ui";

export function MonthBar({ month, setMonth, today }: { month: string; setMonth: (m: string) => void; today: string }) {
  return (
    <Row style={{ marginLeft: -12, gap: 2, flexWrap: "nowrap" }}>
      <Arrow to="back" label="Previous month" color={onBand.ink} onPress={() => setMonth(addMonths(month, -1))} />
      <Text kind="strong" color={onBand.ink} style={{ minWidth: 136, textAlign: "center" }}>{monthName(month)}</Text>
      <Arrow to="on" label="Next month" color={onBand.ink} onPress={() => setMonth(addMonths(month, 1))} />
      {month !== today.slice(0, 7) && <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setMonth(today.slice(0, 7))}><Text color={onBand.mute} style={{ textDecorationLine: "underline" }}>Today</Text></Pressable>}
    </Row>
  );
}

export function MonthScreen({ month, setMonth, say }: { month: string; setMonth: (m: string) => void; say: Say }) {
  const { today, money, budget, budgets, waiting, discard, people, user, version } = useApp();
  const t = useTheme();
  const got = useGet<Summary>(`/summary?month=${month}`);
  const list = useGet<{ transactions: Transaction[]; next: string | null }>(`/transactions?month=${month}`);
  const repeats = useGet<{ repeats: Repeat[] }>("/repeats");
  const [sheet, setSheet] = useState<"add" | Transaction | null>(null);
  const [more, setMore] = useState<{ key: string; rows: Transaction[]; next: string | null } | null>(null);
  const [problem, setProblem] = useState("");
  // Refused because the budget is gone for this person: shown in their own, or nobody would ever see it.
  const lost = budget.personal ? waiting.filter((w) => w.budget && !budgets.some((b) => b.id === w.budget)) : [];
  const here = waiting.filter((w) => w.budget === (budget.personal ? "" : budget.id));

  const top = (children: React.ReactNode) => <><MonthBar month={month} setMonth={setMonth} today={today} />{children}</>;
  if (!got.data) return <Page top={top(null)}>{got.error ? <Problem>{got.error}</Problem> : <Loading />}</Page>;
  const data = withWaiting(got.data, here);
  if (!data.categories.length) return <Setup />;

  const v = monthView(data), current = today.slice(0, 7), now = month === current;
  const toGo = daysIn(month) - +today.slice(8);
  const due = month >= current ? dueIn(repeats.data?.repeats ?? [], month) : [];
  const bills = due.filter((d) => d.repeat.categoryId).reduce((n, d) => n + d.repeat.amount, 0);
  const free = v.left - bills, income = data.income[0]!;
  const names = new Map<string | null, string>([[null, "Income"], ...data.categories.map((c) => [c.id, c.name] as const)]);
  const who = (id: string | null) => (id === user.id ? "you" : people.find((p) => p.id === id)?.name ?? "someone who left");

  const key = `${budget.id}:${month}:${version}`;
  const extra = more?.key === key ? more : null;
  const queued = here.filter((w) => w.spentOn.startsWith(month));
  const ids = new Set(queued.map((w) => w.id));
  const rows = [...(list.data?.transactions ?? []), ...(extra?.rows ?? [])].filter((r) => !ids.has(r.id));
  const next = extra ? extra.next : list.data?.next ?? null;
  const loadMore = async () => {
    setProblem("");
    try {
      const d = await api(`/transactions?month=${month}&cursor=${next}`, "GET", undefined, budget.personal ? "" : budget.id);
      setMore({ key, rows: [...(extra?.rows ?? []), ...d.transactions], next: d.next });
    } catch (e) {
      setProblem(messageOf(e));
    }
  };

  return (
    <>
      <Page offline={got.offline} top={top(
        <>
          <Text kind="h1" color={onBand.ink}>{v.left < 0 ? `${money(-v.left)} over your limits` : `${money(v.left)} left`}</Text>
          <Text color={onBand.mute}>{money(v.spent)} spent of {money(v.limit)}{now ? (toGo ? `, with ${toGo} ${toGo === 1 ? "day" : "days"} to go` : ", on the last day") : ""}</Text>
          <View style={{ height: 20, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.18)", marginVertical: 8 }}>
            <View style={{ height: 20, borderRadius: 4, width: `${Math.min(1, v.limit ? v.spent / v.limit : v.spent ? 1 : 0) * 100}%`, backgroundColor: v.left < 0 ? "#ff8a73" : "#fff" }} />
            {now && <View style={{ position: "absolute", top: -5, width: 3, height: 30, backgroundColor: "#ffb93d", left: `${(+today.slice(8) / daysIn(month)) * 100}%` }} />}
          </View>
          {now && (
            <Text kind="small" color={onBand.mute}>
              {"The yellow mark is today. "}
              {bills > 0 && v.left > 0 ? (free > 0 ? `${money(bills)} is for bills still to come. ` : `Bills still to come are ${money(bills)}, which is more than is left. `) : ""}
              {free > 0 && toGo > 0 ? `You can spend about ${money(Math.floor(free / (toGo + 1) / 100) * 100)} a day.` : ""}
            </Text>
          )}
          {income > 0 && <Text kind="small" color={onBand.mute}>{money(income)} came in. {income >= v.spent ? `You’ve kept ${money(income - v.spent)} of it.` : `You’ve spent ${money(v.spent - income)} more than that.`}</Text>}
        </>,
      )} bottom={<Button title="Add expense or income" onPress={() => setSheet("add")} />}>
        {lost.length > 0 && (
          <View style={{ backgroundColor: t.soft, borderRadius: 10, padding: 14, gap: 8 }}>
            <Text kind="h2">Not saved</Text>
            <Text kind="small">You’re no longer in the shared budget {lost.length === 1 ? "this was" : "these were"} meant for.</Text>
            {lost.map((w) => <Row key={w.id} style={{ justifyContent: "space-between" }}><Text style={{ flex: 1 }}>{money(w.amount)} {w.note}</Text><Button plain title="Discard" label={`Discard ${money(w.amount)}`} onPress={() => void discard(w.id)} /></Row>)}
          </View>
        )}
        {queued.length > 0 && (
          <View style={{ backgroundColor: t.soft, borderRadius: 10, padding: 14 }}>
            <Text kind="h2">Waiting to send</Text>
            <Text kind="small">Saved on this phone and already counted above.</Text>
            {queued.map((w) => (
              <Card key={w.id} style={{ borderBottomWidth: 0, paddingBottom: 0 }}>
                <Row style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><Text style={{ flex: 1 }}><Text kind="strong">{names.get(w.categoryId) ?? "Removed category"}</Text> {w.note}</Text><Text kind="strong">{money(w.amount)}</Text></Row>
                {w.problem && <><Problem>{`Not saved: ${w.problem}`}</Problem><Button plain title="Discard" label={`Discard ${money(w.amount)}`} onPress={() => void discard(w.id)} /></>}
              </Card>
            ))}
          </View>
        )}
        {due.length > 0 && (
          <View style={{ backgroundColor: t.soft, borderRadius: 10, padding: 14, gap: 8 }}>
            <Text kind="h2">Still to come</Text>
            {due.slice(0, 8).map(({ repeat: r, on }) => (
              <Row key={r.id + on} style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
                <Text style={{ flex: 1 }}><Text kind="strong">{r.note || names.get(r.categoryId)}</Text> <Text kind="small">{dayName(on)}</Text></Text>
                <Text kind="strong" color={r.categoryId ? undefined : t.in}>{r.categoryId ? "" : "+"}{money(r.amount)}</Text>
              </Row>
            ))}
          </View>
        )}
        <View><Text kind="h2">Limits</Text>{v.lines.map((l) => <Meter key={l.id} line={l} money={money} />)}</View>
        <View>
          <Text kind="h2">Transactions</Text>
          {list.data && !rows.length && <Text kind="small" style={{ paddingTop: 10 }}>Nothing recorded this month yet.</Text>}
          {rows.map((r, i) => (
            <View key={r.id}>
              {r.spentOn !== rows[i - 1]?.spentOn && <Text kind="small" style={{ fontWeight: "600", paddingTop: 16 }}>{dayName(r.spentOn)}</Text>}
              <Pressable accessibilityRole="button" accessibilityHint="Edits this entry" onPress={() => setSheet(r)}>
                <Card style={{ flexDirection: "row" }}>
                  <Text style={{ flex: 1 }}><Text kind="strong">{names.get(r.categoryId)}</Text>{r.note ? <Text kind="small"> {r.note}</Text> : null}{people.length > 1 ? <Text kind="small">{r.note ? ", " : " "}{r.categoryId ? "paid by" : "received by"} {who(r.paidBy)}</Text> : null}</Text>
                  <Text kind="strong" color={r.categoryId ? undefined : t.in}>{r.categoryId ? "" : "+"}{money(r.amount)}</Text>
                </Card>
              </Pressable>
            </View>
          ))}
          <Problem>{problem}</Problem>
          {next && <Button plain title="Show more" onPress={() => void loadMore()} style={{ marginTop: 14 }} />}
        </View>
      </Page>
      {sheet && <EntrySheet categories={data.categories} editing={sheet === "add" ? undefined : sheet} onClose={() => setSheet(null)} say={say} />}
    </>
  );
}

const STARTERS = ["Groceries", "Eating out", "Rent", "Bills", "Transport", "Shopping", "Health", "Fun"];
function Setup() {
  const { today, budget } = useApp();
  const { busy, error, setError, change } = useChange();
  const [limits, setLimits] = useState<Record<string, string>>({});
  const save = async () => {
    const chosen = STARTERS.filter((n) => limits[n]?.trim());
    if (!chosen.length) return setError("Enter a limit for at least one category.");
    const bad = chosen.find((n) => parseMoney(limits[n]!) === null);
    if (bad) return setError(`Check the limit for ${bad}.`);
    for (const name of chosen) if (!(await change("/categories", "POST", { name, limit: parseMoney(limits[name]!), from: today.slice(0, 7) }))) return;
  };
  return (
    <Page top={<Text kind="h1" color={onBand.ink}>{budget.personal ? "Set your monthly limits" : `Set limits for ${budget.name}`}</Text>}>
      <Text>Fill in the ones you use. You can add others later under Plan.</Text>
      {STARTERS.map((n) => <Field key={n} label={n} keyboardType="decimal-pad" placeholder="Monthly limit" value={limits[n] ?? ""} onChangeText={(x) => setLimits({ ...limits, [n]: x })} />)}
      <Problem>{error}</Problem>
      <Button title="Save limits" busy={busy} onPress={() => void save()} />
    </Page>
  );
}
