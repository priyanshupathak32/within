import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text as RNText, TextInput, useColorScheme, View,
  type TextInputProps, type TextProps, type ViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Line } from "../../lib/budget";
import { addMonths, daysIn } from "../../lib/budget";
import { monthName, weekday } from "./format";

const light = { bg: "#ffffff", soft: "#f5f0f6", ink: "#231529", mute: "#675a6d", line: "#ded3e1", edge: "#a797ad", band: "#3b1c46", bar: "#7d4a92", near: "#a86400", over: "#c8301c", overFill: "#d93a24", button: "#5b2a6c", in: "#17655c", inFill: "#17655c" };
const dark: typeof light = { bg: "#161019", soft: "#221927", ink: "#f1eaf3", mute: "#b3a5b8", line: "#3d3044", edge: "#6b5a73", band: "#2b1434", bar: "#b58ac8", near: "#efae4b", over: "#ff8068", overFill: "#c23a27", button: "#7d4a92", in: "#6fcabd", inFill: "#24756b" };
export const onBand = { ink: "#fbf5fc", mute: "#d3bfda" };
export const useTheme = () => (useColorScheme() === "dark" ? dark : light);

type Kind = "h1" | "h2" | "strong" | "small";
export function Text({ kind, color, style, ...rest }: TextProps & { kind?: Kind; color?: string }) {
  const t = useTheme();
  return <RNText accessibilityRole={kind === "h1" || kind === "h2" ? "header" : undefined} {...rest} style={[s.text, kind && s[kind], { color: color ?? (kind === "small" ? t.mute : t.ink) }, style]} />;
}

export function Button({ title, onPress, plain, danger, busy, label, disabled, style }: {
  title: string; onPress: () => void; plain?: boolean; danger?: boolean; busy?: boolean; label?: string; disabled?: boolean; style?: ViewProps["style"];
}) {
  const t = useTheme();
  const off = busy || disabled;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={({ pressed }) => [s.button, plain ? { borderColor: t.edge } : { backgroundColor: danger ? t.overFill : t.button, borderColor: "transparent" }, (pressed || off) && { opacity: 0.6 }, style]}>
      <Text kind="strong" color={plain ? t.ink : "#fff"}>{title}</Text>
    </Pressable>
  );
}

/** Asks once more in place, so a slip of the thumb deletes nothing. */
export function Confirm({ title, label, onConfirm, busy }: { title: string; label: string; onConfirm: () => void; busy?: boolean }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), 5_000);
    return () => clearTimeout(timer);
  }, [sure]);
  return <Button plain={!sure} danger={sure} busy={busy} title={sure ? "Sure?" : title} label={sure ? `Sure? ${label}` : label} onPress={() => (sure ? (setSure(false), onConfirm()) : setSure(true))} />;
}

export function Field({ label, style, hideLabel, ...rest }: TextInputProps & { label: string; hideLabel?: boolean }) {
  const t = useTheme();
  return (
    <View style={[{ gap: 5 }, style]}>
      {!hideLabel && <Text kind="strong" style={{ fontSize: 14 }}>{label}</Text>}
      <TextInput accessibilityLabel={label} placeholderTextColor={t.mute} selectionColor={t.bar} {...rest}
        style={[s.input, { color: t.ink, borderColor: t.edge, backgroundColor: t.bg }]} />
    </View>
  );
}

export function Chips<T extends string>({ label, options, value, onPick }: { label: string; options: { id: T; name: string; income?: boolean }[]; value: T | null; onPick: (id: T) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text kind="strong" style={{ fontSize: 14 }}>{label}</Text>
      <View style={s.wrap}>
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable key={o.id} accessibilityRole="radio" accessibilityLabel={o.name} accessibilityState={{ checked: on }} aria-checked={on} onPress={() => onPick(o.id)}
              style={[s.chip, { borderColor: on ? "transparent" : t.edge, backgroundColor: on ? (o.income ? t.inFill : t.button) : t.bg }]}>
              <Text color={on ? "#fff" : o.income ? t.in : t.ink} style={{ fontSize: 15 }}>{o.name}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Switch({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: value, disabled }} aria-checked={value} disabled={disabled} onPress={() => onChange(!value)} style={s.tick}>
      <View style={[s.box, { borderColor: value ? t.button : t.edge, backgroundColor: value ? t.button : "transparent" }]}>{value && <Text color="#fff" style={{ fontSize: 14, lineHeight: 18 }}>✓</Text>}</View>
      <Text kind="small" style={{ flex: 1 }}>{label.replace(/ of .* to /, " to ")}</Text>
    </Pressable>
  );
}

export const Row = ({ style, ...rest }: ViewProps) => <View {...rest} style={[s.row, style]} />;
export function Card({ style, ...rest }: ViewProps) {
  const t = useTheme();
  return <View {...rest} style={[s.item, { borderColor: t.line }, style]} />;
}
export function Track({ share, color }: { share: number; color?: string }) {
  const t = useTheme();
  return <View style={[s.track, { backgroundColor: t.soft }]}><View style={{ height: "100%", borderRadius: 3, width: `${Math.max(0, Math.min(1, share)) * 100}%`, backgroundColor: color ?? t.bar }} /></View>;
}
export function Problem({ children }: { children?: string }) {
  const t = useTheme();
  return children ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" color={t.over} style={{ fontWeight: "600" }}>{children}</Text> : null;
}

/** Every bar shares one scale: the upright line is the limit, the track ends at 150%. */
export function Meter({ line: l, money }: { line: Line; money: (n: number) => string }) {
  const t = useTheme();
  const share = l.limit > 0 ? l.spent / l.limit : l.spent > 0 ? 1.5 : 0;
  const past = Math.min(Math.max(share - 1, 0), 0.5);
  const state = l.left < 0 ? `${money(-l.left)} over` : `${money(l.left)} left`;
  return (
    <Card accessible accessibilityLabel={`${l.name}, ${state}, ${money(l.spent)} of ${money(l.limit)}`}>
      <Row style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <Text kind="strong" style={{ flex: 1 }}>{l.name}</Text>
        <Text kind="strong" color={l.state === "over" ? t.over : l.state === "near" ? t.near : t.ink} style={{ maxWidth: "62%", textAlign: "right" }}>{state}</Text>
      </Row>
      <View style={{ height: 14 }}>
        <View style={{ position: "absolute", width: "66.67%", height: 14, borderRadius: 3, backgroundColor: t.soft }} />
        <View style={{ position: "absolute", width: `${(Math.min(share, 1) * 200) / 3}%`, height: 14, borderRadius: 3, backgroundColor: l.state === "near" ? t.near : t.bar }} />
        {past > 0 && <View style={{ position: "absolute", left: "66.67%", width: `${Math.max((past * 200) / 3, 1)}%`, height: 14, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: t.overFill }} />}
        <View style={{ position: "absolute", left: "66.67%", top: -4, width: 2, height: 22, backgroundColor: t.ink }} />
      </View>
      <Text kind="small">{money(l.spent)} of {money(l.limit)}{l.limit > 0 ? `, ${Math.round(share * 100)}%` : ""}{l.carried > 0 ? `. Includes ${money(l.carried)} carried over` : ""}</Text>
    </Card>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useTheme();
  const inset = useSafeAreaInsets();
  return (
    <Modal animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === "web" ? undefined : "padding"} style={{ flex: 1, backgroundColor: t.bg, paddingTop: inset.top }}>
        <Row style={{ justifyContent: "space-between", flexWrap: "nowrap", paddingHorizontal: 16, paddingVertical: 8 }}>
          <Text kind="h2" style={{ flex: 1 }}>{title}</Text>
          <Button plain title="Close" onPress={onClose} />
        </Row>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: inset.bottom + 32 }}>{children}</ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A month grid of our own: the same on every phone, and nothing native to break. */
export function DatePick({ label, value, today, onPick, none }: { label: string; value: string; today: string; onPick: (d: string) => void; none?: string }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [m, setM] = useState((value || today).slice(0, 7));
  const lead = (weekday(`${m}-01`) + 6) % 7;
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: daysIn(m) }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  const shown = !value ? none ?? "" : value === today ? "Today" : `${+value.slice(8)} ${monthName(value)}`;
  return (
    <View style={{ gap: 6 }}>
      <Text kind="strong" style={{ fontSize: 14 }}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} accessibilityState={{ expanded: open }} aria-expanded={open} onPress={() => { setM((value || today).slice(0, 7)); setOpen(!open); }}
        style={[s.input, { borderColor: t.edge, justifyContent: "center" }]}><Text>{shown}</Text></Pressable>
      {open && (
        <View style={{ borderWidth: 1, borderColor: t.line, borderRadius: 8, padding: 8 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Arrow to="back" label="Earlier month" onPress={() => setM(addMonths(m, -1))} />
            <Text kind="strong">{monthName(m)}</Text>
            <Arrow to="on" label="Later month" onPress={() => setM(addMonths(m, 1))} />
          </Row>
          {Array.from({ length: cells.length / 7 }, (_, w) => (
            <View key={w} style={{ flexDirection: "row" }}>
              {cells.slice(w * 7, w * 7 + 7).map((d, i) => d ? (
                <Pressable key={d} accessibilityRole="button" accessibilityLabel={`${+d.slice(8)} ${monthName(d)}`} accessibilityState={{ selected: d === value }} onPress={() => { onPick(d); setOpen(false); }}
                  style={[s.day, d === value && { backgroundColor: t.button }, d === today && { borderWidth: 1, borderColor: t.edge }]}>
                  <Text color={d === value ? "#fff" : t.ink}>{+d.slice(8)}</Text>
                </Pressable>
              ) : <View key={i} style={s.day} />)}
            </View>
          ))}
          {none !== undefined && !!value && <Button plain title={none} onPress={() => { onPick(""); setOpen(false); }} />}
        </View>
      )}
    </View>
  );
}

export function Arrow({ to, label, onPress, color }: { to: "back" | "on"; label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={s.arrow}>
      <Text color={color} style={{ fontSize: 26, lineHeight: 30 }}>{to === "back" ? "‹" : "›"}</Text>
    </Pressable>
  );
}

/** Says something for a few seconds, with one thing to tap if there is one. */
export type Say = (text: string, action?: { title: string; run: () => void }) => void;
export function useToast() {
  const [now, setNow] = useState<{ text: string; action?: { title: string; run: () => void } } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say: Say = (text, action) => {
    clearTimeout(timer.current);
    setNow({ text, action });
    timer.current = setTimeout(() => setNow(null), action ? 9_000 : 4_500);
  };
  const toast = now && (
    <View style={s.toast} accessibilityLiveRegion="polite" role="status">
      <Text color="#fff" style={{ flexShrink: 1 }}>{now.text}</Text>
      {now.action && <Pressable accessibilityRole="button" hitSlop={12} onPress={() => { now.action!.run(); setNow(null); }}><Text kind="strong" color="#ffb93d">{now.action.title}</Text></Pressable>}
    </View>
  );
  return { say, toast };
}
export const Loading = () => <View style={{ padding: 32 }}><ActivityIndicator accessibilityLabel="Loading" /></View>;

const s = StyleSheet.create({
  text: { flexShrink: 1, minWidth: 0, fontSize: 16, lineHeight: 23, fontVariant: ["tabular-nums"] },
  h1: { fontSize: 32, lineHeight: 37, fontWeight: "800", letterSpacing: -0.5 },
  h2: { fontSize: 21, lineHeight: 26, fontWeight: "700" },
  strong: { fontWeight: "600" },
  small: { fontSize: 14, lineHeight: 20 },
  button: { minHeight: 48, paddingHorizontal: 18, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 17 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, justifyContent: "center", borderWidth: 1, borderRadius: 8 },
  tick: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  box: { width: 22, height: 22, borderWidth: 1.5, borderRadius: 5, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  item: { paddingVertical: 13, gap: 8, borderBottomWidth: 1 },
  track: { height: 14, borderRadius: 3 },
  day: { flex: 1, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  arrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  toast: { position: "absolute", left: 16, right: 16, bottom: 84, flexDirection: "row", gap: 16, alignItems: "center", justifyContent: "space-between", backgroundColor: "#231529", borderColor: "#6b5a73", borderWidth: 1, borderRadius: 8, padding: 14 },
});
