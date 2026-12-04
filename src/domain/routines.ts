// 5.17 Missed routines go to the weekend; the week doesn't move. A split like "Lifting: Upper A" (Mondays), "Lifting:
// Lower A" (Tuesdays), "Lifting: Upper B" (Thursdays) and "Lifting: Lower B" (Fridays) keeps its days and its order. One
// that's missed (or skipped) moves to the coming weekend: Saturday, or Sunday when Saturday already has one of the split.
// If its own next day comes first (missed on the weekend itself), it just waits for that day. Before, a missed repeat came
// back the next day, stacked on that day's own session, and the rest of the week ran a day late.
// A routine is a @habit task that repeats on fixed weekdays and is named "<group>: <base> <variant>" (the routine is the
// name on a "Hevy routine: …" line in its description, else the part after the colon). Pure, so it can be tested.
import { addDays, fromYmd, parseDue, startOfToday, ymd } from "../lib/dates";
import { hasLabel } from "../lib/tasks";
import { plain } from "../lib/text";
import type { Due, Task } from "../lib/types";
import { rhythmOf } from "./collisions";

export const ROUTINE_LABEL = "habit";

export interface RoutineName { group: string; base: string; variant: string; name: string }

/** "Upper A" → base "upper", variant "A"; "Push 2" → "push", "2". Null when the name has no variant at its end. */
export function routineName(t: Pick<Task, "content" | "description">): RoutineName | null {
  const content = plain(t.content).trim();
  const colon = content.indexOf(":");
  const group = colon >= 0 ? content.slice(0, colon).trim().toLowerCase() : "";
  const fromDesc = (t.description || "").match(/hevy routine:\s*([^\n]+)/i)?.[1];
  const name = (fromDesc ?? (colon >= 0 ? content.slice(colon + 1) : content)).trim();
  const m = name.match(/^(.*\S)[\s_-]+([a-z]|\d{1,2})$/i);
  const base = m?.[1]?.trim().toLowerCase(), variant = m?.[2];
  return base && variant ? { group, base, variant: variant.toUpperCase(), name } : null;
}

interface Routine { task: Task; due: Due; name: RoutineName; day: string; weekdays: number[] }

/** A routine of a split: a @habit task repeating on fixed weekdays, with a variant in its name. */
function asRoutine(t: Task): Routine | null {
  if (!t.due?.is_recurring || !hasLabel(t, ROUTINE_LABEL) || t.checked) return null;
  const d = parseDue(t.due), name = routineName(t);
  if (!d || !name) return null;
  const r = rhythmOf(t.due.string || "", d.d);
  return r.kind === "weekdays" ? { task: t, due: t.due, name, day: ymd(d.d), weekdays: r.days } : null;
}

export interface RoutineMove {
  id: string;
  name: string;
  /** The day it was missed (or skipped). */
  day: string;
  from: Due;
  to: Due;
  /** True when it went to its own next day (that came before the weekend), not to the weekend. */
  ownDay: boolean;
}

/** The same due on another day: its time of day and repeat rule kept. */
function dueOn(day: string, due: Due): Due {
  const time = due.date.length > 10 ? due.date.slice(10) : "";
  return { date: `${day}${time}`, ...(due.string !== undefined ? { string: due.string } : {}), is_recurring: true, ...(due.lang ? { lang: due.lang } : {}) };
}

/** Where one missed routine goes, given how many of its group each day already holds (updated as moves are made). */
function moveOf(m: Routine, today: string, load: Map<string, number>): RoutineMove {
  const after = (x: string) => x >= today && x > m.day;
  // The coming weekend's days, from today on (the missed day itself excluded).
  let sat = fromYmd(today);
  while (sat.getDay() !== 6 && sat.getDay() !== 0) sat = addDays(sat, 1);
  const weekend = (sat.getDay() === 6 ? [sat, addDays(sat, 1)] : [sat]).map(ymd).filter(after);
  const target = weekend.reduce<string | null>((best, d) => (best === null || (load.get(d) ?? 0) < (load.get(best) ?? 0) ? d : best), null);
  let own = fromYmd(today);
  for (let i = 0; i < 8 && (!m.weekdays.includes(own.getDay()) || !after(ymd(own))); i++) own = addDays(own, 1);
  const ownDay = target === null || ymd(own) <= target;
  const to = ownDay ? ymd(own) : target;
  load.set(to, (load.get(to) ?? 0) + 1);
  return { id: m.task.id, name: m.name.name, day: m.day, from: m.due, to: dueOn(to, m.due), ownDay };
}

/** How many routines of `group` each day holds now. */
function loadOf(all: Routine[], group: string, skip: Set<string>): Map<string, number> {
  const load = new Map<string, number>();
  for (const r of all) if (r.name.group === group && !skip.has(r.task.id)) load.set(r.day, (load.get(r.day) ?? 0) + 1);
  return load;
}

/** Every routine left on a past day, and where it goes: the coming weekend (or its own next day, if that's sooner). */
export function routineMoves(active: Task[], now = new Date()): RoutineMove[] {
  const today = ymd(startOfToday(now));
  const all = active.flatMap((t) => { const r = asRoutine(t); return r ? [r] : []; });
  const missed = all.filter((r) => r.day < today).sort((a, b) => a.day.localeCompare(b.day));
  const loads = new Map<string, Map<string, number>>();
  return missed.map((m) => {
    let load = loads.get(m.name.group);
    if (!load) { load = loadOf(all, m.name.group, new Set(missed.map((x) => x.task.id))); loads.set(m.name.group, load); }
    return moveOf(m, today, load);
  });
}

/** Where a routine skipped today (or left on a past day) goes, or null when it isn't a routine or isn't due yet. */
export function routineMoveFor(task: Task, active: Task[], now = new Date()): RoutineMove | null {
  const m = asRoutine(task);
  if (!m || m.day > ymd(now)) return null;
  const all = [m, ...active.filter((t) => t.id !== task.id).flatMap((t) => { const r = asRoutine(t); return r ? [r] : []; })];
  return moveOf(m, ymd(startOfToday(now)), loadOf(all, m.name.group, new Set([task.id])));
}

/** Whether a task is a routine left on a past day (it goes to the weekend, so it isn't planned today). */
export function willMove(task: Task, now = new Date()): boolean {
  const m = asRoutine(task);
  return !!m && m.day < ymd(startOfToday(now));
}

/** 5.17: today's moved routines in the day's record, for the note and its undo. */
export interface RoutineNote { moved: (RoutineMove & { undone?: boolean | undefined })[]; seen?: boolean | undefined }
