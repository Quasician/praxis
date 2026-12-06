// 6.15 One "+" for everything: what you type in plain words, read as the thing you meant. "lunch salad 600" logs a meal,
// "weighed 181.4" a weigh-in, "ran 30 min" a session, "project: learn guitar" starts a project, "habit: stretch every
// morning" makes a habit, several lines are a brain dump, and anything else ("call bank 3pm") is a task for Todoist,
// whose own reader picks up the date and time. Pure: no I/O, so every reading is tested.
import type { ActivityKind } from "../../arete/src/shared/types";
import { slotAt, type MealSlotName } from "./logEntry";

export type Added =
  | { kind: "task"; text: string }
  | { kind: "meal"; slot: MealSlotName; description: string; kcal?: number; proteinG?: number }
  | { kind: "weight"; value: number; unit: "lb" | "kg" }
  | { kind: "session"; activity: ActivityKind; minutes: number; note?: string }
  | { kind: "project"; goal: string }
  | { kind: "habit"; text: string }
  | { kind: "dump"; text: string }
  | { kind: "note"; text: string };

export interface ReadOptions {
  /** Now, for the meal a bare "ate …" is. */
  now: Date;
  /** Your weight units, for a weigh-in typed without them. */
  units: "lb" | "kg";
  /** Arete's engine takes writes: meals, weigh-ins, sessions and habits can be logged. Without it they're tasks. */
  log: boolean;
}

const SLOTS: MealSlotName[] = ["breakfast", "lunch", "dinner", "snack"];

/** Words for a session, and the kind each one is. */
const ACTIVITY_WORDS: [RegExp, ActivityKind][] = [
  [/^(lift(ed|ing)?|gym|weights|strength)$/, "lift"],
  [/^(ran|run|running|jog(ged|ging)?)$/, "run"],
  [/^(walk(ed|ing)?)$/, "walk"],
  [/^(row(ed|ing)?|erg)$/, "row"],
  [/^(climb(ed|ing)?|boulder(ed|ing)?)$/, "climb"],
  [/^(hike|hiked|hiking)$/, "hike"],
  [/^(stretch(ed|ing)?|yoga|mobility)$/, "stretch"],
  [/^(meditat(e|ed|ion|ing))$/, "meditate"],
  [/^(piano)$/, "piano"],
  [/^(guitar|music)$/, "music"],
  [/^(drew|draw(ing)?|paint(ed|ing)?|sketch(ed|ing)?|art)$/, "art"],
  [/^(bike|biked|biking|cycl(e|ed|ing)|rode|swim|swam|swimming)$/, "other"],
];
const activityOf = (w: string): ActivityKind | null => ACTIVITY_WORDS.find(([re]) => re.test(w))?.[1] ?? null;

/** Words that put something in the future: a task with a date, not something you did. ("today" is fine for a log.) */
const LATER = /\b(tonight|tomorrow|tmrw?|mon(day)?|tues?(day)?|wed(nesday)?|thu(rs?(day)?)?|fri(day)?|sat(urday)?|sun(day)?|next|every|daily|weekly|noon|in \d+ (days?|weeks?|months?))\b|\bat \d|\b\d{1,2}(:\d\d)?\s?(am|pm)\b/i;

/** "45", "45 min", "1h", "1.5 hours", "1h 10m", "1:10" at the start of `s`: minutes and what's left. */
function leadingSpan(s: string, bare: boolean): { minutes: number; rest: string } | null {
  const t = s.trim();
  const hm = /^(\d{1,2})\s*h(?:rs?|ours?)?\s*(\d{1,2})\s*m(?:in(?:s|utes?)?)?\b\s*(.*)$/i.exec(t) || /^(\d{1,2}):(\d{2})\b\s*(.*)$/.exec(t);
  if (hm?.[1] && hm[2]) return ok(Number(hm[1]) * 60 + Number(hm[2]), hm[3] ?? "");
  const h = /^(\d{1,2}(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b\s*(.*)$/i.exec(t) || /^(an?|one)\s+hours?\b\s*(.*)$/i.exec(t);
  if (h?.[1]) return ok(Math.round((/^\d/.test(h[1]) ? Number(h[1]) : 1) * 60), h[2] ?? "");
  const m = /^(\d{1,3})\s*(?:m|mins?|minutes?)\b\s*(.*)$/i.exec(t) || (bare ? /^(\d{1,3})\b(?!\s*(?:k\b|km|mi|miles?|kg|lbs?|reps?|x)\b)\s*(.*)$/i.exec(t) : null);
  if (m?.[1]) return ok(Number(m[1]), m[2] ?? "");
  return null;
  function ok(minutes: number, rest: string) { return minutes >= 1 && minutes <= 600 ? { minutes, rest: rest.trim() } : null; }
}

/** "ran 30 min", "lift 45", "lifted for an hour, legs", "45 min run": a session; null when it isn't one. */
function readSession(t: string): Extract<Added, { kind: "session" }> | null {
  const words = t.split(/\s+/);
  const first = (words[0] ?? "").toLowerCase().replace(/[,:]$/, "");
  const lead = activityOf(first);
  if (lead) {
    const after = words.slice(1).join(" ").replace(/^for\s+/i, "");
    const span = leadingSpan(after, true);
    if (span) return session(lead, span.minutes, span.rest);
    // "ran 5k in 32 min": the length further on.
    const any = /\b(?:in|for)?\s*(\d{1,3})\s*(?:m|mins?|minutes?)\b|\b(?:in|for)?\s*(\d{1,2}(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b/i.exec(after);
    const minutes = any ? (any[1] ? Number(any[1]) : Math.round(Number(any[2]) * 60)) : 0;
    if (any && minutes >= 1 && minutes <= 600) return session(lead, minutes, (after.slice(0, any.index) + after.slice(any.index + any[0].length)).replace(/\s+/g, " "));
    return null;
  }
  // "45 min run", "1h walk with Sam"
  const span = leadingSpan(t, false);
  if (span) {
    const [w = "", ...rest] = span.rest.split(/\s+/);
    const kind = activityOf(w.toLowerCase().replace(/[,:]$/, ""));
    if (kind) return session(kind, span.minutes, rest.join(" "));
  }
  return null;
  function session(activity: ActivityKind, minutes: number, rest: string): Extract<Added, { kind: "session" }> {
    const note = rest.replace(/^[,;:–—-]\s*/, "").trim();
    return { kind: "session", activity, minutes, ...(note ? { note: note.slice(0, 120) } : {}) };
  }
}

/** "lunch salad 600", "breakfast: oats, 350 kcal, 20g protein", "ate a burrito": a meal; null when it isn't one. */
function readMeal(t: string, now: Date): Extract<Added, { kind: "meal" }> | null {
  const m = /^(breakfast|lunch|dinner|supper|snack|ate|eaten)\b[:,\s-]*(.*)$/i.exec(t);
  if (!m?.[1]) return null;
  const head = m[1].toLowerCase();
  const slot: MealSlotName = head === "supper" ? "dinner" : (SLOTS as string[]).includes(head) ? head as MealSlotName : slotAt(now);
  let rest = m[2] ?? "";
  let proteinG: number | undefined;
  const p = /[,;]?\s*(?:(\d{1,3})\s*g(?:rams?)?\s*(?:of\s+)?protein|protein\s*:?\s*(\d{1,3})\s*g?)\b/i.exec(rest);
  if (p) { proteinG = Number(p[1] ?? p[2]); rest = (rest.slice(0, p.index) + rest.slice(p.index + p[0].length)).trim(); }
  let kcal: number | undefined;
  const k = /[,;]?\s*(\d{2,4})\s*(?:kcals?|cals?|calories)?\s*$/i.exec(rest);
  if (k?.[1] && Number(k[1]) >= 20 && Number(k[1]) <= 5000) { kcal = Number(k[1]); rest = rest.slice(0, k.index).trim(); }
  rest = rest.replace(/[,;:–—-]+$/, "").trim();
  // "dinner with Sam", "lunch at Nopa": plans, not a meal eaten, unless it says how much.
  if (kcal === undefined && proteinG === undefined && head !== "ate" && head !== "eaten" && (/^(with|at|for|plans?|reservation|meeting|date)\b/i.test(rest) || !rest)) return null;
  const description = (rest || slot).slice(0, 500);
  return { kind: "meal", slot, description, ...(kcal !== undefined ? { kcal } : {}), ...(proteinG !== undefined ? { proteinG } : {}) };
}

/** "weighed 181.4", "weight: 82.3 kg", "181.4 lb": a weigh-in in a believable range; null when it isn't one. */
function readWeight(t: string, units: "lb" | "kg"): Extract<Added, { kind: "weight" }> | null {
  const m = /^(?:weigh(?:ed|t)?(?:\s+in)?(?:\s+at)?|weigh-in|wt|scale)\s*:?\s*(\d{2,3}(?:[.,]\d{1,2})?)\s*(lbs?|pounds?|kgs?|kilos?)?$/i.exec(t)
    || /^(\d{2,3}(?:[.,]\d{1,2})?)\s*(lbs?|pounds?|kgs?|kilos?)$/i.exec(t);
  if (!m?.[1]) return null;
  const value = Number(m[1].replace(",", "."));
  const unit: "lb" | "kg" = m[2] ? (/^k/i.test(m[2]) ? "kg" : "lb") : units;
  const [lo, hi] = unit === "lb" ? [60, 700] : [27, 320];
  return Number.isFinite(value) && value >= lo && value <= hi ? { kind: "weight", value, unit } : null;
}

/** Reads what you typed in the "+" box. Never fails: what isn't anything else is a task. */
export function readAdd(input: string, opts: ReadOptions): Added | null {
  const lines = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const whole = lines.join("\n");
  const dump = /^(?:brain\s*)?dump\s*:?\s*([\s\S]*)$/i.exec(whole);
  if (dump) return { kind: "dump", text: (dump[1] ?? "").trim() };
  if (lines.length > 1) return { kind: "dump", text: whole };

  const t = (lines[0] ?? "").replace(/\s+/g, " ");
  let m = /^(?:note|idea|jot)\s*:\s*(.+)$/i.exec(t);
  if (m?.[1]) return { kind: "note", text: m[1] };
  m = /^(?:new\s+)?(?:project|goal)\s*:?\s+(.+)$/i.exec(t);
  if (m?.[1] && (/:/.test(t) || /^new\s/i.test(t))) return { kind: "project", goal: m[1].trim() };
  m = /^(?:add\s+(?:a\s+)?)?(?:new\s+)?habit\s*:?\s+(.+)$/i.exec(t);
  if (m?.[1] && opts.log) return { kind: "habit", text: m[1].trim() };

  if (opts.log) {
    const weight = readWeight(t, opts.units);
    if (weight) return weight;
    const logged = LATER.test(t) ? null : readMeal(t, opts.now) ?? readSession(t);
    if (logged) return logged;
  }
  return { kind: "task", text: t };
}

/** A habit as a Todoist task: repeating (every day unless you said when) and labelled @habit, so Arete keeps it. */
export function habitTaskText(text: string): string {
  const t = text.trim().replace(/\s*@habit\b/i, "");
  const repeats = /\b(every|daily|weekdays|weekends|each)\b/i.test(t);
  return `${t}${repeats ? "" : " every day"} @habit`;
}

const ACTIVITY_NAMES: Partial<Record<ActivityKind, string>> = { lift: "lift", run: "run", walk: "walk", row: "row", climb: "climb", hike: "hike", stretch: "stretch", meditate: "meditation", piano: "piano", music: "music", art: "art", other: "workout" };
export const activityName = (k: ActivityKind) => ACTIVITY_NAMES[k] ?? k;
const minutesText = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m} min`);

/** One line on what Enter will do, shown under the box as you type. */
export function describeAdd(a: Added): string {
  switch (a.kind) {
    case "task": return `Adds a task to Todoist: “${a.text}”`;
    case "meal": return `Logs ${a.slot}: ${a.description}${a.kcal !== undefined ? ` · ${a.kcal} kcal` : " · Claude estimates the calories"}${a.proteinG !== undefined ? ` · ${a.proteinG} g protein` : ""}`;
    case "weight": return `Logs a weigh-in: ${a.value} ${a.unit}`;
    case "session": return `Logs a ${activityName(a.activity)}: ${minutesText(a.minutes)}${a.note ? ` · ${a.note}` : ""}`;
    case "project": return `Starts a project: “${a.goal}” (Claude can draw the steps)`;
    case "habit": return `Makes a habit: “${habitTaskText(a.text).replace(/ @habit$/, "")}”`;
    case "dump": return a.text ? `Brain dump: Claude sorts ${a.text.split("\n").length > 1 ? `these ${a.text.split("\n").length} lines` : "this"} into tasks` : "Opens the brain dump";
    case "note": return `Saves a note to your Obsidian Inbox`;
  }
}

/** What the "+" box shows as examples. */
export const ADD_EXAMPLES = ["call bank 3pm", "lunch salad 600", "weighed 181.4", "ran 30 min", "project: learn guitar", "habit: stretch every morning"];
