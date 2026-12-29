"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { keepAnswer, keptAnswer } from "./kept";

export class RequestError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

// Which budget requests are about. Kept per tab, and remembered for next time.
let budget = "";
export const setRequestBudget = (id: string) => { budget = id; };
export function rememberBudget(id: string) {
  try { localStorage.setItem("budget", id); } catch {}
}
export function rememberedBudget() {
  try { return localStorage.getItem("budget") ?? ""; } catch { return ""; }
}
/** These are about the person, or name their budget in the path. */
const PERSONAL = /^\/(auth|me|budgets|invites)\b/;
export const inBudget = (path: string, id = budget) => (id && !PERSONAL.test(path) ? `${path}${path.includes("?") ? "&" : "?"}budget=${id}` : path);

// Whether the server could be reached last time, for the notice at the top.
let offline = false;
const listeners = new Set<() => void>();
function setOffline(now: boolean) {
  if (offline === now) return;
  offline = now;
  listeners.forEach((f) => f());
}
export const useOffline = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => offline, () => false);

// Lists on screen read again when something changed behind their back.
const refreshers = new Set<() => void>();
export const refreshAll = () => refreshers.forEach((f) => f());
/** Calls back when the tab is looked at again, or something was sent from the outbox. */
export function useRefresh(fn: () => void) {
  const latest = useRef(fn);
  useEffect(() => { latest.current = fn; });
  useEffect(() => {
    const go = () => latest.current();
    const look = () => document.visibilityState === "visible" && go();
    refreshers.add(go);
    document.addEventListener("visibilitychange", look);
    return () => { refreshers.delete(go); document.removeEventListener("visibilitychange", look); };
  }, []);
}

const PATIENCE = 15_000;
/** Without a connection, a read answers with what this device last saw; anything else fails with status 0. */
export async function api<T = any>(path: string, method = "GET", body?: unknown, signal?: AbortSignal, about = budget): Promise<T> {
  const url = `/api/v1${inBudget(path, about)}`;
  const read = method === "GET" && !/[?&](cursor|q)=[^&]/.test(url);
  const stop = new AbortController();
  const cancel = () => stop.abort();
  signal?.addEventListener("abort", cancel);
  const timer = setTimeout(cancel, PATIENCE);
  let res: Response, data: any;
  try {
    res = await fetch(url, {
      method,
      signal: stop.signal,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = res.status === 204 ? "" : await res.text();
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  } catch (e) {
    if (signal?.aborted) throw e;
    setOffline(true);
    const kept = read ? await keptAnswer(url) : undefined;
    if (kept !== undefined) return kept as T;
    throw new RequestError("You seem to be offline. Check your connection and try again.", 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
  if (signal?.aborted) throw new RequestError("Cancelled.", 0);
  setOffline(false);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/")) location.assign("/login");
    if (data?.error?.code === "no_budget" && about === budget) {
      rememberBudget(""); // Removed from it, or it was deleted: go back to the personal one.
      location.assign("/app");
    }
    throw new RequestError(data?.error?.message ?? "Something went wrong. Try again.", res.status);
  }
  if (read) void keepAnswer(url, data);
  return data;
}

export const messageOf = (e: unknown) => (e instanceof RequestError ? e.message : "Something went wrong. Try again.");

/** Loads a path and keeps showing the last answer while it reloads. */
export function useApi<T>(path: string | null) {
  const [state, set] = useState<{ path: string | null; data?: T; error?: string }>({ path });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (path === null) return;
    const ctl = new AbortController();
    api<T>(path, "GET", undefined, ctl.signal)
      .then((data) => set({ path, data }))
      .catch((e) => !ctl.signal.aborted && set((s) => ({ path, data: s.path === path ? s.data : undefined, error: messageOf(e) })));
    return () => ctl.abort();
  }, [path, tick]);
  // Others may have changed a shared budget while this tab was in the background.
  useRefresh(() => setTick((t) => t + 1));
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const fresh = state.path === path;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, reload };
}

/** Runs one submit at a time and holds its error message. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

export const monthName = (m: string, style: "long" | "short" = "long", year = true) =>
  new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1).toLocaleDateString("en", { month: style, ...(year ? { year: "numeric" } : {}) });

export const dayName = (d: string) =>
  new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)).toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" });

/** crypto.randomUUID needs https; this also works on a plain-http test address. */
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 15) | 64;
  b[8] = (b[8]! & 63) | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
