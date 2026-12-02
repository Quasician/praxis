// 5.9 Time windows: some things belong at a time of day. Reading goes under the morning light, not at night; chores
// after work; bedtime wind-down before bed. The planner puts a task in its window, keeps the window free for it while it
// waits its turn, and (strict) won't plan it anywhere else: with no room in the window, it waits for another day.
//
// (Not @ctx-errands: the phone mirror gives every task a context, and errands is where the unclear ones land.)
// Drafts come from your own tasks: each template below is offered only when some of your open tasks match it, and the
// settings show which ones. Nothing here names a task of yours; the words are generic.
import { parseDue } from "../lib/dates";
import { workBand } from "./planner";
import { parseWindow } from "./contexts";
import type { PlannerSettings, Task, TimeWindow } from "../lib/types";

const fold = (s: string) => s.toLowerCase().normalize("NFKC");

/** The pieces of a window's `match`: words, @labels and #Projects. */
export function terms(match: string) {
  const parts = match.split(",").map((p) => p.trim()).filter(Boolean);
  return {
    words: parts.filter((p) => !/^[@#]/.test(p)).map(fold),
    labels: parts.filter((p) => p.startsWith("@")).map((p) => fold(p.slice(1))),
    projects: parts.filter((p) => p.startsWith("#")).map((p) => fold(p.slice(1))),
  };
}

/**
 * Does a task belong to this window? A word matches a whole word in its name ("read" matches "Read 20 pages", not
 * "Get ready"); end it with * to match the start of words ("meditat*" matches "Meditation"). Emoji match anywhere.
 */
export function matches(t: Task, w: TimeWindow, project = ""): boolean {
  const { words, labels, projects } = terms(w.match);
  const name = fold(t.content);
  if (labels.some((l) => (t.labels || []).some((x) => fold(x) === l))) return true;
  if (projects.some((p) => fold(project) === p)) return true;
  return words.some((wd) => {
    if (!/^[\p{L}\p{N}]/u.test(wd)) return name.includes(wd);                     // an emoji or symbol: anywhere
    const prefix = wd.endsWith("*"), stem = prefix ? wd.slice(0, -1) : wd;
    const esc = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}${prefix ? "" : "($|[^\\p{L}\\p{N}])"}`, "u").test(name);
  });
}

/** The first window a task belongs to (the list's order decides when two match). */
export const windowOf = (t: Task, windows: TimeWindow[] | undefined, project = "") => (windows || []).find((w) => matches(t, w, project)) || null;

/** A window's range on a given day (work day or day off), minutes of the day, or null for no preference that day. */
export function rangeOn(w: TimeWindow, cfg: PlannerSettings, day: Date): [number, number] | null {
  return parseWindow(workBand(cfg, day) ? w.work : w.off);
}

const fmt = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return `${(h % 12) || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`; };
export const fmtRange = (r: [number, number] | null) => (r ? `${fmt(r[0])}–${fmt(r[1])}` : "any time");

// ---------- drafts ----------

/** Generic starting points. `id`s are stable so a draft you dismissed stays dismissed. */
export const TEMPLATES: TimeWindow[] = [
  { id: "morning-reading", name: "Morning reading", match: "read, reading, 📚, 📘, 📖, #Reading List, #Books to Read", work: "06:00-07:00", off: "06:30-09:30", strict: true,
    why: "Under the morning light lamp, not at night" },
  { id: "wind-down", name: "Bedtime wind-down", match: "meditat*, 🧘, wind down, journal*", work: "21:30-22:45", off: "21:30-22:45", strict: true,
    why: "Right before bed" },
  { id: "morning-cardio", name: "Easy cardio", match: "zone 2, easy flush, morning walk", work: "06:00-07:00", off: "06:30-10:30",
    why: "Easy cardio before the day starts" },
  { id: "lifting", name: "Lifting", match: "lifting, lift, hevy, strength", work: "15:30-18:30", off: "09:00-17:00",
    why: "After work, when you get home" },
  { id: "chores", name: "Chores", match: "@chores, clean, vacuum, laundry, wipe, trash, dishes, filter", work: "17:30-20:00", off: "09:00-12:30",
    why: "After work on weekdays, mornings on days off" },
  { id: "money", name: "Money & admin", match: "@ctx-money, pay, bill, net worth, budget, taxes", work: "15:30-19:00", off: "09:00-13:00",
    why: "While your head is still fresh, not last thing at night" },
  { id: "people", name: "Calls & people", match: "@ctx-people, call, birthday, text, catch up", work: "17:30-20:30", off: "10:00-19:00",
    why: "When people are around to pick up" },
  { id: "errands", name: "Errands", match: "buy, return, pick up, drop off, errand*", work: "15:30-19:00", off: "10:00-17:00",
    why: "While shops are open" },
];

export interface Draft { window: TimeWindow; tasks: Task[] }

/** The templates some of your open tasks match, with those tasks (each task counted once, under its first match). */
export function draftWindows(active: Task[], projectOf: (t: Task) => string, templates = TEMPLATES): Draft[] {
  const taken = new Set<string>();
  const out: Draft[] = [];
  for (const w of templates) {
    const tasks = active.filter((t) => !taken.has(t.id) && !t.checked && matches(t, w, projectOf(t)));
    tasks.forEach((t) => taken.add(t.id));
    if (tasks.length) out.push({ window: w, tasks });
  }
  return out;
}

// ---------- repeats set at the wrong time ----------

const DAYS: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** Which weekdays a repeat falls on ("every wed, sat at 7:30pm" → [3, 6]; "every day" → all), or null when unclear. */
export function repeatDays(str: string): number[] | null {
  const s = str.toLowerCase();
  if (/every\s+(day|night|morning|evening)\b|\bdaily\b/.test(s)) return [0, 1, 2, 3, 4, 5, 6];
  if (/every\s+weekday/.test(s)) return [1, 2, 3, 4, 5];
  if (/every\s+weekend/.test(s)) return [0, 6];
  const found = [...s.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)(day|days|s|sday|nesday|rs|rsday|urday)?\b/g)].flatMap((m) => { const d = DAYS[m[1] ?? ""]; return d === undefined ? [] : [d]; });
  return found.length ? [...new Set(found)].sort() : null;
}

const AT = /\s+at\s+\d{1,2}(:\d{2})?\s*(am|pm)?/i;

export interface Misfit { task: Task; window: TimeWindow; at: number; suggest: number | null; newString: string | null }

/**
 * Timed repeats that sit outside a strict window (Reading at 7:30pm when reading belongs in the morning). The planner
 * leaves timed tasks where you put them, so these need their repeat changed: `suggest` is a start that's inside the
 * window on every day it repeats (null when its days' windows don't overlap), and `newString` the repeat with it.
 */
export function misfits(active: Task[], windows: TimeWindow[] | undefined, cfg: PlannerSettings, projectOf: (t: Task) => string): Misfit[] {
  const out: Misfit[] = [];
  for (const t of active) {
    if (!t.due?.is_recurring) continue;
    const d = parseDue(t.due);
    if (!d?.hasTime) continue;
    const w = windowOf(t, windows, projectOf(t));
    if (!w?.strict) continue;
    const at = d.d.getHours() * 60 + d.d.getMinutes(), len = t.duration?.unit === "minute" ? t.duration.amount : 30;
    const days = repeatDays(t.due.string || "") || [d.d.getDay()];
    const ranges = days.map((dow) => { const x = new Date(d.d); x.setDate(x.getDate() + ((dow - x.getDay() + 7) % 7)); return rangeOn(w, cfg, x); });
    if (ranges.every((r) => !r)) continue;                                        // no preference on its days
    const inside = ranges.every((r) => !r || (at >= r[0] && at + len <= r[1]));
    if (inside) continue;
    const set = ranges.filter((r): r is [number, number] => !!r);
    const lo = Math.max(...set.map((r) => r[0])), hi = Math.min(...set.map((r) => r[1]));
    const suggest = hi - lo >= len ? lo : null;
    const newString = suggest !== null && AT.test(t.due.string || "") ? (t.due.string || "").replace(AT, ` at ${fmt(suggest)}`) : null;
    out.push({ task: t, window: w, at, suggest, newString });
  }
  return out;
}
