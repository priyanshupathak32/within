"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@/lib/auth";
import type { Budget } from "@/lib/budgets";
import { planPages } from "./plan";
import { addMonths, today } from "@/lib/budget";
import { forgetKept, keepScreens, readWaiting, writeWaiting } from "@/lib/kept";
import { refreshReminders } from "@/lib/reminders-here";
import { Outbox, outcomeOf, type Entry, type Waiting } from "@/lib/outbox";
import { api, messageOf, monthName, refreshAll, rememberBudget, rememberedBudget, RequestError, setRequestBudget, useApi, useOffline, useRefresh } from "@/lib/client";

export type PersonInBudget = { id: string; name: string; email: string | null; role: string | null; joined: string | null };
type Ctx = {
  user: User; setUser: (u: User) => void; today: string; money: (minor: number) => string;
  /** The budget on screen, and everyone who is or was in it. People is empty in a personal one. */
  budget: Budget; people: PersonInBudget[]; budgets: Budget[];
  openBudget: (id: string) => void; reloadBudgets: () => Promise<void>;
  /** Expenses kept on this device until the server has them. */
  waiting: Waiting[]; discard: (id: string) => Promise<void>;
  /** Saves an expense. True once the server has it, false if it is waiting; throws if it was refused. */
  save: (e: Entry) => Promise<boolean>;
};
const AppContext = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppContext)!;

const tabs = [
  ["/app", "Month", "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"],
  ["/app/review", "Review", "M5 20V11M12 20V5M19 20v-6"],
  ["/app/limits", "Plan", "M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4"],
  ["/app/people", "People", "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.5 2.5-6 6-6s6 2.5 6 6M16 4.5a3.5 3.5 0 010 6M17.5 14.5c2.2.8 3.5 2.9 3.5 5.5"],
  ["/app/settings", "Settings", "M12 9a3 3 0 100 6 3 3 0 000-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2"],
] as const;
const planning = new Set<string>(planPages.map(([href]) => href));

export function Shell({ initialUser, initialBudgets, children }: { initialUser: User; initialBudgets: Budget[]; children: React.ReactNode }) {
  const [user, setUser] = useState(initialUser);
  const path = usePathname();
  const [budgets, setBudgets] = useState(initialBudgets);
  const [open, setOpen] = useState(initialUser.id);
  const budget = budgets.find((b) => b.id === open) ?? budgets[0]!;
  const openBudget = useCallback((id: string) => {
    setRequestBudget(id === initialUser.id ? "" : id);
    rememberBudget(id);
    setOpen(id);
  }, [initialUser.id]);
  const reloadBudgets = useCallback(async () => {
    setBudgets((await api("/budgets")).budgets);
    void keepScreens(true);
  }, []);
  // Pages render only once `day` is set below, so they never ask for the wrong budget.
  useEffect(() => {
    const last = rememberedBudget();
    if (initialBudgets.some((b) => b.id === last)) openBudget(last);
  }, [initialBudgets, openBudget]);
  const person = initialUser.id;
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const outbox = useMemo(() => new Outbox({
    read: () => readWaiting(person),
    write: (items) => writeWaiting(person, items),
    changed: setWaiting,
    async send({ budget: about, problem: _, ...body }) {
      try {
        await api("/transactions", "POST", body, undefined, about);
        return "sent";
      } catch (e) {
        return outcomeOf(e instanceof RequestError ? e.status : 0, messageOf(e));
      }
    },
  }), [person]);
  const flush = useCallback(async () => {
    if (readWaiting(person).some((x) => !x.problem) && (await outbox.send())) refreshAll();
  }, [outbox, person]);
  const save = useCallback(async (e: Entry) => {
    await outbox.add({ ...e, budget: open === person ? "" : open });
    await outbox.send();
    const left = await outbox.find(e.id);
    if (!left?.problem) return !left;
    await outbox.discard(e.id);
    throw new RequestError(left.problem, 400);
  }, [outbox, open, person]);
  useEffect(() => {
    void outbox.open().then(flush);
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [outbox, flush]);
  useRefresh(() => void flush());
  const unsent = waiting.some((x) => !x.problem);
  useEffect(() => {
    if (!unsent) return;
    const timer = setInterval(flush, 20_000);
    return () => clearInterval(timer);
  }, [unsent, flush]);
  useEffect(() => {
    void (async () => {
      try {
        if (localStorage.getItem("person") !== person) await forgetKept(); // Someone else used this device before.
        localStorage.setItem("person", person);
      } catch { /* No storage: online use only. */ }
      await keepScreens();
      await refreshReminders(person);
    })();
  }, [person]);
  const offline = useOffline();
  const details = useApi<{ people: PersonInBudget[] }>(budget.personal ? null : `/budgets/${budget.id}`);
  // Someone may have joined since the last screen.
  const refresh = details.reload;
  useEffect(() => refresh(), [path, refresh]);
  // The date is the viewer's own, so it is known only in the browser. A tab
  // left open overnight picks up the new day when it is looked at again.
  const [day, setDay] = useState("");
  useEffect(() => {
    const sync = () => setDay(today());
    sync();
    const timer = setInterval(sync, 30_000); // Midnight can pass while the page is in view.
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  // Bills that came due since the last visit are recorded on opening. The page
  // shows at once and is redrawn only if something was added.
  const [recorded, setRecorded] = useState(0);
  useEffect(() => {
    if (day) api("/repeats/run", "POST", { today: day }).then((r) => r.recorded && setRecorded((n) => n + 1), () => {});
  }, [day, open]);

  const currency = budget.personal ? user.currency : budget.currency;
  const people = details.data?.people;
  const value = useMemo(() => {
    const f = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", {
      style: "currency", currency, currencyDisplay: "narrowSymbol", trailingZeroDisplay: "stripIfInteger",
    } as Intl.NumberFormatOptions);
    return { user, setUser, today: day, money: (n: number) => f.format(n / 100), budget, people: people ?? [], budgets, openBudget, reloadBudgets, waiting, save, discard: outbox.discard };
  }, [user, day, currency, budget, people, budgets, openBudget, reloadBudgets, waiting, save, outbox]);

  return (
    <AppContext value={value}>
      <header className="top">
        <div className="wrap">
          <Link href="/app" className="brand">Within</Link>
          {budgets.length > 1 && (
            <select className="switch" aria-label="Budget on screen" value={budget.id} onChange={(e) => openBudget(e.target.value)}>
              {budgets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          <nav className="tabs" aria-label="Main">
            {tabs.map(([href, name, icon]) => (
              <Link key={href} href={href} aria-current={path === href ? "page" : (name === "Plan" && planning.has(path)) || (name === "Review" && path === "/app/year") || (name === "Settings" && /^\/app\/(sharing|import)$/.test(path)) ? "true" : undefined}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>
                {name}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      {offline && <div className="notice" role="status"><div className="wrap small">You’re offline. This is what was last saved on this device. New expenses are kept and sent when you’re back.</div></div>}
      {!user.emailVerified && !offline && <VerifyNotice email={user.email} />}
      {day && <Suspense key={`${open}:${recorded}`}>{children}</Suspense>}
    </AppContext>
  );
}

function VerifyNotice({ email }: { email: string }) {
  const [status, setStatus] = useState("");
  const send = () => {
    setStatus("Sending…");
    api("/me/verification", "POST").then(() => setStatus("Sent. Check your inbox."), (e) => setStatus(messageOf(e)));
  };
  return (
    <aside className="notice" aria-label="Email not confirmed">
      <div className="wrap row small">
        <span>Confirm {email} so you can recover your account.</span>
        <span role="status">{status || <button className="link" onClick={send}>Send the link again</button>}</span>
      </div>
    </aside>
  );
}

/** The month being viewed lives in the address, so Back and bookmarks work. */
export function useMonth() {
  const { today } = useApp();
  const current = today.slice(0, 7);
  const m = useSearchParams().get("month") ?? "";
  return { current, month: /^20\d\d-(0[1-9]|1[0-2])$/.test(m) ? m : current };
}

export function MonthNav() {
  const { month, current } = useMonth();
  const path = usePathname();
  return (
    <nav className="months" aria-label="Month">
      <Link href={`${path}?month=${addMonths(month, -1)}`} scroll={false} aria-label="Previous month">‹</Link>
      <span aria-live="polite">{monthName(month)}</span>
      <Link href={`${path}?month=${addMonths(month, 1)}`} scroll={false} aria-label="Next month">›</Link>
      {month !== current && <Link href={path} scroll={false} style={{ width: "auto", padding: "0 10px", fontSize: 15 }}>Back to today</Link>}
    </nav>
  );
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="page stack">
      <p className="error" role="alert">{message}</p>
      <p><button className="btn plain" onClick={retry}>Try again</button></p>
    </div>
  );
}
