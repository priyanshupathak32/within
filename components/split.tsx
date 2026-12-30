"use client";
import { useState } from "react";
import { parseMoney, plainMoney, shareOut, splitBetween } from "@/lib/budget";
import { api, useApi, useSubmit } from "@/lib/client";
import { useApp } from "./shell";

export type Contact = { id: string; name: string; phone: string | null; dueOn: string | null; balance: number; lastOn: string | null };
/** Who is in a split, and any amounts typed in. Everyone else shares the rest equally. */
export type Shares = { in: string[]; typed: Record<string, string> };
export const ME = "me";

export const work = (total: number | null, s: Shares) =>
  total ? splitBetween(total, s.in, Object.fromEntries(s.in.filter((id) => s.typed[id]?.trim()).map((id) => [id, parseMoney(s.typed[id]!)]))) : null;

/** An equal split reads back as equal, so it follows a change of amount. */
export function sharesOf(split: Record<string, number>): Shares {
  const ids = Object.keys(split), values = Object.values(split);
  const equal = shareOut(values.reduce((t, n) => t + n, 0), ids.length).sort().join() === [...values].sort().join();
  return { in: ids, typed: equal ? {} : Object.fromEntries(ids.map((id) => [id, plainMoney(split[id]!)])) };
}

export function SplitRows({ people, shares, set, total }: { people: { id: string; name: string }[]; shares: Shares; set: (s: Shares) => void; total: number | null }) {
  const { money } = useApp();
  const result = work(total, shares);
  return (
    <>
      <ul className="shares">
        {people.map((p) => {
          const on = shares.in.includes(p.id);
          return (
            <li key={p.id}>
              <label className="tick">
                <input type="checkbox" checked={on} onChange={() => set({ ...shares, in: on ? shares.in.filter((x) => x !== p.id) : [...shares.in, p.id] })} />
                <span>{p.name}</span>
              </label>
              {on && (
                <input aria-label={`Share of ${p.name}`} inputMode="decimal" autoComplete="off" placeholder={result ? plainMoney(result[p.id]!) : "Equal"}
                  value={shares.typed[p.id] ?? ""} onChange={(e) => set({ ...shares, typed: { ...shares.typed, [p.id]: e.target.value } })} />
              )}
            </li>
          );
        })}
      </ul>
      {total !== null && total > 0 && !result && <p className="error small">These shares don’t add up to {money(total)}.</p>}
      <p className="small mute">Leave a share empty to divide the rest equally.</p>
    </>
  );
}

/** Splitting with friends who may not use Within. What they owe goes into People. */
export function FriendSplit({ shares, set, total, payer, setPayer }: { shares: Shares; set: (s: Shares) => void; total: number | null; payer: string; setPayer: (id: string) => void }) {
  const { money } = useApp();
  const { data, error, reload } = useApi<{ contacts: Contact[] }>("/contacts");
  const [name, setName] = useState("");
  const add = useSubmit();
  const friends = data?.contacts ?? [];
  const chosen = friends.filter((f) => shares.in.includes(f.id));
  const result = work(total, shares);
  const addFriend = () => {
    if (!name.trim()) return add.setError("Enter a name.");
    add.run(async () => {
      const { id } = await api("/contacts", "POST", { name });
      set({ ...shares, in: [...shares.in, id] });
      setName("");
      reload();
    });
  };
  return (
    <>
      {error && !data && <p className="error" role="alert">{error}</p>}
      <SplitRows people={[{ id: ME, name: "Me" }, ...friends]} shares={shares} set={set} total={total} />
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input aria-label="Add a friend" placeholder="Add a friend by name" maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addFriend(); } }} />
        <button type="button" className="btn plain" disabled={add.busy} onClick={addFriend}>Add friend</button>
      </div>
      {add.error && <p className="error" role="alert">{add.error}</p>}
      {chosen.length > 0 && (
        <label><span>Who paid the bill</span>
          <select value={payer} onChange={(e) => setPayer(e.target.value)}>
            <option value={ME}>Me</option>
            {chosen.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
      )}
      {result && chosen.length > 0 && (
        <p>
          {result[ME] ? `${money(result[ME])} counts as your spending. ` : ""}
          {payer === ME
            ? `${chosen.map((f) => `${f.name} owes you ${money(result[f.id]!)}`).join(", ")}.`
            : result[ME] ? `You owe ${friends.find((f) => f.id === payer)?.name} ${money(result[ME])}.` : ""}
        </p>
      )}
    </>
  );
}
