// Catching up after falling behind. Before, every missed repeat came back on today: a few days behind, today held
// four days of walks, two lifts at the same hour and the chores of the whole week, each with its own note or question.
// Now a repeat that comes round often (daily, weekly, on set weekdays) is recorded as missed and waits for its next turn:
// its rhythm already brings it back, so doing it twice to make up for once only piles today up. Training is the same, and
// is never doubled up: a missed session doesn't move onto a day that has one of its own. What comes round rarely
// (monthly, every few weeks), a bill or anything dated on purpose stays on today, because skipping it would mean a month
// without it. One-off tasks are spread over the week where there's room. Pure, so it can be tested.
import { addDays, parseDue, startOfToday, ymd } from "../lib/dates";
import { SOMEDAY_LABEL, dueFor, hasLabel } from "../lib/tasks";
import { plain } from "../lib/text";
import type { Due, Task } from "../lib/types";
import { DATE_BOUND, rhythmOf } from "./collisions";
import { pinnedToDay } from "./load";

/** A repeat that comes round at least this often (in days) waits for its next turn when it's missed. */
export const OFTEN_DAYS = 7;

/** Training: a @habit task named "<sport>: <session>" (Lifting: Upper A, Rowing: Zone 2), or labelled @training. */
const SPORT = /^(lift|weights?|strength|gym|row|run|jog|ride|bike|cycl|swim|train|workout|yoga|climb|hiit|cardio|mobility|stretch)/i;
export function isTraining(t: Pick<Task, "content" | "labels">): boolean {
  if (hasLabel(t as Task, "training")) return true;
  const name = plain(t.content).trim();
  const colon = name.indexOf(":");
  return hasLabel(t as Task, "habit") && colon > 0 && SPORT.test(name.slice(0, colon).trim());
}

/** The same due on another day: its time of day and repeat rule kept. */
function dueOn(day: string, due: Due): Due {
  const time = due.date.length > 10 ? due.date.slice(10, 19) : "";
  return { date: `${day}${time}`, ...(due.string !== undefined ? { string: due.string } : {}), is_recurring: true, ...(due.lang ? { lang: due.lang } : {}) };
}

/**
 * Proved in lean/Praxis/CatchUp.lean: the turn is today or later, after the day it was due and never a time already
 * gone; it falls on the repeat's own rhythm (so catching up adds no turn it wouldn't have had); it's the first such
 * day; it's at most the repeat's own gap away (n days, or a week for set weekdays); and a missed repeat always has
 * one, unless it was missed for over a year. Checked against that model by tests/lean-vectors.test.ts.
 *
 * A missed repeat's next turn: the first day of its rhythm from today on, at its usual time. A turn earlier today whose
 * time has already gone counts as missed too (nobody should be asked how a 6:30 AM row went at 9). Null when the repeat
 * doesn't come round often (see OFTEN_DAYS) or its phrase isn't one Praxis reads.
 */
export function nextTurn(due: Due, now = new Date()): Due | null {
  const d = parseDue(due);
  if (!d || !due.is_recurring) return null;
  const first = new Date(d.d.getFullYear(), d.d.getMonth(), d.d.getDate());
  const r = rhythmOf(due.string || "", first);
  const t0 = startOfToday(now);
  // Clock times, not milliseconds since midnight: on the days the clocks change those differ by an hour.
  const minutes = d.d.getHours() * 60 + d.d.getMinutes();
  const gone = (day: Date) => d.hasTime && +day === +t0 && minutes <= now.getHours() * 60 + now.getMinutes();
  const ok = (day: Date) => day >= t0 && day > first && !gone(day);
  let day: Date | null = null;
  if (r.kind === "days" && r.n <= OFTEN_DAYS) {
    for (let x = addDays(first, r.n), i = 0; i < 400; x = addDays(x, r.n), i++) if (ok(x)) { day = x; break; }
  } else if (r.kind === "weekdays") {
    for (let x = addDays(first, 1), i = 0; i < 800; x = addDays(x, 1), i++) if (r.days.includes(x.getDay()) && ok(x)) { day = x; break; }
  }
  return day ? dueOn(ymd(day), due) : null;
}

export interface CatchUpWait { task: Task; to: Due; training: boolean }
export interface CatchUpPlan {
  /** Repeats that come round often: recorded missed, each waiting for its next turn. */
  wait: CatchUpWait[];
  /** Repeats that come round rarely, bills and dated ones: still to do, on today. */
  today: Task[];
  /** One-off tasks: spread over the week where there's room. */
  oneOff: Task[];
}

/**
 * What catching up does with tasks left on past days. Proved in lean/Praxis/CatchUp.lean: each goes exactly one way and
 * nothing else is touched; only rare repeats and dated ones stay on today. A task tied to its day (@cook-day) is left alone, as is anything
 * due today or later.
 */
export function catchUpPlan(tasks: Task[], now = new Date()): CatchUpPlan {
  const t0 = startOfToday(now);
  const behind = tasks.filter((t) => { const d = parseDue(t.due); return !!d && d.d < t0 && !t.checked && !pinnedToDay(t) && !hasLabel(t, SOMEDAY_LABEL); });
  const plan: CatchUpPlan = { wait: [], today: [], oneOff: [] };
  for (const t of behind) {
    if (!t.due?.is_recurring) { plan.oneOff.push(t); continue; }
    const to = DATE_BOUND.test(plain(t.content)) ? null : nextTurn(t.due, now);
    if (to) plan.wait.push({ task: t, to, training: isTraining(t) });
    else plan.today.push(t);
  }
  return plan;
}

/** One task's new due, and why: the Catch up card's line and the undo's way back. */
export interface CatchUpMove { id: string; title: string; from: Due | null; to: Due | null; kind: "missed" | "training" | "today" | "spread" }

/**
 * What catching up moves, from its plan and where the one-offs were spread (`placed`, onto the days after today):
 * a waiting repeat to its next turn, a rare one to today, a one-off to its day. Proved as a whole in
 * lean/Praxis/CatchUp.lean (`catchUp`): no task moves twice, so one undo puts each back; nothing left behind is lost;
 * today gains only rare repeats; a one-off never lands on today.
 */
export function catchUpMoves(plan: CatchUpPlan, today: string, placed: [Task, string][]): CatchUpMove[] {
  const title = (t: Task) => plain(t.content).slice(0, 80);
  const from = (t: Task) => (t.due ? { ...t.due } : null);
  return [
    ...plan.wait.map((w): CatchUpMove => ({ id: w.task.id, title: title(w.task), from: from(w.task), to: w.to, kind: w.training ? "training" : "missed" })),
    ...plan.today.map((t): CatchUpMove => ({ id: t.id, title: title(t), from: from(t), to: dueFor(t, today), kind: "today" })),
    ...placed.map(([t, d]): CatchUpMove => ({ id: t.id, title: title(t), from: from(t), to: dueFor(t, d), kind: "spread" })),
  ];
}
