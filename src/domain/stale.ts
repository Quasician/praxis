// 5.5 Stale one-off tasks: ones that keep rolling forward day after day (clean shoes, set up toothbrush…) quietly pad
// every day. After a few rollovers, or three weeks sitting on today, each gets one decision instead: do it today, make it
// smaller, park it in Someday, or mark it done. Pure.
import { startOfToday, parseDue, ymd } from "../lib/dates";
import type { Task, TaskMemory } from "../lib/types";
import { SOMEDAY_LABEL } from "../lib/tasks";

export const STALE_MOVES = 3;          // pushed forward this many times
export const STALE_AGE_DAYS = 21;      // or added this long ago and still on today
export const ASK_AGAIN_DAYS = 14;      // after a decision, leave it alone this long

export function staleTasks(today: Task[], memory: Record<string, TaskMemory> = {}, decided: Record<string, string> = {}, now = new Date()): Task[] {
  const t0 = startOfToday(), day = ymd(now);
  return today.filter((t) => {
    if (!t.due || t.due.is_recurring) return false;
    if ((t.labels || []).some((l) => l.toLowerCase() === SOMEDAY_LABEL)) return false;
    if (t.deadline?.date) return false;                         // it has a real deadline: not ours to question
    const d = parseDue(t.due);
    if (!d || +d.d >= +t0 + 864e5) return false;               // only what's on today (or overdue)
    const last = decided[t.id];
    if (last && (Date.parse(day) - Date.parse(last)) / 864e5 < ASK_AGAIN_DAYS) return false;
    const moves = memory[t.id]?.moves || 0;
    const age = t.added_at ? (now.getTime() - Date.parse(t.added_at)) / 864e5 : 0;
    return moves >= STALE_MOVES || age >= STALE_AGE_DAYS;
  }).sort((a, b) => (a.added_at || "").localeCompare(b.added_at || ""));
}
