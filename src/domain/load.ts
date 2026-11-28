// 5.6 A daily limit that counts everything on the day, repeating tasks included. The planner only limits what it adds,
// so a day could arrive already holding 9 hours before any plan; this notices that and offers to spread the extras.
import { blockMinutes } from "../lib/tasks";
import { parseDue, startOfToday } from "../lib/dates";
import type { Task } from "../lib/types";

/** Minutes of tasks on the day (today's and overdue ones, each at its block length). */
export const dayLoad = (today: Task[]) => today.reduce((s, t) => s + blockMinutes(t), 0);

/**
 * Over the limit? Then which tasks to move: one-offs only (a repeating task's date is its rhythm), never one due by a
 * deadline today or marked p1, lowest priority first and the longest first within that, until the day fits.
 */
export function overload(today: Task[], limitMin: number, now = new Date()): { load: number; limit: number; move: Task[] } | null {
  if (!limitMin) return null;
  const load = dayLoad(today);
  if (load <= limitMin) return null;
  const t0 = +startOfToday(), end = t0 + 864e5;
  const movable = today.filter((t) => {
    if (t.due?.is_recurring) return false;
    if (t.priority === 4) return false;                                   // p1 in Todoist's terms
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
