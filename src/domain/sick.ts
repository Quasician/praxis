// 5.18 Sick days. One action, in Praxis or in Arete, takes today off: the plan is cleared, today's one-off tasks move to
// the coming days (with an undo), reminders and the block gate stay quiet, and the day neither counts nor breaks a streak.
// Arete sets today's habits aside the same way. Each app's bridge file carries the day's mark with when it last changed,
// and whichever changed last wins (`latestSick`, in the bridge contract), so taking it back in either app sticks.
import { latestSick, type SickMark } from "../../arete/src/shared/bridgeContract";
import { parseDue, ymd } from "../lib/dates";
import type { Config, DayRecord, SickDay, Task } from "../lib/types";

export const isSick = (rec: DayRecord | undefined | null): boolean => rec?.sick?.on === true;
export const sickOn = (config: Config | undefined | null, day: string): boolean => isSick(config?.history?.[day]);

/** Today's mark for Praxis's bridge file, or undefined when nothing was said about today. */
export const sickMark = (rec: DayRecord | undefined | null): SickMark | undefined => (rec?.sick ? { on: rec.sick.on, at: rec.sick.at } : undefined);

/**
 * Arete's mark for today, when it is newer than Praxis's and says something different: the change Praxis should make.
 * Null when there's nothing to do (Arete has no mark, it's older, or it says what Praxis already says).
 */
export function sickFromArete(rec: DayRecord | undefined | null, theirs: SickMark | null | undefined): SickMark | null {
  if (!theirs) return null;
  const own = sickMark(rec);
  if (latestSick(own, theirs) !== theirs) return null;
  if ((own?.on ?? false) === theirs.on) return null;
  return { on: theirs.on, at: theirs.at };
}

/**
 * The combined app: Praxis's day record owns the sick day and Arete's engine follows it. What to tell the engine when its
 * mark for today says otherwise (on or off), or null when they agree.
 */
export function sickToTell(rec: DayRecord | undefined | null, theirs: SickMark | null | undefined): boolean | null {
  const mine = isSick(rec);
  return mine === (theirs?.on === true) ? null : mine;
}

/**
 * What to tell the engine and a key for that tell, or null when the marks agree. The key holds the engine's own mark
 * time, so a tell goes once per difference: once more when the engine's mark changes again (a tell that didn't arrive,
 * or the mark set some other way), even if the window never saw the two agree in between.
 */
export function sickTell(day: string, rec: DayRecord | undefined | null, theirs: SickMark | null | undefined): { on: boolean; key: string } | null {
  const on = sickToTell(rec, theirs);
  return on === null ? null : { on, key: `${day} ${on} ${theirs?.at ?? ""}` };
}

/**
 * The config with `day` taken as a sick day (on) or taken back (off). Taking it clears the plan and keeps it with the mark;
 * taking it back puts that plan back when nothing new was planned meanwhile. Saying the same thing again changes only the time.
 */
export function withSick(c: Config, day: string, on: boolean, at: string): Config {
  const history = c.history || {};
  const rec: DayRecord = history[day] || { planned: [] };
  const was = isSick(rec);
  let next: DayRecord;
  if (on && !was) next = { ...rec, planned: [], sick: { on: true, at, ...(rec.planned.length ? { planned: rec.planned } : {}) } };
  else if (!on && was) next = { ...rec, planned: rec.planned.length ? rec.planned : rec.sick?.planned || [], sick: { on: false, at } };
  else next = { ...rec, sick: { ...(rec.sick || {}), on, at } as SickDay };
  return { ...c, history: { ...history, [day]: next } };
}

/**
 * What a sick day moves off today: one-off tasks due today or overdue (repeating ones, habits among them, just come round
 * again; Arete skips its habits' tasks itself). Tasks with a time move too: the day is off.
 */
export function sickMoves(tasks: Task[], today: Date): Task[] {
  const day = ymd(today);
  return tasks.filter((t) => {
    if (t.due?.is_recurring) return false;
    const d = parseDue(t.due);
    return !!d && ymd(d.d) <= day;
  });
}

/** Streaks step over a sick day: it neither counts nor is a miss. */
export const sickDays = (config: Config | undefined | null): Set<string> =>
  new Set(Object.entries(config?.history || {}).filter(([, r]) => isSick(r)).map(([d]) => d));
