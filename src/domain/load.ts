// 5.6 A daily limit that counts everything on the day, repeating tasks included. The planner only limits what it adds,
// so a day could arrive already holding 9 hours before any plan; this notices that and offers to spread the extras.
import { blockMinutes, hasLabel } from "../lib/tasks";
import { parseDue, startOfToday } from "../lib/dates";
import type { Task } from "../lib/types";
import { DATE_BOUND, rhythmOf } from "./collisions";

/**
 * 6.7.1 Tasks tied to their day: a @cook-day task (groceries arriving, a cook day) is meant for that one day, so Praxis
 * never moves one by itself (not to spread a busy day, not what didn't fit the plan, not the morning after). Left
 * undone, it stays where it was, overdue, until you tick it or move it yourself.
 */
export const PINNED_LABELS = ["cook-day"];
export const pinnedToDay = (t: Task) => PINNED_LABELS.some((l) => hasLabel(t, l));

/** Minutes of tasks on the day (today's and overdue ones, each at its block length). */
export const dayLoad = (today: Task[]) => today.reduce((s, t) => s + blockMinutes(t), 0);

/**
 * Over the limit? Then which tasks to move: one-offs only (a repeating task's date is its rhythm), never one due by a
 * deadline today, marked p1 or tied to its day (@cook-day), lowest priority first and the longest first within that, until the day fits.
 * Proved in lean/Praxis/Limit.lean and checked against that model by tests/lean-vectors.test.ts.
 */
export function overload(today: Task[], limitMin: number, now = new Date()): { load: number; limit: number; move: Task[] } | null {
  if (!limitMin) return null;
  const load = dayLoad(today);
  if (load <= limitMin) return null;
  const t0 = +startOfToday(), end = t0 + 864e5;
  const movable = today.filter((t) => {
    if (t.due?.is_recurring) return false;
    if (t.priority === 4) return false;                                   // p1 in Todoist's terms
    if (pinnedToDay(t)) return false;                                     // a cook day stays on its day
    const dl = t.deadline?.date ? Date.parse(`${t.deadline.date}T00:00:00`) : NaN;
    if (Number.isFinite(dl) && dl < end) return false;                    // due by a deadline today
    const d = parseDue(t.due);
    if (d?.hasTime && +d.d <= now.getTime()) return false;                // its time has come already
    return true;
  }).sort((a, b) => (a.priority || 1) - (b.priority || 1) || blockMinutes(b) - blockMinutes(a));
  const move: Task[] = [];
  let left = load;
  for (const t of movable) { if (left <= limitMin) break; move.push(t); left -= blockMinutes(t); }
  return move.length ? { load, limit: limitMin, move } : { load, limit: limitMin, move: [] };
}

/**
 * 5.7 What didn't fit in today's plan and should move to another day instead of sitting on today with no time.
 * Stays put: a daily repeat (tomorrow brings its own), a p1, anything due by a deadline today, and a bill or other
 * date-bound task, and one tied to its day (@cook-day). Everything else moves, repeating tasks too (their rhythm carries on from the new date).
 */
export function unfitToMove(unfit: Task[]): Task[] {
  const end = +startOfToday() + 864e5;
  return unfit.filter((t) => {
    const d = parseDue(t.due);
    if (!d || +d.d >= end) return false;                                  // not due today (a milestone step, say)
    if (d.hasTime && +d.d >= +startOfToday()) return false;               // it has a slot today
    if (t.priority === 4) return false;
    const dl = t.deadline?.date ? Date.parse(`${t.deadline.date}T00:00:00`) : NaN;
    if (Number.isFinite(dl) && dl < end) return false;
    if (DATE_BOUND.test(t.content) || pinnedToDay(t)) return false;
    if (t.due?.is_recurring) {
      const r = rhythmOf(t.due.string || "", d.d);
      if (r.kind === "days" && r.n === 1) return false;
      if (r.kind === "weekdays" && r.days.length >= 5) return false;
    }
    return true;
  });
}
