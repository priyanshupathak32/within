"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { ConfirmButton } from "@/components/plan";
import { LoadError, useApp } from "@/components/shell";
import type { Contact } from "@/components/split";
import { parseMoney } from "@/lib/budget";
import { api, dayName, newId, useApi, useSubmit } from "@/lib/client";
import { reminder } from "@/lib/remind";

type Entry = { id: string; amount: number; on: string; note: string; transactionId: string | null };

export default function PeoplePage() {
  const id = useSearchParams().get("person");
  return id ? <Person key={id} id={id} /> : <Everyone />;
}

const late = (c: Contact, today: string) => c.balance !== 0 && !!c.dueOn && c.dueOn < today;

function Balance({ n }: { n: number }) {
  const { money } = useApp();
  if (!n) return <span className="mute">Settled</span>;
  return <span className="owes"><strong className={n > 0 ? "in" : "out"}>{money(Math.abs(n))}</strong> <span className="small mute">{n > 0 ? "owes you" : "you owe"}</span></span>;
}

function Everyone() {
  const { money, today } = useApp();
  const router = useRouter();
  const { data, error, reload } = useApi<{ contacts: Contact[] }>("/contacts");
  const { busy, error: failed, setError, run } = useSubmit();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [find, setFind] = useState("");
  if (error && !data) return <LoadError message={error} retry={reload} />;
  const all = data?.contacts ?? [];
  const get = all.reduce((t, c) => t + Math.max(c.balance, 0), 0), give = all.reduce((t, c) => t + Math.max(-c.balance, 0), 0);
  const shown = all.filter((c) => c.name.toLowerCase().includes(find.trim().toLowerCase()))
    .sort((a, b) => +late(b, today) - +late(a, today) || Math.abs(b.balance) - Math.abs(a.balance));
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Give the person a name.");
    run(async () => { const { id } = await api("/contacts", "POST", { name, phone }); router.push(`/app/people?person=${id}`); });
  };
  return (
    <main>
      <div className="band">
        <div className="wrap">
          <h1>{!data ? "People" : get ? `${money(get)} to come back to you` : give ? `You owe ${money(give)}` : "People"}</h1>
          <p className="lede">
            {!data ? "Loading…" : get && give ? `And you owe others ${money(give)}.` : get || give ? "Tap a name to add to it or settle it."
              : "Keep track of money you lend and borrow, with friends, family or customers. They don’t need an account."}
          </p>
        </div>
      </div>
      {data && (
        <div className="page" style={{ paddingTop: 24 }}>
          {all.length > 8 && <input type="search" aria-label="Search people" placeholder="Search people" value={find} onChange={(e) => setFind(e.target.value)} />}
          <ul className="folk">
            {shown.map((c) => (
              <li key={c.id}>
                <Link href={`/app/people?person=${c.id}`}>
                  <span><strong>{c.name}</strong>
                    {c.balance !== 0 && c.dueOn ? <span className={`small ${late(c, today) ? "error" : "mute"}`}>{late(c, today) ? "Was due" : "Due"} {dayName(c.dueOn)}</span>
                      : c.lastOn && <span className="small mute">Last entry {dayName(c.lastOn)}</span>}
                  </span>
                  <Balance n={c.balance} />
                </Link>
              </li>
            ))}
          </ul>
          {find && !shown.length && <p className="mute">Nobody matches.</p>}
          <section className="panel">
            <h2 style={{ marginBottom: 14 }}>Add someone</h2>
            <form className="fields full" onSubmit={add} noValidate>
              <label className="wide"><span>Name</span><input maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></label>
              <label><span>Phone (optional)</span><input type="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
              <button className="btn" disabled={busy}>Add person</button>
            </form>
            {failed && <p className="error" role="alert" style={{ marginTop: 12 }}>{failed}</p>}
            <p className="small mute" style={{ marginTop: 12 }}>Add a phone number to send reminders on WhatsApp.</p>
          </section>
        </div>
      )}
    </main>
  );
}

function Person({ id }: { id: string }) {
  const { money, today, user, budget } = useApp();
  const router = useRouter();
  const { data, error, reload } = useApi<{ contact: Contact; entries: Entry[] }>(`/contacts/${id}`);
  const { busy, error: failed, setError, run } = useSubmit();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [editing, setEditing] = useState(false);
  const entry = useRef(newId()); // Kept across retries, so a lost reply cannot double an entry.
  if (error && !data) return <LoadError message={error} retry={reload} />;
  if (!data) return <main className="page"><p className="mute">Loading…</p></main>;
  const c = data.contact;
  const record = (minor: number, got: boolean, text: string) => run(async () => {
    await api(`/contacts/${id}`, "POST", { id: entry.current, amount: minor, got, on: date || today, note: text });
    entry.current = newId();
    setAmount(""); setNote(""); setDate("");
    reload();
  });
  const add = (got: boolean) => {
    const minor = parseMoney(amount);
    if (!minor) return setError("Enter an amount above zero, like 250 or 99.50.");
    void record(minor, got, note);
  };
  const currency = budget.personal ? user.currency : budget.currency;
  return (
    <main className="page">
      <p><Link href="/app/people">All people</Link></p>
      <h1 style={{ marginTop: 12 }}>{c.balance > 0 ? `${c.name} owes you ${money(c.balance)}` : c.balance < 0 ? `You owe ${c.name} ${money(-c.balance)}` : `${c.name}: all settled`}</h1>
      {c.balance !== 0 && c.dueOn && <p className={late(c, today) ? "error" : "mute"}>{late(c, today) ? "Was due" : "Due"} {dayName(c.dueOn)}</p>}
      <div className="row" style={{ marginTop: 16 }}>
        {c.balance > 0 && <a className="btn" target="_blank" rel="noreferrer" href={reminder({ ...c, amount: money(c.balance), due: c.dueOn && dayName(c.dueOn), upi: user.upi, currency })}>Remind on WhatsApp</a>}
        {c.balance !== 0 && <ConfirmButton label={`Settle in full: ${money(Math.abs(c.balance))} with ${c.name}`} disabled={busy} onConfirm={() => record(Math.abs(c.balance), c.balance > 0, "Settled")}>Settle in full</ConfirmButton>}
        <button className="btn plain" aria-expanded={editing} onClick={() => setEditing(!editing)}>Edit details</button>
      </div>
      {c.balance > 0 && !user.upi && currency === "INR" && <p className="small mute" style={{ marginTop: 10 }}>Add your UPI ID in <Link href="/app/settings">Settings</Link> and reminders will say where to pay.</p>}
      {editing && <Details c={c} done={() => { setEditing(false); reload(); }} removed={() => router.replace("/app/people")} />}
      <section className="panel" style={{ marginTop: 24 }}>
        <h2 style={{ marginBottom: 14 }}>Add an entry</h2>
        <form className="fields full" onSubmit={(e) => e.preventDefault()} noValidate>
          <label><span>Amount</span><input className="money" inputMode="decimal" autoComplete="off" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="wide"><span>Note (optional)</span><input maxLength={200} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <label><span>Date</span><input type="date" min="2000-01-01" max="2100-12-31" value={date || today} onChange={(e) => setDate(e.target.value)} /></label>
        </form>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn gave" disabled={busy} onClick={() => add(false)}>I gave</button>
          <button className="btn got" disabled={busy} onClick={() => add(true)}>I got</button>
        </div>
        {failed && <p className="error" role="alert" style={{ marginTop: 12 }}>{failed}</p>}
        <p className="small mute" style={{ marginTop: 12 }}>These entries don’t count as spending or income.</p>
      </section>
      <section className="panel">
        <h2>Entries</h2>
        {!data.entries.length && <p className="mute" style={{ marginTop: 10 }}>Nothing yet.</p>}
        <ul className="cards">
          {data.entries.map((e) => (
            <li key={e.id} className="entry">
              <div>
                <strong className={e.amount > 0 ? "out" : "in"}>{e.transactionId ? (e.amount > 0 ? "You paid their share, " : "They paid your share, ") : e.amount > 0 ? "You gave " : "You got "}{money(Math.abs(e.amount))}</strong>
                <p className="small mute">{dayName(e.on)}{e.note && `, ${e.note}`}</p>
              </div>
              <ConfirmButton label={`Delete ${money(Math.abs(e.amount))} on ${dayName(e.on)}`} disabled={busy} onConfirm={() => run(async () => { await api(`/contacts/${id}/entries/${e.id}`, "DELETE"); reload(); })}>Delete</ConfirmButton>
            </li>
          ))}
        </ul>
        {data.entries.length === 500 && <p className="small mute">Only the latest 500 are listed. The balance counts all of them.</p>}
      </section>
    </main>
  );
}

function Details({ c, done, removed }: { c: Contact; done: () => void; removed: () => void }) {
  const { busy, error, run } = useSubmit();
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => { await api(`/contacts/${c.id}`, "PATCH", { ...f, dueOn: f.dueOn || null }); done(); });
  };
  return (
    <form className="panel" style={{ marginTop: 20 }} onSubmit={save} noValidate>
      <div className="fields full">
        <label className="wide"><span>Name</span><input name="name" maxLength={60} autoComplete="off" defaultValue={c.name} /></label>
        <label><span>Phone</span><input name="phone" type="tel" autoComplete="off" defaultValue={c.phone ?? ""} /></label>
        <label><span>Promised by</span><input name="dueOn" type="date" min="2000-01-01" max="2100-12-31" defaultValue={c.dueOn ?? ""} /></label>
      </div>
      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn" disabled={busy}>Save details</button>
        <ConfirmButton label={`Delete ${c.name} and all entries`} disabled={busy} onConfirm={() => run(async () => { await api(`/contacts/${c.id}`, "DELETE"); removed(); })}>Delete person</ConfirmButton>
      </div>
    </form>
  );
}
