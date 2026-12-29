"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, messageOf, rememberBudget, useSubmit } from "@/lib/client";

export function JoinCard({ token, email }: { token: string; email: string }) {
  const [budget, setBudget] = useState<{ id: string; name: string; by: string } | null>(null);
  const [problem, setProblem] = useState("");
  const { busy, error, run } = useSubmit();
  useEffect(() => {
    api("/invites", "POST", { token }).then((r) => setBudget(r.budget), (e) => setProblem(messageOf(e)));
  }, [token]);
  if (problem) return <><h1>This invitation doesn’t work</h1><p className="error" role="alert">{problem}</p><Link className="btn" href="/app">Go to my budget</Link></>;
  if (!budget) return <><h1>Shared budget</h1><p className="mute">Loading…</p></>;
  return (
    <>
      <h1>Join {budget.name}</h1>
      <p>{budget.by} invited you to share this budget. You’ll both see and edit everything in it. Your personal budget stays private.</p>
      <p className="small mute">Joining as {email}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={busy} onClick={() => run(async () => {
        await api("/invites", "POST", { token, accept: true });
        rememberBudget(budget.id);
        location.assign("/app");
      })}>Join this budget</button>
      <Link className="btn plain" href="/app">Not now</Link>
    </>
  );
}
