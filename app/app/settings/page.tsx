"use client";
import Link from "next/link";
import { useState } from "react";
import { ConfirmButton } from "@/components/plan";
import { Reminders } from "@/components/reminders";
import { useApp } from "@/components/shell";
import { forgetKept, writeWaiting } from "@/lib/kept";
import { CURRENCIES } from "@/lib/budget";
import { api, inBudget, useSubmit } from "@/lib/client";

export default function SettingsPage() {
  const { user, budget } = useApp();
  return (
    <main className="page">
      <h1>Settings</h1>
      <p className="mute" style={{ marginBottom: 28, overflowWrap: "anywhere" }}>Signed in as {user.email}</p>
      <Profile />
      <section className="panel stack">
        <h2>Shared budgets</h2>
        <p>Run a budget together with family, a partner or flatmates.</p>
        <p><Link className="btn plain" href="/app/sharing">Manage shared budgets</Link></p>
      </section>
      <section className="panel stack">
        <h2>Your data</h2>
        {!budget.personal && <p>This is about <strong>{budget.name}</strong>, the budget now on screen.</p>}
        <p>Bring in payments from your bank, or download everything you’ve recorded as a CSV file for Excel or Google Sheets.</p>
        <p className="row"><Link className="btn plain" href="/app/import">Import a statement</Link><a className="btn plain" href={`/api/v1${inBudget("/export")}`} download>Download transactions</a></p>
      </section>
      <Reminders />
      <Password />
      <Leave />
      <p className="small mute row"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></p>
    </main>
  );
}

function Profile() {
  const { user, setUser } = useApp();
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useSubmit();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setSaved(false);
    run(async () => { setUser((await api("/me", "PATCH", body)).user); setSaved(true); });
  };
  return (
    <section className="panel">
      <form className="stack" onSubmit={submit}>
        <h2>Profile</h2>
        <label><span>Name</span><input name="name" autoComplete="name" maxLength={80} defaultValue={user.name} /></label>
        <label><span>Currency</span>
          <select name="currency" defaultValue={user.currency} key={user.currency}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <p className="mute small">Changing currency changes the symbol. Amounts are not converted.</p>
        <label><span>UPI ID (optional)</span><input name="upi" maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="name@bank" defaultValue={user.upi ?? ""} /></label>
        <p className="mute small">Added to payment reminders you send from People.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="row"><button className="btn" disabled={busy}>Save</button><span role="status">{saved && "Saved."}</span></p>
      </form>
    </section>
  );
}

function Password() {
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useSubmit();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setSaved(false);
    run(async () => { await api("/me", "PATCH", body); form.reset(); setSaved(true); });
  };
  return (
    <section className="panel">
      <form className="stack" method="post" onSubmit={submit}>
        <h2>Change password</h2>
        <label><span>Current password</span><input name="currentPassword" type="password" autoComplete="current-password" required maxLength={200} /></label>
        <label><span>New password, at least 10 characters</span><input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <p><button className="btn" disabled={busy}>Change password</button></p>
        <p role="status">{saved && "Password changed. Your other devices are signed out."}</p>
      </form>
    </section>
  );
}

function Leave() {
  const [open, setOpen] = useState(false);
  const out = useSubmit();
  const del = useSubmit();
  const { user, waiting } = useApp();
  const leave = async () => { writeWaiting(user.id, []); await forgetKept(); location.assign("/"); };
  const signOut = () => out.run(async () => { await api("/auth/logout", "POST"); await leave(); });
  const remove = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    del.run(async () => { await api("/me", "DELETE", body); await leave(); });
  };
  return (
    <section className="panel stack">
      <h2>Leave</h2>
      {waiting.length > 0 && <p>{waiting.length} {waiting.length === 1 ? "expense hasn’t" : "expenses haven’t"} been sent yet. Signing out loses {waiting.length === 1 ? "it" : "them"}.</p>}
      <div className="row">
        {waiting.length > 0
          ? <ConfirmButton label="Sign out and lose unsent expenses" disabled={out.busy} onConfirm={signOut}>Sign out</ConfirmButton>
          : <button className="btn plain" disabled={out.busy} onClick={signOut}>Sign out</button>}
        {!open && <button className="btn plain" onClick={() => setOpen(true)}>Delete account</button>}
      </div>
      {out.error && <p className="error" role="alert">{out.error}</p>}
      {open && (
        <form className="stack" method="post" onSubmit={remove}>
          <p>This erases your account and your personal budget. A shared budget you own passes to the person who has been in it longest. It can’t be undone, so download your transactions first if you want them.</p>
          <label><span>Password</span><input name="currentPassword" type="password" autoComplete="current-password" required maxLength={200} /></label>
          {del.error && <p className="error" role="alert">{del.error}</p>}
          <div className="row">
            <button className="btn danger" disabled={del.busy}>Delete everything</button>
            <button type="button" className="btn plain" onClick={() => setOpen(false)}>Keep my account</button>
          </div>
        </form>
      )}
    </section>
  );
}
