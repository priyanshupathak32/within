"use client";
import { useRef, useState } from "react";
import { ConfirmButton, PlanNav } from "@/components/plan";
import { LoadError, useApp } from "@/components/shell";
import { parseMoney, plainMoney, type Summary } from "@/lib/budget";
import { api, dayName, monthName, newId, useApi, useSubmit } from "@/lib/client";
import { outlook, parseRate, span, type Loan } from "@/lib/loan";

export default function LoansPage() {
  const { money, today } = useApp();
  const { data, error, reload } = useApi<{ loans: Loan[] }>("/loans");
  const [adding, setAdding] = useState(false);
  if (error && !data) return <LoadError message={error} retry={reload} />;
  const open = (data?.loans ?? []).map((l) => ({ emi: l.terms.at(-1)!.emi, now: outlook(l, today) })).filter((l) => l.now && l.now.balance > 0);
  const last = open.map((l) => l.now!.endsOn ?? "").sort().at(-1);
  return (
    <main className="page">
      <PlanNav />
      <h1>Loans</h1>
      <p className="mute">
        {!data ? "Loading…" : open.length
          ? `You owe ${money(open.reduce((t, l) => t + l.now!.balance, 0))} and pay ${money(open.reduce((t, l) => t + l.emi, 0))} a month. ${last ? `You’ll be free of ${open.length === 1 ? "it" : "all of it"} in ${monthName(last)}.` : ""}`
          : data.loans.length ? "Everything here is paid off." : "See when a loan ends, what the interest comes to, and how much you save by paying early."}
      </p>
      <div style={{ marginTop: 24 }}>{data?.loans.map((l) => <Card key={l.id} l={l} reload={reload} />)}</div>
      {data && (
        <section className="panel">
          {data.loans.length > 0 && !adding
            ? <button className="btn plain" onClick={() => setAdding(true)}>Add another loan</button>
            : <><h2 style={{ marginBottom: 14 }}>Add a loan</h2><LoanForm key={data.loans.length} done={() => { setAdding(false); reload(); }} cancel={adding ? () => setAdding(false) : undefined} /></>}
        </section>
      )}
    </main>
  );
}

function Card({ l, reload }: { l: Loan; reload: () => void }) {
  const { money, today } = useApp();
  const { busy, error, run } = useSubmit();
  const [show, setShow] = useState<"" | "early" | "edit">("");
  const t = l.terms.at(-1)!, now = outlook(l, today);
  const round = (n: number) => money(Math.round(n / 100) * 100);
  const done = !now || now.balance === 0;
  const extras = l.terms.flatMap((x) => x.extras).reverse();
  return (
    <section className="loan stack" aria-label={l.name}>
      <div className="row between"><h2>{l.name}</h2><strong style={{ fontSize: 20 }}>{done ? "Paid off" : `${round(now.balance)} left`}</strong></div>
      {!done && (
        <dl className="facts">
          <div><dt>EMI</dt><dd>{money(t.emi)}</dd></div>
          <div><dt>Interest rate</dt><dd>{t.rate / 100}% a year</dd></div>
          <div><dt>Next EMI</dt><dd>{dayName(now.nextOn!)}</dd></div>
          <div><dt>Ends</dt><dd>{monthName(now.endsOn!)}<span className="small mute" style={{ display: "block", fontWeight: 400 }}>{span(now.left)} to go</span></dd></div>
          <div><dt>Interest still to pay</dt><dd>{round(now.interest)}</dd></div>
        </dl>
      )}
      {l.repeats && !done && <p className="small mute">Each EMI is recorded as an expense on its date.</p>}
      <div className="row">
        {!done && <button className={show === "early" ? "btn plain" : "btn"} aria-expanded={show === "early"} onClick={() => setShow(show === "early" ? "" : "early")}>{show === "early" ? "Close" : "Pay early"}</button>}
        <button className="btn plain" aria-expanded={show === "edit"} aria-label={`Edit ${l.name}`} onClick={() => setShow(show === "edit" ? "" : "edit")}>Edit</button>
        <ConfirmButton label={`Delete ${l.name}`} disabled={busy} onConfirm={() => run(async () => { await api(`/loans/${l.id}`, "DELETE"); reload(); })}>Delete</ConfirmButton>
      </div>
      {show === "early" && !done && <Early l={l} reload={reload} />}
      {show === "edit" && <LoanForm loan={l} done={() => { setShow(""); reload(); }} cancel={() => setShow("")} />}
      {extras.length > 0 && (
        <details>
          <summary>Extra payments ({extras.length})</summary>
          <ul className="cards" style={{ marginTop: 0 }}>
            {extras.map((e) => (
              <li key={e.id} className="entry">
                <div><strong>{money(e.amount)}</strong><p className="small mute">{dayName(e.on)}</p></div>
                <ConfirmButton label={`Delete extra payment of ${money(e.amount)}`} disabled={busy} onConfirm={() => run(async () => { await api(`/loans/${l.id}/extras/${e.id}?today=${today}`, "DELETE"); reload(); })}>Delete</ConfirmButton>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

/** What an extra payment saves, worked out as it is typed. */
function Early({ l, reload }: { l: Loan; reload: () => void }) {
  const { money, today } = useApp();
  const { busy, error, setError, run } = useSubmit();
  const [once, setOnce] = useState("");
  const [monthly, setMonthly] = useState("");
  const id = useRef(newId()); // Kept across retries, so a lost reply cannot record it twice.
  const now = outlook(l, today)!;
  const a = once.trim() ? parseMoney(once) : 0, b = monthly.trim() ? parseMoney(monthly) : 0;
  const bad = a === null || b === null ? "Enter amounts like 50000." : a > now.balance ? `Only ${money(now.balance)} is still owed.` : "";
  const then = !bad && (a || b) ? outlook(l, today, a!, b!) : null;
  const round = (n: number) => money(Math.round(n / 100) * 100);
  const record = () => run(async () => {
    if (bad || !a) return setError(bad || "Enter the amount you paid once.");
    await api(`/loans/${l.id}/extras`, "POST", { id: id.current, amount: a, today });
    id.current = newId();
    setOnce("");
    reload();
  });
  return (
    <div className="stack">
      <div className="pair">
        <label><span>Pay once, now</span><input inputMode="decimal" autoComplete="off" placeholder="0" value={once} onChange={(e) => setOnce(e.target.value)} /></label>
        <label><span>Add to every EMI</span><input inputMode="decimal" autoComplete="off" placeholder="0" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></label>
      </div>
      <div className="saving" role="status">
        {bad ? <p className="error">{bad}</p> : !then ? <p>Type an amount to see what it saves.</p> : (
          <>
            <p><strong>You’d save {round(now.interest - then.interest)} in interest</strong></p>
            <p>{then.endsOn ? <>And finish {now.left > then.left ? `${span(now.left - then.left)} sooner, ` : ""}in {monthName(then.endsOn)}.</> : "And the loan would be paid off today."}</p>
          </>
        )}
      </div>
      {!!a && !bad && (
        <div className="row">
          <button className="btn" disabled={busy} onClick={record}>I’ve paid {money(a)}, record it</button>
        </div>
      )}
      <p className="small mute">This assumes your EMI stays the same and the loan ends sooner. Ask your lender about any charge for paying early. Recording a payment here doesn’t add it to your spending.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

function LoanForm({ loan, done, cancel }: { loan?: Loan; done: () => void; cancel?: () => void }) {
  const { today } = useApp();
  const { busy, error, setError, run } = useSubmit();
  const cats = useApi<Summary>(`/summary?month=${today.slice(0, 7)}`);
  const t = loan?.terms.at(-1), now = loan && outlook(loan, today);
  const [f, setF] = useState({ name: loan?.name ?? "", balance: now?.balance ? plainMoney(now.balance) : "", rate: t ? String(t.rate / 100) : "", emi: t ? plainMoney(t.emi) : "", nextOn: now?.nextOn ?? "", categoryId: "" });
  const id = useRef(newId());
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value }) });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const balance = parseMoney(f.balance), emi = parseMoney(f.emi), rate = parseRate(f.rate);
    if (!f.name.trim()) return setError("Give the loan a name.");
    if (!balance) return setError("Enter how much you still owe.");
    if (rate === null) return setError("Enter the interest rate, like 8.5. Use 0 if there is none.");
    if (!emi) return setError("Enter your EMI.");
    if (!f.nextOn) return setError("Choose the date of your next EMI.");
    run(async () => {
      await api(loan ? `/loans/${loan.id}` : "/loans", loan ? "PATCH" : "POST", { ...(loan ? {} : { id: id.current }), name: f.name, balance, rate, emi, nextOn: f.nextOn, today, categoryId: f.categoryId || null });
      done();
    });
  };
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="pair">
        <label><span>Name</span><input maxLength={40} autoComplete="off" placeholder="Home loan" {...on("name")} /></label>
        <label><span>Still owed today</span><input inputMode="decimal" autoComplete="off" {...on("balance")} /></label>
        <label><span>Interest rate, % a year</span><input inputMode="decimal" autoComplete="off" placeholder="8.5" {...on("rate")} /></label>
        <label><span>EMI</span><input inputMode="decimal" autoComplete="off" {...on("emi")} /></label>
        <label><span>Next EMI date</span><input type="date" min={today} max="2100-12-31" {...on("nextOn")} /></label>
        {!loan?.repeats && (
          <label><span>Record each EMI as an expense</span>
            <select {...on("categoryId")}>
              <option value="">No</option>
              {cats.data?.categories.filter((c) => !c.archived).map((c) => <option key={c.id} value={c.id}>Yes, in {c.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <p className="small mute">
        {loan ? "Has the rate or EMI changed? Copy the latest figures from your bank. " : "Your bank’s app or statement shows the amount still owed. "}
        {!loan?.repeats && "Choose No if this EMI is already under Repeating. "}
        {!loan && "The loan also counts in Net worth, so remove it there if you’ve added it."}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="btn" disabled={busy}>{loan ? "Save loan" : "Add loan"}</button>
        {cancel && <button type="button" className="btn plain" onClick={cancel}>Cancel</button>}
      </div>
    </form>
  );
}
