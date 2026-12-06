// Progress's overview: one tile per section, each a headline number and a small chart of the last weeks, worked out
// from what Arete's engine and Praxis's record already hold. Pure: the window fetches, these shape.
import { morningTrend } from "../../arete/src/shared/logic";
import type { WeightEntry } from "../../arete/src/shared/types";
import type { ReadingPlan } from "../../arete/src/shared/reading";
import type { AreteToday } from "./arete";
import type { AreteTraining } from "./training";
import type { DayStat } from "./progress";

/** One point of a tile's chart: its day (YYYY-MM-DD) and value, or null where there's nothing that day. */
export interface Point { date: string; value: number | null }

const KG_TO_LB = 2.20462;
/** Weight trend in the user's units: the same 7-day morning average Arete's Body page draws. */
export const WEIGHT_TREND_DAYS = 7;

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** The `n` days up to and including `today`, oldest first. */
export const lastDays = (today: string, n: number): string[] => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const present = (ps: Point[]): number[] => ps.flatMap((p) => (p.value === null ? [] : [p.value]));

// ---------- planning ----------

export interface PlanningTile { week: number | null; lastWeek: number | null; points: Point[] }
/** Share of planned items done each day (null on a day with no plan), and this week's and last week's shares. */
export function planningTile(days: DayStat[]): PlanningTile {
  const share = (xs: DayStat[]) => {
    const planned = xs.reduce((n, d) => n + d.planned, 0);
    return planned ? xs.reduce((n, d) => n + d.plannedDone, 0) / planned : null;
  };
  return {
    week: share(days.slice(-7)),
    lastWeek: share(days.slice(-14, -7)),
    points: days.map((d) => ({ date: d.day, value: d.planned ? d.plannedDone / d.planned : null })),
  };
}

// ---------- habits ----------

export interface HabitBar { name: string; strength: number; stage: string; doneToday: boolean; due: boolean }
export interface HabitsTile { due: number; done: number; bars: HabitBar[]; keepFirst: number }
/** Today's habits (done of due) and every active habit's strength, strongest first; upcoming and queued ones left out. */
export function habitsTile(arete: AreteToday | null): HabitsTile | null {
  if (!arete?.habits.length) return null;
  const active = arete.habits.filter((h) => h.stage !== "upcoming" && h.stage !== "queued");
  const due = arete.habits.filter((h) => h.scheduledToday);
  return {
    due: due.length,
    done: due.filter((h) => h.doneToday !== "none").length,
    keepFirst: arete.week?.keeping?.length ?? 0,
    bars: active
      .map((h) => ({ name: h.name, strength: h.strength, stage: h.stage, doneToday: h.doneToday !== "none", due: h.scheduledToday }))
      .sort((a, b) => b.strength - a.strength || a.name.localeCompare(b.name)),
  };
}

// ---------- training ----------

export interface TrainingTile { points: Point[]; hard: Set<string>; week: number; planned: number; minutesWeek: number }
const mondayOf = (date: string) => {
  const d = new Date(`${date}T12:00:00`);
  return addDays(date, -((d.getDay() + 6) % 7));
};
/** Minutes trained each of the last `n` days (null on a rest day), the hard days, and this week's sessions against the plan. */
export function trainingTile(training: AreteTraining | null, today: string, n = 28): TrainingTile | null {
  if (!training?.days.length) return null;
  const byDate = new Map(training.days.map((d) => [d.date, d]));
  const monday = mondayOf(today);
  const hard = new Set<string>();
  const points = lastDays(today, n).map((date) => {
    const d = byDate.get(date);
    if (!d?.sessions.length) return { date, value: null };
    if (d.sessions.some((s) => s.hard)) hard.add(date);
    // A session without a length still shows: a short bar rather than none.
    return { date, value: d.sessions.reduce((m, s) => m + (s.minutes ?? 20), 0) };
  });
  const week = training.days.filter((d) => d.date >= monday && d.date <= today);
  return {
    points, hard,
    week: week.reduce((n, d) => n + d.sessions.length, 0),
    minutesWeek: week.reduce((n, d) => n + d.sessions.reduce((m, s) => m + (s.minutes ?? 0), 0), 0),
    planned: training.plan.reduce((n, kinds) => n + kinds.length, 0),
  };
}

// ---------- sleep ----------

export interface SleepTile { points: Point[]; avg7: number | null; avgBefore: number | null; goal: number | null; atGoal: number; nights: number }
/** Time asleep each night of the last `n` from your watch (minutes, null without a reading; a night is the morning it ended), the last seven nights' average against the seven before. */
export function sleepTile(nights: { date: string; minutes: number | null }[], goal: number | null, today: string, n = 28): SleepTile | null {
  const byDate = new Map(nights.map((d) => [d.date, d.minutes]));
  const points = lastDays(today, n).map((date) => ({ date, value: byDate.get(date) ?? null }));
  const last7 = present(points.slice(-7)), before = present(points.slice(-14, -7));
  if (!present(points).length) return null;
  return {
    points, goal,
    avg7: mean(last7), avgBefore: mean(before),
    nights: last7.length,
    atGoal: goal === null ? 0 : last7.filter((m) => m >= goal).length,
  };
}

// ---------- weight ----------

export interface WeightTile { points: Point[]; latest: number | null; change: number | null; units: "lb" | "kg"; goal: { value: number; by: string } | null }
/**
 * The morning weight trend over the last `n` days in the user's units, its latest value and its change over seven days,
 * from every weigh-in (so the average at the start of the chart uses the days before it).
 */
export function weightTile(entries: WeightEntry[], units: "lb" | "kg", today: string, goal: { targetKg: number; by: string } | null, n = 90): WeightTile | null {
  if (!entries.length) return null;
  const k = units === "lb" ? KG_TO_LB : 1;
  const morning = morningTrend(entries, WEIGHT_TREND_DAYS).trend;
  // Only later-in-the-day weigh-ins and no usual evening gain learned yet: the trend of each day's last reading instead.
  const trend = morning.length ? morning : dailyTrend(entries);
  const from = addDays(today, -(n - 1));
  const byDate = new Map(trend.map((p) => [p.date, p.value * k]));
  const points = lastDays(today, n).map((date) => ({ date, value: byDate.get(date) ?? null }));
  if (!present(points).length) return null;
  const latest = trend.at(-1), weekAgo = trend.findLast((p) => p.date <= addDays(today, -7));
  return {
    points: points.filter((p) => p.date >= from),
    latest: latest ? latest.value * k : null,
    change: latest && weekAgo && latest.date > weekAgo.date ? (latest.value - weekAgo.value) * k : null,
    units,
    goal: goal ? { value: goal.targetKg * k, by: goal.by } : null,
  };
}

/** A trailing WEIGHT_TREND_DAYS-day average of each day's last reading (kg), one point per day with a reading. */
function dailyTrend(entries: WeightEntry[]): { date: string; value: number }[] {
  const last = new Map<string, WeightEntry>();
  for (const e of entries) { const had = last.get(e.date); if (!had || e.measuredAt >= had.measuredAt) last.set(e.date, e); }
  const days = [...last.values()].sort((a, b) => a.date.localeCompare(b.date));
  return days.map((d) => {
    const from = addDays(d.date, -(WEIGHT_TREND_DAYS - 1));
    const xs = days.filter((x) => x.date >= from && x.date <= d.date).map((x) => x.kg);
    return { date: d.date, value: xs.reduce((a, b) => a + b, 0) / xs.length };
  });
}

// ---------- food ----------

export interface FoodMeal { date: string; kcal: number | null; proteinG: number | null }
export interface FoodTile { points: Point[]; today: number | null; avg: number | null; protein: number | null; days: number }
/** Calories each of the last `n` days (null on a day with nothing logged), and the average over the days logged. */
export function foodTile(meals: FoodMeal[], today: string, n = 14): FoodTile | null {
  const kcal = new Map<string, number>(), protein = new Map<string, number>();
  for (const m of meals) {
    if (m.kcal !== null) kcal.set(m.date, (kcal.get(m.date) ?? 0) + m.kcal);
    if (m.proteinG !== null) protein.set(m.date, (protein.get(m.date) ?? 0) + m.proteinG);
  }
  const points = lastDays(today, n).map((date) => ({ date, value: kcal.get(date) ?? null }));
  // Today isn't over, so it doesn't pull the average down.
  const past = points.slice(0, -1).filter((p) => p.value !== null);
  if (!present(points).length) return null;
  return {
    points,
    today: kcal.get(today) ?? null,
    avg: mean(present(past)),
    protein: mean(past.flatMap((p) => { const g = protein.get(p.date); return g === undefined ? [] : [g]; })),
    days: past.length,
  };
}

// ---------- reading ----------

export interface ReadingCell { title: string; round: number; done: boolean; now: boolean }
export interface ReadingTile { done: number; total: number; round: { n: number; of: number; finishBy: string | null; left: number } | null; cells: ReadingCell[]; endsOn: string | null }
/** The reading plan as one cell per book, round by round (done, in the current round, or later), and where it stands. */
export function readingTile(plan: ReadingPlan | null): ReadingTile | null {
  if (!plan?.rounds.length) return null;
  const cur = plan.current;
  return {
    done: plan.booksDone, total: plan.booksInPlan, endsOn: plan.endsOn,
    round: cur ? { n: cur.n, of: plan.total, finishBy: cur.finishBy, left: cur.books.filter((b) => !b.finished).length } : null,
    cells: plan.rounds.flatMap((r) => r.books.map((b) => ({ title: b.title, round: r.n, done: !!b.finished, now: r.state === "now" }))),
  };
}

// ---------- words ----------

export const hm = (min: number): string => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, "0")}m`;
/** A change with its sign spelled out (+0.4, −1.2, ±0.0). */
export const signed = (x: number, digits = 1): string => `${x > 0.05 ? "+" : x < -0.05 ? "−" : "±"}${Math.abs(x).toFixed(digits)}`;
