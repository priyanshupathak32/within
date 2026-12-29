import { Pressable, ScrollView, View } from "react-native";
import { addMonths, advice, daysIn, monthView, owed, type Summary, type Transfer } from "../../lib/budget";
import { monthName, monthOnly } from "./format";
import { MonthBar } from "./month";
import { withWaiting } from "../../lib/outbox";
import { Page } from "./page";
import { useApp, useChange, useGet } from "./state";
import { Button, Card, Loading, Meter, onBand, Problem, Row, Text, Track, useTheme } from "./ui";

type Category = { id: string; limit: number; next: { limit: number } | null };

export function ReviewScreen({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const { today, money, budget, waiting } = useApp();
  const t = useTheme();
  const current = today.slice(0, 7);
  const got = useGet<Summary>(`/summary?month=${month}&months=6`);
  const cats = useGet<{ categories: Category[] }>(`/categories?month=${current}`);
  const { busy, error, change } = useChange();
  const bar = <MonthBar month={month} setMonth={setMonth} today={today} />;
  if (!got.data) return <Page top={bar}>{got.error ? <Problem>{got.error}</Problem> : <Loading />}</Page>;

  const data = withWaiting(got.data, waiting.filter((w) => w.budget === (budget.personal ? "" : budget.id)));
  const v = monthView(data), name = monthOnly(month), open = month >= current;
  const lines = [...v.lines].sort((a, b) => a.left - b.left), over = lines.filter((l) => l.left < 0);
  const toGo = daysIn(month) - +today.slice(8), income = data.income.at(-1)!, empty = v.spent === 0;
  const title = empty ? `Nothing recorded in ${name}`
    : v.left < 0 ? `You ${open ? "are" : "went"} ${money(-v.left)} over in ${name}`
    : open ? `You have ${money(v.left)} left in ${name}` : `You finished ${name} with ${money(v.left)} to spare`;
  const now = new Map(cats.data?.categories.map((c) => [c.id, c.next?.limit ?? c.limit]));
  const tips = month < addMonths(current, -1) || month > current ? [] : advice(data, current).filter((a) => {
    const limit = now.get(a.id);
    return limit !== undefined && (a.kind === "raise" ? limit < a.suggested : limit > a.suggested);
  });
  const shown = data.categories.filter((c) => !c.archived || c.spent.some((x) => x > 0));
  const plain = (n: number) => money(Math.round(n / 100) * 100).replace(/^(−?)[^\d]+/, "$1");
  const totals = data.months.map((_, i) => monthView(data, i));
  const used = data.months.map((_, i) => totals[i]!.spent > 0 || data.income[i]! > 0);
  const table: [string, { text: string; over?: boolean }[]][] = [
    ...shown.map((c) => [c.name, c.spent.map((x, i) => ({ text: plain(x), over: x > c.limits[i]! + c.carried[i]! }))] as [string, { text: string; over?: boolean }[]]),
    ["Total spent", totals.map((x) => ({ text: plain(x.spent), over: x.left < 0 }))],
    ...(data.income.some((n) => n > 0) ? [["Income", data.income.map((n) => ({ text: plain(n) }))], ["Kept", data.income.map((n, i) => ({ text: plain(n - totals[i]!.spent) }))]] as [string, { text: string }[]][] : []),
  ];

  return (
    <Page offline={got.offline} top={<>{bar}<Text kind="h1" color={onBand.ink}>{title}</Text>
      {!empty && <Text color={onBand.mute}>
        {over.length ? `${lines.length - over.length} of ${lines.length} categories ${open ? "are" : "stayed"} within their limit. ${over[0]!.name} ${open ? "is" : "went"} furthest over, by ${money(-over[0]!.left)}.` : `Every category ${open ? "is" : "stayed"} within its limit.`}
        {income > 0 ? (income >= v.spent ? ` You ${open ? "have kept" : "kept"} ${money(income - v.spent)} of the ${money(income)} that came in.` : ` You ${open ? "have spent" : "spent"} ${money(v.spent - income)} more than came in.`) : ""}
        {month === current && toGo > 0 ? ` ${toGo} ${toGo === 1 ? "day" : "days"} to go.` : ""}
      </Text>}</>}>
      {!empty && <View><Text kind="h2">Against each limit</Text>{lines.map((l) => <Meter key={l.id} line={l} money={money} />)}</View>}
      {!budget.personal && <WhoPaid data={got.data} setMonth={setMonth} />}
      {tips.length > 0 && (
        <View>
          <Text kind="h2">Limits worth changing</Text>
          {tips.map((a) => (
            <Card key={a.id}>
              <Text><Text kind="strong">{a.name}</Text> {a.kind === "raise" ? `went over in ${a.over} of the last ${a.months} finished months. You spend ${money(a.average)} on average.` : `never went over in the last ${a.months} finished months, and averaged ${money(a.average)}.`}</Text>
              <Button plain busy={busy} title={`${a.kind === "raise" ? "Raise" : "Lower"} to ${money(a.suggested)} from ${monthOnly(addMonths(current, 1))}`} onPress={() => void change(`/categories/${a.id}`, "PATCH", { limit: a.suggested, from: addMonths(current, 1) })} />
            </Card>
          ))}
          <Problem>{error}</Problem>
        </View>
      )}
      {used.some(Boolean) && (
        <View style={{ gap: 10 }}>
          <Text kind="h2">Six months side by side</Text>
          <Text kind="small">Red went over the limit set for that month.</Text>
          <View style={{ flexDirection: "row" }}>
            <View style={{ width: 112 }}>
              <Text kind="strong" style={{ height: 40, paddingTop: 9, fontSize: 14 }}>Category</Text>
              {table.map(([n]) => <View key={n} style={{ height: 43, justifyContent: "center" }}><Text kind="strong" numberOfLines={2} style={{ fontSize: 14, lineHeight: 18, paddingRight: 8 }}>{n}</Text></View>)}
            </View>
            <ScrollView horizontal ref={(el) => el?.scrollToEnd({ animated: false })}>
              {data.months.map((m, i) => (
                <View key={m} style={{ gap: 3, marginLeft: 3 }}>
                  <Text kind="strong" style={{ height: 37, paddingTop: 9, fontSize: 14, textAlign: "right", paddingRight: 10 }}>{monthOnly(m).slice(0, 3)}</Text>
                  {table.map(([n, cells]) => {
                    const c = cells[i]!, red = used[i] && c.over;
                    return (
                      <View key={n} accessible accessibilityLabel={`${n}, ${monthName(m)}: ${used[i] ? c.text : "nothing recorded"}${red ? ", over the limit" : ""}`} style={{ height: 40, minWidth: 76, paddingHorizontal: 10, justifyContent: "center", borderRadius: 4, backgroundColor: red ? t.overFill : t.soft }}>
                        <Text color={red ? "#fff" : used[i] ? t.ink : t.mute} style={{ textAlign: "right", fontSize: 15 }}>{used[i] ? c.text : "–"}</Text>
                      </View>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      )}
    </Page>
  );
}

function WhoPaid({ data, setMonth }: { data: Summary; setMonth: (m: string) => void }) {
  const { people, money, user } = useApp();
  const { busy, error, change } = useChange();
  const last = data.months.length - 1, month = data.months[last]!;
  const paid = data.paid[last] ?? [], settled = data.settled.filter((x) => x.month === month);
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? "Someone who left";
  const members = people.filter((p) => p.role);
  const rows = [...members.map((m) => ({ id: m.id as string | null, spent: paid.find((p) => p.id === m.id)?.spent ?? 0 })), ...paid.filter((p) => !members.some((m) => m.id === p.id))].sort((a, b) => b.spent - a.spent);
  const most = Math.max(1, ...rows.map((r) => r.spent));
  const moves = owed(data, last, people);
  const earlier = data.months.slice(0, last).filter((_, i) => owed(data, i, people).length);
  if (rows.length < 2 && !settled.length && !earlier.length) return null;
  const settle = (m: Transfer) => change("/settlements", "POST", { month, fromPerson: m.from, toPerson: m.to, amount: m.amount, seen: settled.length });
  return (
    <View style={{ gap: 10 }}>
      <Text kind="h2">Who paid</Text>
      {rows.map((r) => (
        <View key={r.id ?? "gone"} style={{ gap: 4 }}>
          <Row style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><Text style={{ flex: 1 }}>{name(r.id)}{r.id === user.id ? " (you)" : ""}</Text><Text kind="strong">{money(r.spent)}</Text></Row>
          <Track share={r.spent / most} />
        </View>
      ))}
      {moves.map((m) => (
        <Card key={m.from + m.to}>
          <Text kind="strong">{name(m.from)} owes {name(m.to)} {money(m.amount)}</Text>
          <Button title="Mark as paid" label={`Mark as paid: ${name(m.from)} to ${name(m.to)}, ${money(m.amount)}`} busy={busy} onPress={() => void settle(m)} />
        </Card>
      ))}
      {settled.map((x) => (
        <Card key={x.id} style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ flex: 1 }}>{name(x.from)} paid {name(x.to)} {money(x.amount)} back</Text>
          <Button plain title="Undo" label={`Undo: ${name(x.from)} to ${name(x.to)}`} busy={busy} onPress={() => void change(`/settlements/${x.id}`, "DELETE")} />
        </Card>
      ))}
      {!moves.length && <Text>{settled.length ? "All settled for this month." : "Nobody owes anything for this month."}</Text>}
      <Problem>{error}</Problem>
      {earlier.length > 0 && (
        <Row><Text>Not settled yet:</Text>{earlier.map((m) => <Pressable key={m} accessibilityRole="link" hitSlop={8} onPress={() => setMonth(m)}><Text style={{ textDecorationLine: "underline" }}>{monthName(m)}</Text></Pressable>)}</Row>
      )}
    </View>
  );
}
