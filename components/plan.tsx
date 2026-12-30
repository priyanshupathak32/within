"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export const planPages = [["/app/limits", "Limits"], ["/app/repeating", "Repeating"], ["/app/loans", "Loans"], ["/app/goals", "Goals"], ["/app/worth", "Net worth"]] as const;

export function PlanNav() {
  const path = usePathname();
  return (
    <nav className="subnav" aria-label="Plan">
      {planPages.map(([href, name]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{name}</Link>)}
    </nav>
  );
}

/** Asks once more in place, so a slip of the finger deletes nothing. */
export function ConfirmButton({ children, label, disabled, onConfirm }: { children: string; label: string; disabled?: boolean; onConfirm: () => void }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 5_000);
    return () => clearTimeout(t);
  }, [sure]);
  return (
    <button type="button" className={sure ? "btn danger" : "btn plain"} disabled={disabled} aria-label={sure ? `Sure? ${label}` : label}
      onClick={() => (sure ? (setSure(false), onConfirm()) : setSure(true))}>
      {sure ? "Sure?" : children}
    </button>
  );
}
