import { useState } from "react";
import { Linking, Share, View } from "react-native";
import { CURRENCIES } from "../../lib/budget";
import { api, endSession, messageOf, RequestError, WEB } from "./api";
import { dayName } from "./format";
import { Page } from "./page";
import { useApp, useChange, useGet, type Budget, type Person } from "./state";
import { Button, Card, Chips, Confirm, Field, Loading, onBand, Problem, Row, Switch, Text, type Say } from "./ui";

export function MoreScreen({ say }: { say: Say }) {
  const { user, setUser, budgets, budget, openBudget, waiting, signOut } = useApp();
  const { busy, error, change } = useChange();
  const [name, setName] = useState(user.name);
  const [leaving, setLeaving] = useState(false);
  const unsent = waiting.length;
  return (
    <Page top={<><Text kind="h1" color={onBand.ink}>Settings</Text><Text color={onBand.mute}>{user.email}</Text></>}>
      {budgets.length > 1 && <Chips label="Budget on screen" value={budget.id} onPick={openBudget} options={budgets.map((b) => ({ id: b.id, name: b.name }))} />}
      <Sharing say={say} />
      <View style={{ gap: 12 }}>
        <Text kind="h2">Profile</Text>
        <Field label="Name" maxLength={80} value={name} onChangeText={setName} />
        <Chips label="Currency" value={user.currency} onPick={async (currency) => { const r = await change("/me", "PATCH", { currency }); if (r) setUser(r.user); }} options={CURRENCIES.map((c) => ({ id: c as string, name: c }))} />
        <Problem>{error}</Problem>
        <Button plain title="Save name" busy={busy} disabled={name.trim() === user.name} onPress={async () => { const r = await change("/me", "PATCH", { name }); if (r) { setUser(r.user); say("Saved."); } }} />
      </View>
      <View style={{ gap: 12 }}>
        <Text kind="h2">On the website</Text>
        <Text>Import a bank statement, download your data or change your password.</Text>
        <Button plain title="Open the website" onPress={() => void Linking.openURL(`${WEB}/app/settings`)} />
      </View>
      <View style={{ gap: 12 }}>
        <Text kind="h2">Leave</Text>
        {unsent > 0 ? (
          <><Text>{unsent} {unsent === 1 ? "entry has" : "entries have"} not been sent yet. Signing out loses {unsent === 1 ? "it" : "them"}.</Text><Confirm title="Sign out anyway" label="Sign out and lose unsent entries" onConfirm={() => void signOut()} /></>
        ) : <Button plain title="Sign out" onPress={() => void signOut()} />}
        {leaving ? <DeleteAccount onCancel={() => setLeaving(false)} /> : <Button plain title="Delete account" onPress={() => setLeaving(true)} />}
      </View>
    </Page>
  );
}

function DeleteAccount({ onCancel }: { onCancel: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { signOut } = useApp();
  const go = async () => {
    setBusy(true);
    try {
      await api("/me", "DELETE", { currentPassword: password });
      await signOut();
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return endSession();
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 12 }}>
      <Text>This erases your account and your personal budget, and can’t be undone. A shared budget you own passes to the person who has been in it longest.</Text>
      <Field label="Password" secureTextEntry autoCapitalize="none" autoComplete="current-password" value={password} onChangeText={setPassword} />
      <Problem>{error}</Problem>
      <Row><Button danger title="Delete everything" busy={busy} disabled={!password} onPress={() => void go()} /><Button plain title="Keep my account" onPress={onCancel} /></Row>
    </View>
  );
}

function Sharing({ say }: { say: Say }) {
  const { budgets, budget, user, today, reloadMe, openBudget } = useApp();
  const { busy, error, setError, change } = useChange();
  const [name, setName] = useState("");
  const [copy, setCopy] = useState(false);
  const [link, setLink] = useState("");
  const create = async () => {
    if (!name.trim()) return setError("Give the budget a name.");
    const r = await change("/budgets", "POST", { name, currency: user.currency, ...(copy ? { copyLimitsFrom: today.slice(0, 7) } : {}) });
    if (r) { setName(""); await reloadMe().catch(() => {}); openBudget(r.id); }
  };
  const join = async () => {
    const token = link.match(/token=([\w-]{20,100})/)?.[1];
    if (!token) return setError("Paste the whole invitation link.");
    const r = await change("/invites", "POST", { token, accept: true });
    if (r) { setLink(""); await reloadMe().catch(() => {}); openBudget(r.budget.id); say(`You joined ${r.budget.name}.`); }
  };
  return (
    <View style={{ gap: 14 }}>
      <Text kind="h2">Shared budgets</Text>
      <Text>Everyone in a shared budget sees and edits the same limits, payments, goals and balances. Your personal budget stays private.</Text>
      {!budget.personal && <Manage key={budget.id} b={budget} say={say} />}
      <Field label="Start a shared budget" placeholder="Home" maxLength={40} value={name} onChangeText={setName} />
      <Switch label="Start with a copy of my personal limits" value={copy} onChange={setCopy} />
      <Button plain title="Create shared budget" busy={busy} onPress={() => void create()} />
      <Field label="Have an invitation? Paste its link" autoCapitalize="none" autoCorrect={false} value={link} onChangeText={setLink} />
      <Button plain title="Join" label="Join with this link" busy={busy} onPress={() => void join()} />
      <Problem>{error}</Problem>
    </View>
  );
}

function Manage({ b, say }: { b: Budget; say: Say }) {
  const { user, reloadMe } = useApp();
  const got = useGet<{ people: Person[]; invites: { id: string; email: string | null; expiresAt: string }[] }>(`/budgets/${b.id}`);
  const { busy, error, change } = useChange();
  const owner = b.role === "owner";
  const leave = async (path: string) => { if (await change(path, "DELETE")) await reloadMe().catch(() => {}); };
  const invite = async () => {
    const r = await change(`/budgets/${b.id}/invites`, "POST", {});
    if (r) await Share.share({ message: `Join our budget “${b.name}” on Within: ${r.link}` }).catch(() => say("The link could not be shared. Try again."));
  };
  if (!got.data) return got.error ? <Problem>{got.error}</Problem> : <Loading />;
  return (
    <View style={{ gap: 12 }}>
      <Text kind="strong">People in {b.name}</Text>
      <View>
        {got.data.people.filter((p) => p.role).map((p) => (
          <Card key={p.id} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1 }}><Text kind="strong">{p.name}{p.id === user.id ? " (you)" : ""}</Text><Text kind="small">{p.role === "owner" ? "Owner" : "Member"}</Text></View>
            {owner && p.id !== user.id && <Confirm title="Remove" label={`Remove ${p.name}`} busy={busy} onConfirm={() => void change(`/budgets/${b.id}/members/${p.id}`, "DELETE")} />}
          </Card>
        ))}
        {got.data.invites.map((i) => (
          <Card key={i.id} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1 }}><Text kind="strong">{i.email ?? "Invitation link"}</Text><Text kind="small">Not used yet. Works until {dayName(i.expiresAt.slice(0, 10))}.</Text></View>
            <Button plain title="Cancel" label="Cancel this invitation" busy={busy} onPress={() => void change(`/budgets/${b.id}/invites/${i.id}`, "DELETE")} />
          </Card>
        ))}
      </View>
      <Problem>{error}</Problem>
      {owner ? <><Button title="Invite someone" busy={busy} onPress={() => void invite()} /><Confirm title="Delete for everyone" label={`Delete for everyone: ${b.name}`} busy={busy} onConfirm={() => void leave(`/budgets/${b.id}`)} /></>
        : <Confirm title="Leave this budget" label={`Leave this budget: ${b.name}`} busy={busy} onConfirm={() => void leave(`/budgets/${b.id}/members/${user.id}`)} />}
    </View>
  );
}
