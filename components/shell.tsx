"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@/lib/auth";
import type { Budget } from "@/lib/budgets";
import { planPages } from "./plan";
import { addMonths, today } from "@/lib/budget";
import { api, messageOf, monthName, rememberBudget, rememberedBudget, setRequestBudget, useApi } from "@/lib/client";

export type PersonInBudget = { id: string; name: string; email: string | null; role: string | null; joined: string | null };
type Ctx = {
  user: User; setUser: (u: User) => void; today: string; money: (minor: number) => string;
  /** The budget on screen, and everyone who is or was in it. People is empty in a personal one. */
  budget: Budget; people: PersonInBudget[]; budgets: Budget[];
  openBudget: (id: string) => void; reloadBudgets: () => Promise<void>;
};
const AppContext = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppContext)!;

const tabs = [
  ["/app", "Month", "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"],
  ["/app/review", "Review", "M5 20V11M12 20V5M19 20v-6"],
  ["/app/limits", "Plan", "M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4"],
  ["/app/worth", "Net worth", "M4 17l5-6 4 3 7-9M15 5h5v5"],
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
  const reloadBudgets = useCallback(async () => setBudgets((await api("/budgets")).budgets), []);
  // Pages render only once `day` is set below, so they never ask for the wrong budget.
  useEffect(() => {
    const last = rememberedBudget();
    if (initialBudgets.some((b) => b.id === last)) openBudget(last);
  }, [initialBudgets, openBudget]);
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
    return { user, setUser, today: day, money: (n: number) => f.format(n / 100), budget, people: people ?? [], budgets, openBudget, reloadBudgets };
  }, [user, day, currency, budget, people, budgets, openBudget, reloadBudgets]);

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
              <Link key={href} href={href} aria-current={path === href ? "page" : (name === "Plan" && planning.has(path)) || (name === "Settings" && /^\/app\/(sharing|import)$/.test(path)) ? "true" : undefined}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>
                {name}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      {!user.emailVerified && <VerifyNotice email={user.email} />}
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
