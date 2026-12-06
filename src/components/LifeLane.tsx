// 6.7 The whole day on "Your day": along the horizon of the Horizon's sky, last night's sleep, the day's meals, the
// workouts you did and tonight's bedtime, at their times (src/domain/dayLife.ts). Past ones dim with the rest of the past.
import type { CSSProperties } from "react";
import { TL_END, TL_START } from "../domain/layout";
import type { DayLife, LifeItem } from "../domain/dayLife";
import { assignRows, textW } from "./Horizon";
import { Icon, type IconName } from "./Icon";

const CHIP_H = 20;

const KIND_ICON: Record<LifeItem["kind"], IconName> = { sleep: "moon", bed: "moon", meal: "utensils", workout: "dumbbell" };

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
            <Icon name={KIND_ICON[it.kind]} size={11} filled={KIND_ICON[it.kind] === "moon"} /><span>{it.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Sessions done today with no time of day, beside the strip's heading. */
export function UntimedLife({ life }: { life: DayLife }) {
  return <>{life.untimed.map((u) => (
    <span key={u.key} className="allday-chip life-untimed" title="Done today, logged without a time"><Icon name="check" /> {u.label}</span>
  ))}</>;
}
