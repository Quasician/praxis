// 5.17 Missed routines slide, the week doesn't. A split like "Lifting: Upper A" (Mondays), "Lifting: Upper B" (Thursdays),
// "Lifting: Lower A" (Tuesdays) and "Lifting: Lower B" (Fridays) keeps its days. When one is missed, its routine takes the
// next day of the same kind (Upper A on Thursday) and the routine that was there takes the missed one's next day (Upper B
// next Monday), so the A/B order holds and no other day moves. Before, a missed repeat came back the next day, stacked on
// that day's own session, and the rest of the week ran a day late.
// A routine is a @habit task that repeats on fixed weekdays and is named "<group>: <base> <variant>" (the routine is the
// name on a "Hevy routine: …" line in its description, else the part after the colon); its siblings share the group and
// the base. Pure, so it can be tested.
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

interface Routine { task: Task; name: RoutineName; day: string; weekdays: number[] }

/** A routine of a split: a @habit task repeating on fixed weekdays, with a variant in its name. */
function asRoutine(t: Task): Routine | null {
  if (!t.due?.is_recurring || !hasLabel(t, ROUTINE_LABEL) || t.checked) return null;
  const d = parseDue(t.due), name = routineName(t);
  if (!d || !name) return null;
  const r = rhythmOf(t.due.string || "", d.d);
  return r.kind === "weekdays" ? { task: t, name, day: ymd(d.d), weekdays: r.days } : null;
}

const sameKind = (a: RoutineName, b: RoutineName) => a.group === b.group && a.base === b.base;
const sameGroup = (a: RoutineName, b: RoutineName) => a.group === b.group;

/** The task's due with a new date (its time of day kept from `timeOf`) and a repeat rule. */
function dueOn(day: string, timeOf: Due, rule: Due): Due {
  const time = timeOf.date.length > 10 ? timeOf.date.slice(10) : "";
  return { date: `${day}${time}`, ...(rule.string !== undefined ? { string: rule.string } : {}), is_recurring: true, ...(rule.lang ? { lang: rule.lang } : {}) };
}

export interface SlideSide { id: string; name: string; from: Due; to: Due }
export interface Slide {
  /** The day the routine was missed (or skipped). */
  day: string;
  /** The missed routine: it takes the sibling's day and repeat rule. */
  missed: SlideSide;
  /** The sibling: it takes the missed routine's next day and repeat rule. */
  next: SlideSide;
  /** A free day to make the missed routine up instead (from today, before the sibling's day, with none of the group on it). */
  makeup: string | null;
}

function slideFrom(m: Routine, all: Routine[], today: string, used: Set<string>): Slide | null {
  const sib = all.filter((r) => r.task.id !== m.task.id && !used.has(r.task.id) && sameKind(r.name, m.name) && r.day >= today && r.day > m.day)
    .sort((a, b) => a.day.localeCompare(b.day))[0];
  if (!sib?.task.due || !m.task.due) return null;
  // The sibling's new day: the missed routine's first weekday after the sibling's current day.
  let next = addDays(fromYmd(sib.day), 1);
  for (let i = 0; i < 7 && !m.weekdays.includes(next.getDay()); i++) next = addDays(next, 1);
  // Make-up: a day from today up to the sibling's, on none of the group's weekdays.
  const groupDays = new Set(all.filter((r) => sameGroup(r.name, m.name)).flatMap((r) => r.weekdays));
  let makeup: string | null = null;
  for (let x = fromYmd(today); ymd(x) < sib.day; x = addDays(x, 1)) if (!groupDays.has(x.getDay())) { makeup = ymd(x); break; }
  return {
    day: m.day,
    missed: { id: m.task.id, name: m.name.name, from: m.task.due, to: dueOn(sib.day, sib.task.due, sib.task.due) },
    next: { id: sib.task.id, name: sib.name.name, from: sib.task.due, to: dueOn(ymd(next), m.task.due, m.task.due) },
    makeup,
  };
}

/** Every routine left on a past day that has a later sibling, and how it slides (each routine slides at most once). */
export function routineSlides(active: Task[], now = new Date()): Slide[] {
  const today = ymd(startOfToday(now));
  const all = active.flatMap((t) => { const r = asRoutine(t); return r ? [r] : []; });
  const used = new Set<string>(), out: Slide[] = [];
  for (const m of all.filter((r) => r.day < today).sort((a, b) => a.day.localeCompare(b.day))) {
    if (used.has(m.task.id)) continue;
    const s = slideFrom(m, all, today, used);
    if (!s) continue;
    used.add(s.missed.id); used.add(s.next.id);
    out.push(s);
  }
  return out;
}

/** How a routine skipped today (or left on a past day) slides, or null when it isn't a routine with a later sibling. */
export function slideFor(task: Task, active: Task[], now = new Date()): Slide | null {
  const m = asRoutine(task);
  if (!m || m.day > ymd(now)) return null;
  const all = [m, ...active.filter((t) => t.id !== task.id).flatMap((t) => { const r = asRoutine(t); return r ? [r] : []; })];
  return slideFrom(m, all, ymd(startOfToday(now)), new Set());
}

/** Whether a task is a routine left on a past day that will slide to its sibling's day (so it isn't planned today). */
export function willSlide(task: Task, active: Task[], now = new Date()): boolean {
  const m = asRoutine(task);
  return !!m && m.day < ymd(startOfToday(now)) && !!slideFor(task, active, now);
}

/** The make-up instead of the slide: the missed routine on the make-up day (keeping its own rule), the sibling put back. */
export function makeupOf(s: Slide): { missed: Due; next: Due } | null {
  return s.makeup ? { missed: dueOn(s.makeup, s.missed.from, s.missed.from), next: s.next.from } : null;
}

/** 5.17: today's slides in the day's record: what moved (and whether you undid it or made it up instead), for the note. */
export type SlideState = "undone" | "madeUp";
export interface SlideNote { moved: (Slide & { state?: SlideState | undefined })[]; seen?: boolean | undefined }
