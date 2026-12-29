import type { Line } from "@/lib/budget";

type Props = { lines: Line[]; money: (n: number) => string; onPick?: (id: string) => void };

/** Bars on one shared scale: the vertical line is the limit, the track ends at 150%. */
export function Meters({ lines, money, onPick }: Props) {
  return (
    <ul className="meters">
      {lines.map((l) => {
        const share = l.limit > 0 ? l.spent / l.limit : l.spent > 0 ? 1.5 : 0;
        const within = (Math.min(share, 1) * 200) / 3;
        const past = (Math.min(Math.max(share - 1, 0), 0.5) * 200) / 3;
        return (
          <li key={l.id}>
            {onPick ? (
              <button className="link name" onClick={() => onPick(l.id)}>{l.name}</button>
            ) : (
              <span className="name">{l.name}</span>
            )}
            <span className={`left ${l.state}`}>{l.left < 0 ? `${money(-l.left)} over` : `${money(l.left)} left`}</span>
            <div className="meter" aria-hidden="true">
              <i className={l.state === "near" ? "near" : ""} style={{ width: `${within}%` }} />
              {past > 0 && <i className="past" style={{ width: `${Math.max(past, 1)}%` }} />}
            </div>
            <span className="sub">
              {money(l.spent)} of {money(l.limit)}
              {l.limit > 0 && `, ${Math.round(share * 100)}%`}
              {l.carried > 0 && `. Includes ${money(l.carried)} carried over`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
