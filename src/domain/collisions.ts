// 5.6 Repeating tasks that keep landing on the same day: the monthly bills, the Net Worth doc, a filter and the leather
// conditioner all on the 28th. Each one's rhythm is fine on its own; together they make one day heavy, over and over.
// This projects each repeating task's dates for the next few weeks (the common Todoist phrasings), finds days where three
// or more land together, and suggests moving the ones whose rhythm restarts from their date ("every month", "every 3
// weeks"…): bills and other date-bound tasks stay put. Pure.
import { addDays, parseDue, startOfToday, ymd } from "../lib/dates";
import { blockMinutes } from "../lib/tasks";
import type { Task } from "../lib/types";

const WD = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WD_SHORT = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, other: 2 };

export type Rhythm =
  | { kind: "days"; n: number; relative: true }
  | { kind: "weekdays"; days: number[]; relative: false }
  | { kind: "monthday"; day: number; months: number; relative: boolean }
  | { kind: "once"; relative: false };

/** What a Todoist repeat phrase means, for the common ones; anything else counts once (its next date). */
export function rhythmOf(phrase: string, firstDay: Date): Rhythm {
  const s = phrase.toLowerCase().replace(/\s+at\s+.*$/, "").replace(/\s+(starting|ending|until|from)\s+.*$/, "").replace(/^every!/, "every").trim();
  const n = (w?: string) => (w ? (/^\d+$/.test(w) ? +w : NUM[w] || 1) : 1);
  let m: RegExpMatchArray | null;
  if (/^(every )?(day|daily|weekday|workday)s?$/.test(s) || /^every (day|weekday|workday)$/.test(s)) return { kind: "days", n: 1, relative: true };
  if ((m = s.match(/^every (\d+|two|three|four|five|six|other) days?$/))) return { kind: "days", n: n(m[1]), relative: true };
  if (/^(every week|weekly)$/.test(s)) return { kind: "days", n: 7, relative: true };
  if ((m = s.match(/^every (\d+|two|three|four|five|six|other) weeks?$/))) return { kind: "days", n: 7 * n(m[1]), relative: true };
  if (/^(every month|monthly)$/.test(s)) return { kind: "monthday", day: firstDay.getDate(), months: 1, relative: true };
  if ((m = s.match(/^every (\d+|two|three|four|five|six|other) months?$/))) return { kind: "monthday", day: firstDay.getDate(), months: n(m[1]), relative: true };
  if ((m = s.match(/^every (?:month on the )?(\d{1,2})(?:st|nd|rd|th)$/)) && m[1]) return { kind: "monthday", day: +m[1], months: 1, relative: false };
  if ((m = s.match(/^every month on the (\d{1,2})(?:st|nd|rd|th)?$/)) && m[1]) return { kind: "monthday", day: +m[1], months: 1, relative: false };
  const DAYNAME = "(?:mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)";
  if ((m = s.match(new RegExp(`^every (${DAYNAME}(?:\\s*(?:,|and)\\s*${DAYNAME})*)$`))) && m[1]) {
    const days = m[1].split(/\s*(?:,|and)\s*/).filter(Boolean).map((w) => WD_SHORT.indexOf(w.trim().slice(0, 3))).filter((i) => i >= 0);
    if (days.length) return { kind: "weekdays", days, relative: false };
  }
  void WD;
  return { kind: "once", relative: false };
}

/** The task's dates from its next due up to `to` (YYYY-MM-DD strings). */
export function datesOf(t: Task, to: Date): string[] {
  const d = parseDue(t.due);
  if (!d) return [];
  const first = new Date(d.d.getFullYear(), d.d.getMonth(), d.d.getDate());
  const r = rhythmOf(t.due?.string || "", first);
  const out: string[] = [];
  if (r.kind === "once") return first <= to ? [ymd(first)] : [];
  if (r.kind === "days") { for (let x = first; x <= to && out.length < 400; x = addDays(x, r.n)) out.push(ymd(x)); return out; }
  if (r.kind === "weekdays") { for (let x = first; x <= to; x = addDays(x, 1)) if (r.days.includes(x.getDay())) out.push(ymd(x)); return out; }
  for (let i = 0; out.length < 60; i += r.months) {
    const y = first.getFullYear(), mo = first.getMonth() + i;
    const last = new Date(y, mo + 1, 0).getDate();
    const x = new Date(y, mo, Math.min(r.day, last));
    if (x > to) break;
    if (x >= first) out.push(ymd(x));
  }
  return out;
}

/** Repeating tasks whose date is part of their meaning: bills, rent, cards, taxes. Those never move. */
export const DATE_BOUND = /\b(pay|bill|rent|card|tax|taxes|invoice|loan|mortgage|renew)\b/i;

export interface Collision { day: string; tasks: { id: string; title: string; min: number }[]; move: { id: string; title: string; to: string; shift: number }[] }

/**
 * Days in the next `weeks` where `min` or more occasional repeating tasks land together (daily habits and fixed-weekday
 * routines are left out: they're meant to be there). For each, which movable ones to shift and where to: the nearest day
 * (up to 6 days later, never earlier than tomorrow) that holds none of these tasks.
 */
export function collisions(active: Task[], weeks = 8, min = 3, now = new Date()): Collision[] {
  const t0 = startOfToday(), to = addDays(t0, weeks * 7);
  const occasional = active.filter((t) => {
    if (!t.due?.is_recurring) return false;
    const d = parseDue(t.due);
    if (!d) return false;
    const r = rhythmOf(t.due.string || "", d.d);
    return !(r.kind === "weekdays" || (r.kind === "days" && r.n < 14));
  });
  const byDay = new Map<string, Task[]>();
  for (const t of occasional) for (const day of datesOf(t, to)) if (day >= ymd(t0)) byDay.set(day, [...(byDay.get(day) || []), t]);
  const taken = new Set(byDay.keys());
  const moved = new Set<string>(), out: Collision[] = [];
  for (const [day, tasks] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (tasks.length < min) continue;
    const movable = tasks.filter((t) => !moved.has(t.id) && !DATE_BOUND.test(t.content) && rhythmOf(t.due!.string || "", parseDue(t.due)!.d).relative)
      .sort((a, b) => blockMinutes(a) - blockMinutes(b));
    const need = tasks.length - (min - 1), move: Collision["move"] = [];
    for (const t of movable.slice(0, need)) {
      for (let k = 1; k <= 6; k++) {
        const cand = ymd(addDays(new Date(`${day}T12:00:00`), k));
        if (cand <= ymd(now) || taken.has(cand)) continue;
        taken.add(cand); moved.add(t.id);
        move.push({ id: t.id, title: t.content, to: cand, shift: k });
        break;
      }
    }
    out.push({ day, tasks: tasks.map((t) => ({ id: t.id, title: t.content, min: blockMinutes(t) })), move });
  }
  return out;
}
