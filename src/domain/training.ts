// 5.14 Training in the weekly planner. Arete's bridge file carries the last four weeks of training (time asleep, the
// training habits scheduled each day, what you did and whether it was hard), its weekly plan and the training program.
// The weekly planner shows each day's training and a few notes on recovery and load. It never moves a workout:
// Arete owns habit tasks (5.13), so a change to the training plan is made in Arete.
// Pure functions, so they can be tested.
import { addDays, fromYmd, ymd } from "../lib/dates";

export interface TrainingSession { kind: string; minutes: number | null; hard: boolean }
export interface TrainingDay { date: string; sleepMinutes: number | null; planned: string[]; sessions: TrainingSession[] }
export interface TrainingProgram { name: string; kind: string; start: string; weeks: number }
export interface AreteTraining { plan: string[][]; program: TrainingProgram | null; days: TrainingDay[] }

const str = (v: unknown): v is string => typeof v === "string";
const isDate = (v: unknown): v is string => str(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const kinds = (v: unknown) => (Array.isArray(v) ? v.filter(str).slice(0, 8).map((k) => k.slice(0, 20)) : []);

/** Arete's training history, or null when it's missing or odd. Tolerant: a bad day or session is dropped, not the lot. */
export function parseTraining(v: unknown): AreteTraining | null {
  const t = v as Record<string, unknown> | null | undefined;
  if (!t || typeof t !== "object" || !Array.isArray(t.days)) return null;
  const plan = Array.from({ length: 7 }, (_, i) => kinds(Array.isArray(t.plan) ? t.plan[i] : null));
  const p = t.program as Record<string, unknown> | null | undefined;
  const program = p && str(p.name) && str(p.kind) && isDate(p.start) && typeof p.weeks === "number" && p.weeks > 0
    ? { name: p.name.slice(0, 60), kind: p.kind, start: p.start, weeks: Math.round(p.weeks) } : null;
  const days = t.days.slice(-60).flatMap((x): TrainingDay[] => {
    const d = x as Record<string, unknown> | null;
    if (!d || !isDate(d.date)) return [];
    const sessions = (Array.isArray(d.sessions) ? d.sessions : []).slice(0, 12).flatMap((y): TrainingSession[] => {
      const s = y as Record<string, unknown> | null;
      return s && str(s.kind) ? [{ kind: s.kind.slice(0, 20), minutes: typeof s.minutes === "number" && s.minutes > 0 ? s.minutes : null, hard: s.hard === true }] : [];
    });
    return [{ date: d.date, sleepMinutes: typeof d.sleepMinutes === "number" && d.sleepMinutes > 0 ? d.sleepMinutes : null, planned: kinds(d.planned), sessions }];
  });
  return { plan, program, days };
}

/** How old Arete's file may be for its training history to still count (the rest of the file only counts on its own day). */
export const TRAINING_STALE_DAYS = 3;

/** The training history from Arete's file, even one written a day or two ago (Arete closed since); null if older or missing. */
export function parseAreteTraining(raw: unknown, today: string): AreteTraining | null {
  const r = raw as Record<string, unknown> | null | undefined;
  if (!r || typeof r !== "object" || r.app !== "arete" || !isDate(r.date)) return null;
  if (r.date > today || r.date < ymd(addDays(fromYmd(today), -TRAINING_STALE_DAYS))) return null;
  return parseTraining(r.training);
}

// ---------- the week ahead ----------

export interface PlannedSession { kind: string; hard: boolean }
export interface TrainingDayPlan { key: string; sessions: PlannedSession[] }
export interface TrainingWeek {
  days: TrainingDayPlan[];
  /** "Base block · week 4 of 8", or when it starts or has just ended. */
  program: string | null;
  notes: string[];
}

const LABEL: Record<string, string> = { lift: "Lift", row: "Row", walk: "Walk", run: "Run", hike: "Hike", climb: "Climb", other: "Training" };
export const kindLabel = (k: string) => LABEL[k] || k.charAt(0).toUpperCase() + k.slice(1);
const weekday = (key: string) => (fromYmd(key).getDay() + 6) % 7;   // Monday = 0, as in Arete's plan
const dayName = (key: string) => fromYmd(key).toLocaleDateString("en-US", { weekday: "short" });
const SHORT_NIGHT = 360;   // under six hours asleep
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };

/** The kinds a day's training habits are scheduled for: the same weekday's most recent entry in the history. */
function habitKinds(training: AreteTraining, key: string): string[] {
  const same = training.days.filter((d) => d.date < key && weekday(d.date) === weekday(key));
  return same.at(-1)?.planned ?? [];
}

/** Kinds planned on a day: Arete's weekly plan for that weekday, plus any training habit scheduled then (each kind as often as either has it). */
export function plannedKinds(training: AreteTraining, key: string): string[] {
  const a = training.plan[weekday(key)] || [], b = habitKinds(training, key);
  const out: string[] = [];
  for (const k of new Set([...a, ...b])) {
    const n = Math.max(a.filter((x) => x === k).length, b.filter((x) => x === k).length);
    for (let i = 0; i < n; i++) out.push(k);
  }
  return out;
}

/**
 * Whether a planned session is likely hard: that kind was hard on at least half of the last four same weekdays it was
 * done (lower-body lifts and intervals tend to fall on the same day each week).
 */
export function likelyHard(training: AreteTraining, key: string, kind: string): boolean {
  const past = training.days.filter((d) => d.date < key && weekday(d.date) === weekday(key) && d.sessions.some((s) => s.kind === kind)).slice(-4);
  return past.length > 0 && past.filter((d) => d.sessions.some((s) => s.kind === kind && s.hard)).length * 2 >= past.length;
}

/** The program's line for a week, or null when the week is outside it (and it doesn't start or end near it). */
export function programLine(p: TrainingProgram | null, keys: string[]): string | null {
  const first = keys[0], last = keys[keys.length - 1];
  if (!p || first === undefined || last === undefined) return null;
  const weekOf = (key: string) => Math.floor(Math.round((fromYmd(key).getTime() - fromYmd(p.start).getTime()) / 864e5) / 7) + 1;
  const end = ymd(addDays(fromYmd(p.start), p.weeks * 7 - 1));
  if (p.start > last) return p.start <= ymd(addDays(fromYmd(last), 7)) ? `${p.name} starts ${fromYmd(p.start).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}` : null;
  if (end < first) return null;
  const inside = keys.filter((k) => k >= p.start && k <= end);
  const from = inside.find((k) => weekday(k) === 0) || inside[0];
  if (from === undefined) return null;
  const w = weekOf(from);
  return `${p.name} · week ${w} of ${p.weeks}${w === p.weeks ? " (the last)" : ""}`;
}

/**
 * The training for the days being planned, and up to three notes: a hard session the day after another, the week's load
 * against what you've done lately, and (5.14) a pattern from your own history: planned sessions missed after short nights.
 */
export function trainingWeek(training: AreteTraining | null | undefined, keys: string[]): TrainingWeek | null {
  if (!training) return null;
  const days: TrainingDayPlan[] = keys.map((key) => ({ key, sessions: plannedKinds(training, key).map((kind) => ({ kind, hard: likelyHard(training, key, kind) })) }));
  const program = programLine(training.program, keys);
  if (!days.some((d) => d.sessions.length) && !program && !training.days.some((d) => d.sessions.length)) return null;
  const notes: string[] = [];

  // Recovery: a hard session the day after a hard one (planned, or done the day before the first planned day).
  const hardOn = new Map<string, boolean>(days.map((d) => [d.key, d.sessions.some((s) => s.hard)]));
  const firstKey = keys[0];
  const before = firstKey === undefined ? undefined : training.days.find((d) => d.date === ymd(addDays(fromYmd(firstKey), -1)));
  if (before) hardOn.set(before.date, before.sessions.some((s) => s.hard));
  for (const d of days) {
    const prev = ymd(addDays(fromYmd(d.key), -1));
    if (hardOn.get(d.key) && hardOn.get(prev)) {
      const what = d.sessions.find((s) => s.hard)!;
      notes.push(`${dayName(d.key)}'s ${kindLabel(what.kind).toLowerCase()} is usually hard, and so was ${dayName(prev)}: two hard days in a row. Keep ${dayName(d.key)} easier, or move one in Arete.`);
      break;
    }
  }

  // Load: sessions planned for the week (its last seven days) against what you did a week, over the last four.
  const span = days.slice(-7);
  const planned = span.reduce((s, d) => s + d.sessions.length, 0);
  const last28 = training.days.slice(-28);
  if (last28.length >= 21 && planned) {
    const perWeek = last28.reduce((s, d) => s + d.sessions.length, 0) / (last28.length / 7);
    const rounded = Math.round(perWeek * 10) / 10;
    if (planned >= perWeek * 1.4 + 1) notes.push(`${planned} session${planned === 1 ? "" : "s"} planned, and you've done about ${rounded} a week lately. Expect some to need their minimum.`);
    else if (perWeek >= planned * 1.5 + 1) notes.push(`${planned} session${planned === 1 ? "" : "s"} planned, fewer than the ${rounded} a week you've been doing.`);
  }

  // Pattern: planned sessions missed after short nights, when your history shows a clear difference.
  const p = shortNightPattern(training);
  if (p) notes.push(p.text);
  return { days, program, notes: notes.slice(0, 3) };
}

export interface NightPattern { shortMissed: number; short: number; otherMissed: number; other: number; text: string }

/**
 * 5.14: how often planned training was missed after a short night (under six hours, or under 85% of your usual) against
 * other nights, from the last four weeks. Null without at least three planned days after short nights and five after
 * others, or when the difference is under 30 points.
 */
export function shortNightPattern(training: AreteTraining): NightPattern | null {
  const slept = training.days.filter((d) => d.sleepMinutes != null);
  if (slept.length < 7) return null;
  const usual = median(slept.map((d) => d.sleepMinutes!));
  const today = training.days[training.days.length - 1]?.date;
  let short = 0, shortMissed = 0, other = 0, otherMissed = 0;
  for (const d of slept) {
    if (!d.planned.length || d.date === today) continue;   // today may not be over yet
    const missed = d.planned.some((k) => !d.sessions.some((s) => s.kind === k));
    if (d.sleepMinutes! < SHORT_NIGHT || d.sleepMinutes! < usual * 0.85) { short++; if (missed) shortMissed++; }
    else { other++; if (missed) otherMissed++; }
  }
  if (short < 3 || other < 5 || shortMissed / short - otherMissed / other < 0.3) return null;
  return { short, shortMissed, other, otherMissed,
    text: `After a short night you missed ${shortMissed} of ${short} planned training days, against ${otherMissed} of ${other} otherwise. On those mornings, plan for the minimum.` };
}
