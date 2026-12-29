import * as Crypto from "expo-crypto";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { today as localToday } from "../../lib/budget";
import { api, clearFiles, endSession, loadToken, messageOf, readFile, RequestError, saveToken, whenSignedOut, writeFile } from "./api";
import { formatMoney } from "./format";
import { Outbox, outcomeOf, type Entry, type Waiting } from "../../lib/outbox";

export type User = { id: string; email: string; name: string; currency: string; emailVerified: boolean };
export type Budget = { id: string; name: string; currency: string; personal: boolean; role: "owner" | "member" };
export type Person = { id: string; name: string; email: string | null; role: string | null; joined: string | null };

type State = {
  user: User; budgets: Budget[]; budget: Budget; people: Person[]; today: string;
  money: (minor: number) => string;
  openBudget: (id: string) => void;
  /** Goes up whenever something changed, so that every screen reads again. */
  version: number; refresh: () => void;
  waiting: Waiting[]; save: (e: Entry) => Promise<void>; discard: (id: string) => Promise<void>;
  reloadMe: () => Promise<void>; setUser: (u: User) => void; signOut: () => Promise<void>;
};
const Context = createContext<State | null>(null);
export const useApp = () => useContext(Context)!;
export const newId = () => Crypto.randomUUID();

type Me = { user: User; budgets: Budget[]; open: string };
const fetchMe = async () => {
  const [{ user }, { budgets }] = await Promise.all([api<{ user: User }>("/me"), api<{ budgets: Budget[] }>("/budgets")]);
  return { user, budgets };
};

/** Decides between signed out, loading and the app itself. */
export function useSession() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState("");
  const put = useCallback((m: Me) => {
    setMe(m);
    void writeFile("me", m);
  }, []);

  const enter = useCallback(async () => {
    setError("");
    const kept = await readFile<Me>("me");
    try {
      const now = await fetchMe();
      const open = kept?.user.id === now.user.id && now.budgets.some((b) => b.id === kept.open) ? kept.open : now.user.id;
      put({ ...now, open });
    } catch (e) {
      // Without signal, carry on with what this phone already knows.
      if (kept && !(e instanceof RequestError && e.status === 401)) setMe(kept);
      else if (!(e instanceof RequestError && e.status === 401)) setError(messageOf(e));
    }
  }, [put]);

  useEffect(() => {
    whenSignedOut(() => {
      void saveToken(null);
      setMe(null);
    });
    void loadToken().then((t) => (t ? enter() : setMe(null)));
  }, [enter]);

  const signIn = useCallback(async (mode: "login" | "signup", form: object) => {
    const r = await api<{ token: string }>(`/auth/${mode}`, "POST", { ...form, client: "mobile" });
    await saveToken(r.token);
    await enter();
  }, [enter]);
  return { me, put, error, enter, signIn };
}

export function AppProvider({ me, put: store, children }: { me: Me; put: (m: Me) => void; children: React.ReactNode }) {
  const { user, budgets } = me;
  const budget = budgets.find((b) => b.id === me.open) ?? budgets[0]!;
  const latest = useRef(me);
  latest.current = me;
  // Kept up to date at once, so that two changes in a row build on each other.
  const put = useCallback((m: Me) => { latest.current = m; store(m); }, [store]);
  const [today, setToday] = useState(localToday);
  const [version, setVersion] = useState(0);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const outbox = useMemo(() => new Outbox({
    read: async () => (await readFile<Waiting[]>(`outbox:${user.id}`)) ?? [],
    write: (items) => writeFile(`outbox:${user.id}`, items),
    changed: setWaiting,
    async send({ budget: about, problem: _, ...body }) {
      try {
        await api("/transactions", "POST", body, about);
        return "sent";
      } catch (e) {
        return outcomeOf(e instanceof RequestError ? e.status : 0, messageOf(e));
      }
    },
  }), [user.id]);
  const ready = useMemo(() => outbox.open(), [outbox]);

  const reloadMe = useCallback(async () => {
    const now = await fetchMe();
    const open = now.budgets.some((b) => b.id === latest.current.open) ? latest.current.open : now.user.id;
    put({ ...now, open });
  }, [put]);
  const openBudget = useCallback((id: string) => put({ ...latest.current, open: id }), [put]);
  const setUser = useCallback((u: User) => put({ ...latest.current, user: u, budgets: latest.current.budgets.map((b) => (b.personal ? { ...b, currency: u.currency } : b)) }), [put]);

  // On opening, on coming back, and every half minute while waiting: send
  // what is queued, record bills that came due, and read again.
  const catchUp = useCallback(async () => {
    setToday(localToday());
    await ready;
    await outbox.send();
    const on = localToday();
    await Promise.all(latest.current.budgets.map((b) => api("/repeats/run", "POST", { today: on }, b.personal ? "" : b.id).catch(() => {})));
    refresh();
  }, [ready, outbox, refresh]);
  useEffect(() => { void catchUp(); }, [catchUp]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      void catchUp();
      reloadMe().catch(() => {});
    });
    return () => sub.remove();
  }, [catchUp, reloadMe]);
  const unsent = waiting.some((w) => !w.problem);
  useEffect(() => {
    const t = setInterval(() => {
      setToday(localToday());
      if (unsent) void outbox.send().then((n) => n && refresh());
    }, 30_000);
    return () => clearInterval(t);
  }, [unsent, outbox, refresh]);

  const details = useRead<{ people: Person[] }>(budget.personal ? null : `/budgets/${budget.id}`, user.id, "", version);
  // Removed from the budget on screen: go back to the personal one.
  const gone = details.code === "not_found";
  useEffect(() => {
    if (gone) reloadMe().catch(() => {});
  }, [gone, reloadMe]);

  const save = useCallback(async (e: Entry) => {
    const b = latest.current.budgets.find((x) => x.id === latest.current.open);
    await outbox.add({ ...e, budget: !b || b.personal ? "" : b.id });
    void outbox.send().then((n) => n && refresh());
  }, [outbox, refresh]);
  const discard = useCallback((id: string) => outbox.discard(id), [outbox]);
  const signOut = useCallback(async () => {
    await api("/auth/logout", "POST").catch(() => {});
    await clearFiles();
    endSession();
  }, []);

  const currency = budget.personal ? user.currency : budget.currency;
  const people = details.data?.people;
  const value = useMemo<State>(() => ({
    user, budgets, budget, people: people ?? [], today, money: (n) => formatMoney(n, currency),
    openBudget, version, refresh, waiting, save, discard, reloadMe, setUser, signOut,
  }), [user, budgets, budget, people, today, currency, openBudget, version, refresh, waiting, save, discard, reloadMe, setUser, signOut]);
  return <Context value={value}>{children}</Context>;
}

type Read<T> = { data?: T; error?: string; code?: string; offline: boolean };
/** Shows what the phone has at once, then what the server says. */
function useRead<T>(path: string | null, person: string, budget: string, version: number): Read<T> {
  const file = `read:${person}:${budget}:${path}`;
  const [state, set] = useState<Read<T> & { file: string }>({ file, offline: false });
  useEffect(() => {
    if (path === null) return;
    let on = true, answered = false;
    void readFile<T>(file).then((kept) => {
      if (on && !answered && kept) set((s) => (s.file === file && s.data ? s : { file, data: kept, offline: false }));
    });
    api<T>(path, "GET", undefined, budget).then(
      (data) => {
        answered = true;
        void writeFile(file, data);
        if (on) set({ file, data, offline: false });
      },
      async (e) => {
        const kept = await readFile<T>(file);
        answered = true;
        const r = e instanceof RequestError ? e : null;
        if (on) set((s) => ({ file, data: (s.file === file ? s.data : undefined) ?? kept ?? undefined, error: messageOf(e), code: r?.code, offline: r?.status === 0 }));
      },
    );
    return () => { on = false; };
  }, [path, file, budget, version]);
  return state.file === file ? state : { offline: false };
}

/** Reads something in the budget on screen. */
export function useGet<T>(path: string | null) {
  const { user, budget, version } = useApp();
  return useRead<T>(path, user.id, budget.personal ? "" : budget.id, version);
}

/** Changes something in the budget on screen, one at a time, then refreshes every screen. */
export function useChange() {
  const { budget, refresh } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const change = async (path: string, method: string, body?: unknown): Promise<any> => {
    if (lock.current) return undefined;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const personal = /^\/(me|budgets|invites)\b/.test(path);
      const out = await api(path, method, body, budget.personal || personal ? "" : budget.id);
      return out ?? true;
    } catch (e) {
      setError(messageOf(e));
      return undefined;
    } finally {
      lock.current = false;
      setBusy(false);
      refresh(); // After a refusal too: it usually means the screen was out of date.
    }
  };
  return { busy, error, setError, change };
}
