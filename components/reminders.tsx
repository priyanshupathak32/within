"use client";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf, RequestError, useApi } from "@/lib/client";
import { remindersHere, sendTest, turnOff, turnOn, type Here } from "@/lib/reminders-here";
import { useApp } from "./shell";

export function Reminders() {
  const { user } = useApp();
  const { data, reload } = useApi<{ key: string; days: number }>("/me/reminders");
  const [here, setHere] = useState<Here | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const look = useCallback(() => void remindersHere(user.id).then(setHere, () => setHere("no")), [user.id]);
  useEffect(look, [look]);
  const act = async (fn: () => Promise<string>) => {
    setBusy(true); setError(""); setStatus("");
    try { setStatus(await fn()); } catch (e) { setError(e instanceof RequestError ? messageOf(e) : "This browser would not turn on notifications. Check its settings and try again."); }
    look();
    setBusy(false);
  };
  return (
    <section className="panel stack">
      <h2>Reminders</h2>
      <p>Get a notification before a bill, an EMI or a promised repayment is due, and one when the month ends. At most one or two a day, and none at night.</p>
      {here === "install" && <p>On an iPhone or iPad, add Within to your Home Screen first: in Safari, tap Share, then Add to Home Screen. Open it from there and come back to this page.</p>}
      {here === "no" && <p>This browser can’t show notifications. Try Chrome on Android, or the app on an iPhone’s Home Screen.</p>}
      {here === "blocked" && <p>Notifications from Within are blocked on this device. Allow them in your browser or phone settings, then reload this page.</p>}
      {here === "off" && <p><button className="btn" disabled={busy || !data} onClick={() => act(async () => { const now = await turnOn(user.id, data!.key); return now === "on" ? "Reminders are on for this device." : ""; })}>Turn on reminders</button></p>}
      {here === "on" && data && (
        <>
          <label><span>When</span>
            <select value={data.days} disabled={busy} onChange={(e) => { const days = +e.target.value; void act(async () => { await api("/me/reminders", "PATCH", { days }); reload(); return "Saved."; }); }}>
              <option value={0}>On the day</option>
              <option value={1}>The day before</option>
              <option value={3}>3 days before</option>
              <option value={7}>A week before</option>
            </select>
          </label>
          <div className="row">
            <button className="btn plain" disabled={busy} onClick={() => act(async () => { await sendTest(); return "Sent. It should appear in a moment."; })}>Send a test</button>
            <button className="btn plain" disabled={busy} onClick={() => act(async () => { await turnOff(); return "Reminders are off for this device."; })}>Turn off</button>
          </div>
          <p className="small mute">Names and amounts can show on your lock screen. Reminders stop when you sign out, or if you don’t open Within for 30 days.</p>
        </>
      )}
      <p role="status">{status}</p>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
