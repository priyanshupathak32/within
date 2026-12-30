"use client";
// Reminders on this device: whether they can work, and turning them on or off.
import { api } from "./client";

export type Here = "no" | "install" | "blocked" | "off" | "on";
const FLAG = "reminders";
const flag = () => { try { return localStorage.getItem(FLAG); } catch { return null; } };

async function subscription() {
  if (!("serviceWorker" in navigator)) return null;
  return (await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription()) ?? null;
}

export async function remindersHere(person: string): Promise<Here> {
  // An iPhone offers notifications only to an app on the Home Screen.
  if (!("PushManager" in window) || !("Notification" in window) || !("serviceWorker" in navigator)) return /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? "install" : "no";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && flag() === person && (await subscription()) ? "on" : "off";
}

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function tell(s: PushSubscription) {
  const { keys } = s.toJSON();
  await api("/me/reminders", "POST", { endpoint: s.endpoint, p256dh: keys!.p256dh, auth: keys!.auth, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

/** Must be called from a tap: browsers ask for permission only then. */
export async function turnOn(person: string, key: string): Promise<Here> {
  if ((await Notification.requestPermission()) !== "granted") return Notification.permission === "denied" ? "blocked" : "off";
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe(); // One made with an older key would be refused.
  await tell(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
  localStorage.setItem(FLAG, person);
  return "on";
}

export async function turnOff() {
  const s = await subscription();
  if (s) {
    await api("/me/reminders", "DELETE", { endpoint: s.endpoint });
    await s.unsubscribe();
  }
  localStorage.removeItem(FLAG);
}

export async function sendTest() {
  await api("/me/reminders/test", "POST", { endpoint: (await subscription())?.endpoint ?? "" });
}

/** After signing in again, or when the browser has changed its address, the server hears of it on the next visit. */
export async function refreshReminders(person: string) {
  try {
    if (flag() !== person || Notification.permission !== "granted") return;
    const s = await subscription();
    if (s) await tell(s);
  } catch { /* The next visit tries again. */ }
}
