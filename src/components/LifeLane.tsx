// 6.7 The whole day on "Your day": along the horizon of the Horizon's sky, last night's sleep, the day's meals, the
// workouts you did and tonight's bedtime, at their times (src/domain/dayLife.ts). Past ones dim with the rest of the past.
import type { CSSProperties } from "react";
import { TL_END, TL_START } from "../domain/layout";
import type { DayLife, LifeItem } from "../domain/dayLife";
import { assignRows, textW } from "./Horizon";

const CHIP_H = 20;

const Icon = ({ kind }: { kind: LifeItem["kind"] }) => {
  const p = { width: 11, height: 11, viewBox: "0 0 24 24", "aria-hidden": true } as const;
  switch (kind) {
    case "sleep": case "bed":
      return <svg {...p}><path fill="currentColor" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg>;
    case "meal":
      return <svg {...p}><path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" d="M7 3v8m-3-8v5a3 3 0 0 0 6 0V3M7 11v10M17 21V3c-2.5 1.5-3.5 4-3.5 8h3.5" /></svg>;
    case "workout":
      return <svg {...p}><path fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12" /></svg>;
  }
};

/** The strip's things for today, drawn on the horizon line (`base`, px from the top of the sky), rows growing upward. */
export function LifeLane({ life, X, hourW, base }: { life: DayLife; X: (m: number) => number; hourW: number; base: number }) {
  if (!life.items.length) return null;
  const lo = TL_START * 60, hi = TL_END * 60;
  const clamp = (m: number) => Math.max(lo, Math.min(hi, m));
  const width = (it: LifeItem) => Math.ceil(textW(it.label, "600 11.5px") + 30);
  const placed = life.items.map((it) => {
    const s = clamp(it.start), e = clamp(Math.max(it.end, it.start));
    return { it, s, e, w: width(it) };
  });
  const { rows } = assignRows(placed.map(({ it, s, e, w }) => ({
    key: it.key, start: s - lo, dur: e - s, label: w,
    // The bedtime mark and a night that ends early hang back from their time rather than running past it.
    endAnchored: it.kind === "bed" || it.kind === "sleep",
  })), hourW);
  return (
    <div className="hz-life" id="hz-life">
      {placed.map(({ it, s, e, w }) => {
        const len = Math.max(0, X(e) - X(s));
        const anchoredEnd = it.kind === "bed" || it.kind === "sleep";
        const left = anchoredEnd ? Math.max(0, X(e) - Math.max(w, len)) : X(s);
        const row = rows.get(it.key) ?? 0;
        const style: CSSProperties = { left, width: Math.max(w, len), top: Math.max(2, base - (row + 1) * (CHIP_H + 4)),
          ["--len" as string]: `${len}px`, ["--len-l" as string]: `${X(s) - left}px` };
        return (
          <div key={it.key} className={`life-chip ${it.kind} ${it.state}`} data-kind={it.kind} data-state={it.state} style={style} title={it.title}>
            <Icon kind={it.kind} /><span>{it.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Sessions done today with no time of day, beside the strip's heading. */
export function UntimedLife({ life }: { life: DayLife }) {
  return <>{life.untimed.map((u) => (
    <span key={u.key} className="allday-chip life-untimed" title="Done today, logged without a time">✓ {u.label}</span>
  ))}</>;
}
