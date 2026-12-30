"use client";
// What this device keeps so that the app is useful without internet.
import type { Waiting } from "./outbox";

const DATA = "data-v1", PAGES = "pages-v1";
const store = () => (typeof caches === "undefined" ? null : caches); // Missing in some private windows.

export async function keepAnswer(url: string, data: unknown) {
  try {
    const cache = await store()?.open(DATA);
    if (!cache) return;
    await cache.put(url, new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } }));
    const all = await cache.keys();
    for (const old of all.slice(0, Math.max(0, all.length - 300))) await cache.delete(old);
  } catch { /* Full, or not allowed: carry on without. */ }
}
export async function keptAnswer(url: string): Promise<unknown> {
  try {
    return await (await (await store()?.open(DATA))?.match(url))?.json();
  } catch {
    return undefined;
  }
}

/** Signing out leaves nothing behind for the next person on this device. */
export async function forgetKept() {
  try {
    await Promise.all([store()?.delete(DATA), store()?.delete(PAGES)]);
    for (const key of ["kept", "budget", "person", "reminders"]) localStorage.removeItem(key);
    await (await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription())?.unsubscribe();
  } catch { /* Nothing was kept. */ }
}

const file = (person: string) => `outbox:${person}`;
export function readWaiting(person: string): Waiting[] {
  try {
    return JSON.parse(localStorage.getItem(file(person)) ?? "[]");
  } catch {
    return [];
  }
}
export function writeWaiting(person: string, items: Waiting[]) {
  if (items.length) localStorage.setItem(file(person), JSON.stringify(items));
  else localStorage.removeItem(file(person));
}

/** Turns on offline use, and brings the kept screens up to date now and then and after each release. */
export async function keepScreens(now = false) {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/sw.js");
    // Installed on a phone: ask it not to clear this app when space runs low.
    if (matchMedia("(display-mode: standalone)").matches) void navigator.storage?.persist?.();
    const [build, at] = (localStorage.getItem("kept") ?? "").split("|");
    if (!now && build === process.env.NEXT_PUBLIC_BUILD && Date.now() - Number(at) < 6 * 3600_000) return;
    (await navigator.serviceWorker.ready).active?.postMessage("keep");
    localStorage.setItem("kept", `${process.env.NEXT_PUBLIC_BUILD}|${Date.now()}`);
  } catch { /* The site works as before, only not offline. */ }
}
