"use client";
import Link from "next/link";
import { useState } from "react";
import { ConfirmButton, PlanNav } from "@/components/plan";
import { LoadError, useApp } from "@/components/shell";
import { WorthChart } from "@/components/worth-chart";
import { parseMoney, plainMoney } from "@/lib/budget";
import { api, dayName, monthName, useApi, useSubmit } from "@/lib/client";

type Account = { id: string; name: string; kind: "own" | "owe"; balance: number; on: string };
type Data = { accounts: Account[]; loans?: { id: string; name: string; balance: number }[]; trend: { month: string; own: number; owe: number; known: number }[] };
const BAD = "Enter a balance like 5000, without a minus sign.";

export default function WorthPage() {
  const { money, today } = useApp();
  const { data, error, reload } = useApi<Data>(`/accounts?month=${today.slice(0, 7)}&today=${today}`);
  if (error && !data) return <LoadError message={error} retry={reload} />;
  const sum = (kind: string) => data?.accounts.filter((a) => a.kind === kind).reduce((t, a) => t + a.balance, 0) ?? 0;
  const own = sum("own"), loans = data?.loans ?? [], owe = sum("owe") + loans.reduce((t, l) => t + l.balance, 0), some = !!data && data.accounts.length + loans.length > 0, worth = own - owe;
  // Months before the first balance are unknown, not zero.
  const points = (data?.trend ?? []).filter((t) => t.known).map((t) => ({ ...t, worth: t.own - t.owe }));
  const before = points.at(-2);
  const change = before ? worth - before.worth : 0;

  return (
    <main>
      <div className="wrap" style={{ paddingTop: 22 }}><PlanNav /></div>
      <div className="band">
        <div className="wrap">
          <h1>{some ? `${worth < 0 ? "−" : ""}${money(Math.abs(worth))} net worth` : "Net worth"}</h1>
          <p className="lede">
            {!data ? "Loading…" : some
              ? `You have ${money(own)} and owe ${money(owe)}.${change ? ` That’s ${change > 0 ? "up" : "down"} ${money(Math.abs(change))} since the end of ${monthName(before!.month, "long", false)}.` : ""}`
              : "Add what you have and what you owe to see where you stand. Update the balances now and then to see the trend."}
          </p>
        </div>
      </div>
      {data && (
        <div className="wrap" style={{ paddingBottom: 56 }}>
          {points.length > 1 && (
            <section className="block">
              <h2>Over time</h2>
              <WorthChart points={points} money={(n) => (n < 0 ? "−" : "") + money(Math.abs(n))} />
              <details>
                <summary>Show as a table</summary>
                <div className="scroll" tabIndex={0} role="region" aria-label="Net worth by month">
                  <table>
                    <thead><tr><th scope="col">Month</th><th scope="col">Have</th><th scope="col">Owe</th><th scope="col">Net worth</th></tr></thead>
                    <tbody>{[...points].reverse().map((p) => (
                      <tr key={p.month}><th scope="row">{monthName(p.month, "short")}</th><td>{money(p.own)}</td><td>{money(p.owe)}</td><td>{p.worth < 0 ? "−" : ""}{money(Math.abs(p.worth))}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </details>
            </section>
          )}
          <div className="cols" style={{ paddingBottom: 0 }}>
            <Group title="What you have" kind="own" hint="Bank, cash, deposits, investments" data={data} reload={reload} />
            <Group title="What you owe" kind="owe" hint="Credit cards, loans, money borrowed" data={data} reload={reload} />
          </div>
        </div>
      )}
    </main>
  );
}

function Group({ title, kind, hint, data, reload }: { title: string; kind: "own" | "owe"; hint: string; data: Data; reload: () => void }) {
  const { today, money } = useApp();
  const { busy, error, setError, run } = useSubmit();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const balance = parseMoney(amount);
    if (!name.trim()) return setError("Give it a name.");
    if (balance === null) return setError(BAD);
    run(async () => { await api("/accounts", "POST", { name, kind, balance, on: today }); setName(""); setAmount(""); reload(); });
  };
  return (
    <section>
      <h2>{title}</h2>
      <p className="small mute">{hint}</p>
      <ul className="cards">
        {data.accounts.filter((a) => a.kind === kind).map((a) => <Row key={`${a.id}:${a.balance}:${a.on}`} a={a} reload={reload} />)}
        {kind === "owe" && data.loans?.map((l) => (
          <li key={l.id}><div><strong>{l.name}</strong><p className="small mute">From <Link href="/app/loans">Loans</Link>, kept up to date for you</p></div><strong>{money(l.balance)}</strong></li>
        ))}
      </ul>
      <form className="limit" style={{ border: 0, gridTemplateColumns: "minmax(0,1.4fr) minmax(90px,1fr) auto" }} onSubmit={add} noValidate>
        <input aria-label={`Name, ${title.toLowerCase()}`} placeholder="Name" maxLength={40} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label={`Balance, ${title.toLowerCase()}`} placeholder="Balance" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <button className="btn" disabled={busy}>Add</button>
        {error && <p className="wide error" role="alert">{error}</p>}
      </form>
    </section>
  );
}

function Row({ a, reload }: { a: Account; reload: () => void }) {
  const { today } = useApp();
  const { busy, error, setError, run } = useSubmit();
  const [amount, setAmount] = useState(plainMoney(a.balance));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const balance = parseMoney(amount);
    if (balance === null) return setError(BAD);
    run(async () => { await api(`/accounts/${a.id}`, "PATCH", { balance, on: today }); reload(); });
  };
  return (
    <li>
      <div><strong>{a.name}</strong><p className="small mute">Updated {dayName(a.on)}</p></div>
      <form className="row" onSubmit={save} noValidate>
        <input aria-label={`Balance of ${a.name}`} inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        {parseMoney(amount) !== a.balance && <button className="btn" disabled={busy}>Save</button>}
        <ConfirmButton label={`Delete ${a.name} and its history`} disabled={busy} onConfirm={() => run(async () => { await api(`/accounts/${a.id}`, "DELETE"); reload(); })}>Delete</ConfirmButton>
      </form>
      {error && <p className="error wide" role="alert">{error}</p>}
    </li>
  );
}
