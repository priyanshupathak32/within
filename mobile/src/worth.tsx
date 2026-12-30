import { useState } from "react";
import { useWindowDimensions, View } from "react-native";
import Svg, { Circle, Line as SvgLine, Polyline } from "react-native-svg";
import { parseMoney, plainMoney } from "../../lib/budget";
import { dayName, monthName, monthOnly } from "./format";
import { Page } from "./page";
import { useApp, useChange, useGet } from "./state";
import { Button, Card, Chips, Confirm, Field, Loading, onBand, Problem, Row, Text, useTheme } from "./ui";

type Account = { id: string; name: string; kind: "own" | "owe"; balance: number; on: string };
type Data = { accounts: Account[]; loans?: { id: string; name: string; balance: number }[]; trend: { month: string; own: number; owe: number; known: number }[] };
const BAD = "Enter a balance like 5000, without a minus sign.";

export function WorthScreen() {
  const { money, today } = useApp();
  const got = useGet<Data>(`/accounts?month=${today.slice(0, 7)}&today=${today}`);
  const { busy, error, setError, change } = useChange();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState<"own" | "owe">("own");
  const heading = (title: string, more?: string) => <><Text kind="h1" color={onBand.ink}>{title}</Text>{more && <Text color={onBand.mute}>{more}</Text>}</>;
  if (!got.data) return <Page top={heading("Net worth")}>{got.error ? <Problem>{got.error}</Problem> : <Loading />}</Page>;
  const { accounts, trend, loans = [] } = got.data;
  const sum = (k: string) => accounts.filter((a) => a.kind === k).reduce((n, a) => n + a.balance, 0) + (k === "owe" ? loans.reduce((n, l) => n + l.balance, 0) : 0);
  const worth = sum("own") - sum("owe");
  const points = trend.filter((p) => p.known).map((p) => ({ month: p.month, worth: p.own - p.owe }));
  const before = points.at(-2), up = before ? worth - before.worth : 0;
  const add = async () => {
    const balance = parseMoney(amount);
    if (!name.trim()) return setError("Give it a name.");
    if (balance === null) return setError(BAD);
    if (await change("/accounts", "POST", { name, kind, balance, on: today })) { setName(""); setAmount(""); }
  };
  return (
    <Page offline={got.offline} top={accounts.length || loans.length
      ? heading(`${money(worth)} net worth`, `You have ${money(sum("own"))} and owe ${money(sum("owe"))}.${up ? ` ${up > 0 ? "Up" : "Down"} ${money(Math.abs(up))} since the end of ${monthOnly(before!.month)}.` : ""}`)
      : heading("Net worth", "Add what you have and what you owe to see where you stand.")}>
      {points.length > 1 && <Trend points={points} />}
      {(["own", "owe"] as const).map((k) => accounts.some((a) => a.kind === k) && (
        <View key={k}><Text kind="h2">{k === "own" ? "What you have" : "What you owe"}</Text>{accounts.filter((a) => a.kind === k).map((a) => <AccountRow key={`${a.id}:${a.balance}`} a={a} />)}</View>
      ))}
      {loans.length > 0 && <View><Text kind="h2">Loans</Text>{loans.map((l) => <Card key={l.id}><Text kind="strong">{l.name}</Text><Text kind="small">{money(l.balance)} still owed. Change it on the website.</Text></Card>)}</View>}
      <View style={{ gap: 12 }}>
        <Text kind="h2">Add an account</Text>
        <Chips label="Is it something you…" value={kind} onPick={setKind} options={[{ id: "own", name: "Have" }, { id: "owe", name: "Owe" }]} />
        <Field label="Name" maxLength={40} placeholder={kind === "own" ? "Savings account" : "Credit card"} value={name} onChangeText={setName} />
        <Field label="Balance" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
        <Problem>{error}</Problem>
        <Button title="Add account" busy={busy} onPress={() => void add()} />
      </View>
    </Page>
  );
}

function AccountRow({ a }: { a: Account }) {
  const { today, money } = useApp();
  const { busy, error, setError, change } = useChange();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(plainMoney(a.balance));
  const save = async () => {
    const balance = parseMoney(amount);
    if (balance === null) return setError(BAD);
    if (await change(`/accounts/${a.id}`, "PATCH", { balance, on: today })) setOpen(false);
  };
  return (
    <Card>
      <Row style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <View style={{ flex: 1 }}><Text kind="strong">{a.name}</Text><Text kind="small">{money(a.balance)}, updated {dayName(a.on)}</Text></View>
        <Button plain title={open ? "Cancel" : "Update"} label={`${open ? "Cancel updating" : "Update"} ${a.name}`} onPress={() => setOpen(!open)} />
      </Row>
      {open && <><Field label={`Balance of ${a.name}`} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} /><Row><Button title="Save" busy={busy} onPress={() => void save()} style={{ flexGrow: 1 }} /><Confirm title="Delete" label={`Delete ${a.name} and its history`} busy={busy} onConfirm={() => void change(`/accounts/${a.id}`, "DELETE")} /></Row></>}
      <Problem>{error}</Problem>
    </Card>
  );
}

/** One line, so no legend: the ends are labelled, and touching it reads out any month. */
function Trend({ points }: { points: { month: string; worth: number }[] }) {
  const t = useTheme();
  const { money } = useApp();
  const width = useWindowDimensions().width - 32;
  const [at, setAt] = useState<number | null>(null);
  const H = 170, side = 10, last = points.length - 1, shown = points[at ?? last]!;
  const low = Math.min(0, ...points.map((p) => p.worth)), span = Math.max(0, ...points.map((p) => p.worth)) - low || 1;
  const x = (i: number) => side + (i * (width - 2 * side)) / last, y = (v: number) => 12 + ((span + low - v) / span) * (H - 24);
  const touch = (px: number) => setAt(Math.max(0, Math.min(last, Math.round(((px - side) / (width - 2 * side)) * last))));
  return (
    <View style={{ gap: 6 }}>
      <Text kind="h2">Over time</Text>
      <Text kind="strong">{monthName(shown.month)}: {money(shown.worth)}</Text>
      <View accessible accessibilityRole="image" accessibilityLabel={`Net worth by month. ${points.map((p) => `${monthName(p.month)}, ${money(p.worth)}`).join("; ")}`}
        onStartShouldSetResponder={() => true} onResponderGrant={(e) => touch(e.nativeEvent.locationX)} onResponderMove={(e) => touch(e.nativeEvent.locationX)}>
        <Svg width={width} height={H} pointerEvents="none">
          <SvgLine x1={0} x2={width} y1={y(0)} y2={y(0)} stroke={t.line} />
          <Polyline points={points.map((p, i) => `${x(i)},${y(p.worth)}`).join(" ")} fill="none" stroke={t.bar} strokeWidth={2} strokeLinejoin="round" />
          <Circle cx={x(at ?? last)} cy={y(shown.worth)} r={5} fill={t.bar} stroke={t.bg} strokeWidth={2} />
        </Svg>
      </View>
      <Row style={{ justifyContent: "space-between" }}><Text kind="small">{monthName(points[0]!.month)}</Text><Text kind="small">{monthName(points[last]!.month)}</Text></Row>
    </View>
  );
}
