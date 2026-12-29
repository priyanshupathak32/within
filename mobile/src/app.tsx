import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { BackHandler, Linking, Pressable, ScrollView, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { messageOf, WEB } from "./api";
import { MonthScreen } from "./month";
import { MoreScreen } from "./more";
import { PlanScreen } from "./plan";
import { ReviewScreen } from "./review";
import { AppProvider, useApp, useSession } from "./state";
import { Button, Field, Loading, onBand, Problem, Text, useTheme, useToast } from "./ui";
import { WorthScreen } from "./worth";

export function App() {
  return <SafeAreaProvider><StatusBar style="light" /><Root /></SafeAreaProvider>;
}

function Root() {
  const { me, put, error, enter, signIn } = useSession();
  const t = useTheme();
  if (me) return <AppProvider key={me.user.id} me={me} put={put}><Tabs key={me.open} /></AppProvider>;
  if (me === null) return <SignIn signIn={signIn} />;
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 16, backgroundColor: t.bg }}>
      {error ? <><Problem>{error}</Problem><Button title="Try again" onPress={() => void enter()} /></> : <Loading />}
    </View>
  );
}

const TABS = [
  ["Month", "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"],
  ["Review", "M5 20V11M12 20V5M19 20v-6"],
  ["Plan", "M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4"],
  ["Net worth", "M4 17l5-6 4 3 7-9M15 5h5v5"],
  ["Settings", "M12 9a3 3 0 100 6 3 3 0 000-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2"],
] as const;
type Tab = (typeof TABS)[number][0];

function Tabs() {
  const { today, refresh } = useApp();
  const t = useTheme();
  const inset = useSafeAreaInsets();
  const { say, toast } = useToast();
  const [tab, setTab] = useState<Tab>("Month");
  const [month, setMonth] = useState(today.slice(0, 7));
  // Left open into a new month: follow it, unless looking at some other month.
  const current = today.slice(0, 7), was = useRef(current);
  useEffect(() => {
    setMonth((m) => (m === was.current ? current : m));
    was.current = current;
  }, [current]);
  // Android's Back goes to the first tab, then leaves the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (tab === "Month") return false;
      setTab("Month");
      return true;
    });
    return () => sub.remove();
  }, [tab]);
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flex: 1 }}>
        {tab === "Month" && <MonthScreen month={month} setMonth={setMonth} say={say} />}
        {tab === "Review" && <ReviewScreen month={month} setMonth={setMonth} />}
        {tab === "Plan" && <PlanScreen say={say} />}
        {tab === "Net worth" && <WorthScreen />}
        {tab === "Settings" && <MoreScreen say={say} />}
      </View>
      {toast}
      <View accessibilityRole="tablist" style={{ flexDirection: "row", backgroundColor: t.band, paddingBottom: inset.bottom }}>
        {TABS.map(([name, icon]) => {
          const on = tab === name, color = on ? "#fff" : onBand.mute;
          return (
            <Pressable key={name} accessibilityRole="tab" accessibilityLabel={name} accessibilityState={{ selected: on }} aria-selected={on} onPress={() => { setTab(name); refresh(); }}
              style={{ flex: 1, minHeight: 60, alignItems: "center", justifyContent: "center", gap: 3, backgroundColor: on ? "rgba(255,255,255,0.14)" : "transparent" }}>
              <Svg width={24} height={24} viewBox="0 0 24 24"><Path d={icon} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /></Svg>
              <Text color={color} style={{ fontSize: 12, lineHeight: 16 }}>{name}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function SignIn({ signIn }: { signIn: (mode: "login" | "signup", form: object) => Promise<void> }) {
  const t = useTheme();
  const inset = useSafeAreaInsets();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const joining = mode === "signup";
  const go = async () => {
    if (joining && password.length < 10) return setError("Use at least 10 characters for the password.");
    setBusy(true);
    setError("");
    try {
      await signIn(mode, { email: email.trim(), password, ...(joining ? { name } : {}) });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: t.band }} contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 16, paddingTop: inset.top + 24, paddingBottom: inset.bottom + 24 }}>
      <View style={{ backgroundColor: t.bg, borderRadius: 12, padding: 22, gap: 16, width: "100%", maxWidth: 440, alignSelf: "center" }}>
        <Text style={{ fontSize: 22, fontWeight: "800" }}>Within</Text>
        <Text kind="h1">{joining ? "Create your account" : "Sign in"}</Text>
        {joining && <Field label="Name (optional)" autoComplete="name" maxLength={80} value={name} onChangeText={setName} />}
        <Field label="Email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" value={email} onChangeText={setEmail} />
        <Field label={joining ? "Password, at least 10 characters" : "Password"} secureTextEntry autoCapitalize="none" autoComplete={joining ? "new-password" : "current-password"} value={password} onChangeText={setPassword} onSubmitEditing={() => void go()} />
        <Problem>{error}</Problem>
        <Button title={joining ? "Create account" : "Sign in"} busy={busy} disabled={!email.trim() || !password} onPress={() => void go()} />
        <Button plain title={joining ? "I already have an account" : "Create an account"} onPress={() => { setMode(joining ? "login" : "signup"); setError(""); }} />
        {!joining && <Pressable accessibilityRole="link" hitSlop={10} onPress={() => void Linking.openURL(`${WEB}/forgot`)}><Text style={{ textDecorationLine: "underline" }}>Forgot password?</Text></Pressable>}
      </View>
    </ScrollView>
  );
}
