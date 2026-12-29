"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@/lib/auth";
import { addMonths, today } from "@/lib/budget";
import { api, messageOf, monthName } from "@/lib/client";

type Ctx = { user: User; setUser: (u: User) => void; today: string; money: (minor: number) => string };
const AppContext = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppContext)!;

const tabs = [["/app", "This month"], ["/app/review", "Review"], ["/app/limits", "Limits"], ["/app/settings", "Settings"]] as const;

export function Shell({ initialUser, children }: { initialUser: User; children: React.ReactNode }) {
  const [user, setUser] = useState(initialUser);
  const path = usePathname();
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

  const value = useMemo(() => {
    const f = new Intl.NumberFormat(user.currency === "INR" ? "en-IN" : "en", {
      style: "currency", currency: user.currency, currencyDisplay: "narrowSymbol", trailingZeroDisplay: "stripIfInteger",
    } as Intl.NumberFormatOptions);
    return { user, setUser, today: day, money: (n: number) => f.format(n / 100) };
  }, [user, day]);

  return (
    <AppContext value={value}>
      <header className="top">
        <div className="wrap">
          <Link href="/app" className="brand">Within</Link>
          <nav aria-label="Main">
            {tabs.map(([href, name]) => (
              <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{name}</Link>
            ))}
          </nav>
        </div>
      </header>
      {!user.emailVerified && <VerifyNotice email={user.email} />}
      {day && <Suspense>{children}</Suspense>}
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
