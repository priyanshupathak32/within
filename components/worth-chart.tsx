"use client";
import { useEffect, useRef, useState } from "react";
import { monthName } from "@/lib/client";

export type Point = { month: string; worth: number; own: number; owe: number };

/** A single line, so no legend: the last value is labelled and any month can be read by pointing or with arrow keys. */
export function WorthChart({ points, money }: { points: Point[]; money: (n: number) => string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  const H = 220, top = 34, bottom = 28, side = 10;
  const values = points.map((p) => p.worth);
  const low = Math.min(0, ...values), high = Math.max(0, ...values), span = high - low || 1;
  const x = (i: number) => side + (i * (width - 2 * side)) / Math.max(1, points.length - 1);
  const y = (v: number) => top + ((high - v) / span) * (H - top - bottom);
  const last = points.length - 1;
  const shown = at ?? last;
  const p = points[shown]!;
  const near = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    setAt(Math.max(0, Math.min(last, Math.round(((clientX - r.left - side) / (width - 2 * side)) * last))));
  };
  const anchor = x(shown) < 90 ? "start" : x(shown) > width - 90 ? "end" : "middle";

  return (
    <div ref={box} className="chart" tabIndex={0} role="slider" aria-label="Net worth by month" aria-valuemin={0} aria-valuemax={last} aria-valuenow={shown}
      aria-valuetext={`${monthName(p.month)}: ${money(p.worth)}`}
      onPointerMove={(e) => near(e.clientX)} onPointerDown={(e) => near(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (step) { e.preventDefault(); setAt(Math.max(0, Math.min(last, shown + step))); }
      }}>
      <svg width={width} height={H} aria-hidden="true">
        <line x1={0} x2={width} y1={y(0)} y2={y(0)} className="base" />
        <polyline points={points.map((q, i) => `${x(i)},${y(q.worth)}`).join(" ")} className="line" />
        {at !== null && <line x1={x(at)} x2={x(at)} y1={top - 6} y2={H - bottom} className="base" />}
        <circle cx={x(shown)} cy={y(p.worth)} r={5} className="dot" />
        <text x={x(shown)} y={18} textAnchor={anchor} className="value">{monthName(p.month, "short", false)} {money(p.worth)}</text>
        <text x={side} y={H - 6}>{monthName(points[0]!.month, "short")}</text>
        <text x={width - side} y={H - 6} textAnchor="end">{monthName(points[last]!.month, "short")}</text>
      </svg>
    </div>
  );
}
