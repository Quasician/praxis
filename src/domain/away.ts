// 6.4 Time away. A date range you're away: every day in it plans as a day off (no work hours), your streaks step over
// it as they do a sick day, and the Arete habits you chose rest (no misses, strength and streaks kept: the engine gives
// each a pause over the range). Praxis owns the range and tells the engine; one stay at a time, and the days of a stay
// that has begun are kept (in `awayPast`) when it ends early or a new one replaces it, so they never turn into misses.
import { addDays, fromYmd, ymd } from "../lib/dates";
import type { Config, PlannerSettings, TimeAway } from "../lib/types";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** How many earlier stays are remembered for the streaks. */
export const PAST_KEPT = 8;

/** Whether `day` (YYYY-MM-DD) falls in the stay. */
export const inStay = (s: { from: string; to: string } | null | undefined, day: string): boolean => !!s && day >= s.from && day <= s.to;

/** Whether `day` is a day away: in the stay set now, or in one that was. */
export function awayOn(cfg: Pick<PlannerSettings, "away" | "awayPast"> | null | undefined, day: string): boolean {
  return inStay(cfg?.away, day) || (cfg?.awayPast || []).some((s) => inStay(s, day));
}

/** A work day: one of your work days and not a day away. */
export const isWorkDay = (cfg: Pick<PlannerSettings, "workDays" | "away" | "awayPast">, day: Date): boolean =>
  cfg.workDays.includes(day.getDay()) && !awayOn(cfg, ymd(day));

/** Every day away, set now or before, for the streaks to step over. */
export function awayDays(config: Config | undefined | null): Set<string> {
  const p = config?.planner;
  const out = new Set<string>();
  for (const s of [...(p?.awayPast || []), ...(p?.away ? [p.away] : [])]) {
    for (let d = fromYmd(s.from), i = 0; ymd(d) <= s.to && i < 400; d = addDays(d, 1), i++) out.add(ymd(d));
  }
  return out;
}

/** The stay you're on, or the next one coming: what the top bar and the dialog show. Null once it's over. */
export const currentStay = (cfg: Pick<PlannerSettings, "away"> | null | undefined, today: string): TimeAway | null =>
  cfg?.away && cfg.away.to >= today ? cfg.away : null;

/** Whether a range typed in the dialog can be saved: real dates, in order, not over yet, at most a year. */
export function stayProblem(from: string, to: string, today: string): string | null {
  if (!YMD.test(from) || !YMD.test(to)) return "Pick both days.";
  if (to < from) return "The last day comes before the first.";
  if (to < today) return "That's already over.";
  if (to > ymd(addDays(fromYmd(from), 366))) return "At most a year.";
  return null;
}

/** The days of `s` before `today` (null when none had come yet): what is kept when it ends or is replaced. */
function begun(s: TimeAway, today: string): { from: string; to: string } | null {
  if (s.from >= today) return null;
  const y = ymd(addDays(fromYmd(today), -1));
  return { from: s.from, to: s.to < y ? s.to : y };
}

/**
 * The planner settings with a new stay (null: none, or back early). The days already away of the stay it replaces are
 * kept in `awayPast`, so they still count as away; a stay not yet begun simply goes.
 */
export function withAway(cfg: Partial<PlannerSettings>, next: TimeAway | null, today: string): Partial<PlannerSettings> {
  const prev = cfg.away || null;
  const kept = prev ? begun(prev, today) : null;
  const past = [...(cfg.awayPast || []), ...(kept ? [kept] : [])].slice(-PAST_KEPT);
  // A new stay that starts where the old one did covers its begun days itself: the same days needn't be kept twice.
  return { ...cfg, away: next, awayPast: past };
}

/** Back early: the stay ends yesterday (it simply goes if it hadn't begun). */
export const endStay = (cfg: Partial<PlannerSettings>, today: string) => withAway(cfg, null, today);

/** What to tell Arete's engine, the stay as Praxis has it, or undefined when the engine already says the same. */
export function awayToTell(mine: TimeAway | null | undefined, theirs: TimeAway | null | undefined): TimeAway | null | undefined {
  const a = mine || null, b = theirs || null;
  const same = (!a && !b) || (!!a && !!b && a.from === b.from && a.to === b.to && [...a.habits].sort().join() === [...b.habits].sort().join());
  return same ? undefined : a;
}

/** "Fri, Dec 18 – Sun, Jan 3": a stay's days, for the chip and the dialog. */
export function stayLabel(s: { from: string; to: string }): string {
  const f = (d: string) => fromYmd(d).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return s.from === s.to ? f(s.from) : `${f(s.from)} – ${f(s.to)}`;
}
