// Your goals for the body (and the books) as constellations in Praxis's Sky: strength goals, the weight goal, the
// reading plan, habits still forming and sleep. Each goal becomes a short row of stars, lit as you get there, so they
// sit beside your projects. Pure: the engine's `skyGoals` operation (ops.ts) gathers the data and calls this.
import { addDays, daysBetween, KG_PER_LB } from './logic.ts'
import { STAGE_LABELS, type HabitStatus } from './habits.ts'
import type { GoalProgress, GoalMetric } from './goals.ts'
import type { ReadingPlan } from './reading.ts'
import type { WeightGoal } from './targets.ts'
import type { Units } from './types.ts'

export type SkyGoalKind = 'lift' | 'weight' | 'reading' | 'habit' | 'sleep'

/** One star: a step on the way. `on` is the day it was lit, when that is known. */
export interface SkyGoalStar {
  title: string
  lit: boolean
  on: string | null
}

export interface SkyGoal {
  /** Stable across days: `lift:<id>`, `weight`, `reading`, `habit:<id>`, `sleep`. */
  id: string
  kind: SkyGoalKind
  name: string
  /** One short line on where you are, e.g. "142 of 155 lb · on pace". */
  line: string
  stars: SkyGoalStar[]
  /** Its deadline (YYYY-MM-DD), or null for one with no date. */
  target: string | null
  /** Off the pace it set itself (a lift or the weight behind its line, a book late, a habit missed twice, short nights). */
  behind: boolean
  /** The day it was reached, or null while still on the way. */
  reached: string | null
}

export interface SkyGoalsInput {
  today: string
  units: Units
  lifts: GoalProgress[]
  weightGoal: WeightGoal | null
  /** The morning weight trend in kg, oldest first. */
  weightTrend: { date: string; value: number }[]
  reading: ReadingPlan | null
  habits: HabitStatus[]
  /** Nights from Garmin (time asleep in minutes), or null without it. */
  nights: { date: string; minutes: number | null }[] | null
  sleepGoalMinutes: number
}

/** Steps between the start and the target of a goal that moves by numbers (a lift, the weight). */
export const NUMBER_STEPS = 6
/** Nights the sleep constellation shows. */
export const SLEEP_NIGHTS = 14
/** Most books the reading plan shows (the ones nearest now). */
export const MAX_BOOKS = 16

const shortDate = (d: string): string => {
  const [y = 2000, m = 1, day = 1] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
const hours = (min: number): string => `${Math.floor(min / 60)}h${min % 60 ? ` ${String(Math.round(min % 60)).padStart(2, '0')}m` : ''}`
const weightText = (kg: number, units: Units): string => (units === 'lb' ? `${Math.round(kg / KG_PER_LB)}` : `${Math.round(kg * 10) / 10}`)
function metricText(v: number, metric: GoalMetric, units: Units): string {
  if (metric === 'reps') return `${Math.round(v)} reps`
  if (metric === 'seconds') return `${Math.round(v)} s`
  return `${weightText(v, units)} ${units}`
}
const PACE: Partial<Record<GoalProgress['status'], string>> = { ahead: 'ahead', 'on-pace': 'on pace', behind: 'behind', 'no-data': 'no sessions yet', 'not-started': `starts later` }

/** The stars between a start and a target: the start itself (lit), then even steps, each lit once `crossed` says so. */
function numberStars(start: number, target: number, startDate: string, label: (v: number) => string,
  crossedOn: (v: number) => string | null): SkyGoalStar[] {
  const stars: SkyGoalStar[] = [{ title: `Start: ${label(start)}`, lit: true, on: startDate }]
  for (let j = 1; j <= NUMBER_STEPS; j++) {
    const v = start + ((target - start) * j) / NUMBER_STEPS
    const on = crossedOn(v)
    stars.push({ title: j === NUMBER_STEPS ? `Goal: ${label(v)}` : label(v), lit: on !== null, on })
  }
  return stars
}

function liftGoal(p: GoalProgress, units: Units): SkyGoal | null {
  const { goal, baseline, target } = p
  if (baseline == null || target == null || !goal.exercise) return null
  const since = p.series.filter((s) => s.date >= goal.startDate)
  const up = target >= baseline
  const stars = numberStars(baseline, target, goal.startDate, (v) => metricText(v, goal.metric, units),
    (v) => since.find((s) => (up ? s.value >= v - 1e-9 : s.value <= v + 1e-9))?.date ?? null)
  const now = p.best ? metricText(p.best.value, goal.metric, units) : null
  const pace = p.status === 'reached' ? `reached ${p.reachedOn ? shortDate(p.reachedOn) : ''}`.trim() : PACE[p.status] ?? ''
  return {
    id: `lift:${goal.id}`,
    kind: 'lift',
    name: goal.label,
    line: [now ? `best ${now} of ${metricText(target, goal.metric, units)}` : `goal ${metricText(target, goal.metric, units)}`, pace].filter(Boolean).join(' · '),
    stars,
    target: goal.deadline,
    behind: p.status === 'behind',
    reached: p.reachedOn
  }
}

function weightGoal(g: WeightGoal, trend: SkyGoalsInput['weightTrend'], today: string, units: Units): SkyGoal {
  const down = g.targetKg < g.startKg
  const since = trend.filter((t) => t.date >= g.startDate && t.date <= today)
  const past = (value: number, v: number) => (down ? value <= v + 1e-9 : value >= v - 1e-9)
  const stars = numberStars(g.startKg, g.targetKg, g.startDate, (v) => `${weightText(v, units)} ${units}`,
    (v) => since.find((t) => past(t.value, v))?.date ?? null)
  // Where you are now: the latest trend, even from before the goal began (a goal set today has none since).
  const last = trend.filter((t) => t.date <= today).at(-1)
  const reached = since.find((t) => past(t.value, g.targetKg))?.date ?? null
  // Where the straight line from the start says you should be today; half a kilo of slack either way.
  const span = Math.max(1, daysBetween(g.startDate, g.by))
  const t = Math.min(1, Math.max(0, daysBetween(g.startDate, today) / span))
  const pace = g.startKg + (g.targetKg - g.startKg) * t
  const behind = !reached && !!last && (down ? last.value > pace + 0.5 : last.value < pace - 0.5)
  const goalText = `${weightText(g.targetKg, units)} ${units}`
  return {
    id: 'weight',
    kind: 'weight',
    name: 'Weight goal',
    line: [last ? `trend ${weightText(last.value, units)} of ${goalText}` : `goal ${goalText}`, reached ? 'reached' : last ? (behind ? 'behind' : 'on pace') : ''].filter(Boolean).join(' · '),
    stars,
    target: g.by,
    behind,
    reached
  }
}

function readingGoal(plan: ReadingPlan, today: string): SkyGoal | null {
  const books = plan.rounds.flatMap((r) => r.books)
  if (!books.length) return null
  // Keep the books nearest now: the finished ones just before the first open book, then what's ahead.
  const firstOpen = Math.max(0, books.findIndex((b) => !b.finished))
  const from = Math.max(0, Math.min(firstOpen - Math.floor(MAX_BOOKS / 3), books.length - MAX_BOOKS))
  const shown = books.slice(from, from + MAX_BOOKS)
  const late = books.some((b) => !b.finished && b.finishBy != null && b.finishBy < today)
  const lastDone = books.every((b) => b.finished) ? books.map((b) => b.finished ?? '').sort().at(-1) ?? null : null
  return {
    id: 'reading',
    kind: 'reading',
    name: 'Reading plan',
    line: `${plan.booksDone} of ${plan.booksInPlan} books${plan.current ? ` · round ${plan.current.n} of ${plan.total}` : ''}${late ? ' · a book is late' : ''}`,
    stars: shown.map((b) => ({ title: b.title, lit: !!b.finished, on: b.finished })),
    target: plan.endsOn,
    behind: late,
    reached: lastDone
  }
}

/** A habit still forming: a star for each tenth of the way to formed. */
function habitGoal(s: HabitStatus): SkyGoal | null {
  if (!s.habit.active || s.habit.queued || s.stage === 'formed' || s.stage === 'upcoming' || s.stage === 'queued') return null
  const tenths = Math.min(9, Math.floor(s.strength * 10 + 1e-9))
  const stars: SkyGoalStar[] = []
  for (let j = 1; j <= 9; j++) stars.push({ title: j === 9 ? 'Formed' : `${j * 10}% automatic`, lit: j <= tenths, on: null })
  return {
    id: `habit:${s.habit.id}`,
    kind: 'habit',
    name: s.habit.name,
    line: `${STAGE_LABELS[s.stage]} · ${s.toFormed === 1 ? '1 more day' : `${s.toFormed} more days`} in a row to formed`,
    stars,
    target: null,
    behind: s.missStreak >= 2,
    reached: null
  }
}

function sleepGoal(nights: NonNullable<SkyGoalsInput['nights']>, goal: number, today: string): SkyGoal | null {
  const stars: SkyGoalStar[] = []
  let known = 0, at = 0
  for (let i = SLEEP_NIGHTS - 1; i >= 0; i--) {
    const d = addDays(today, -i)
    const n = nights.find((x) => x.date === d)
    const min = n?.minutes ?? null
    if (min != null) known++
    const lit = min != null && min >= goal
    if (lit) at++
    stars.push({ title: `${shortDate(d)}: ${min != null ? hours(min) : 'no data'}`, lit, on: lit ? d : null })
  }
  if (!known) return null
  return {
    id: 'sleep',
    kind: 'sleep',
    name: 'Sleep',
    line: `${at} of the last ${known} nights at ${hours(goal)}`,
    stars,
    target: null,
    behind: at * 2 < known,
    reached: null
  }
}

/** Every goal that can be drawn: lifts, then the weight goal, reading, forming habits and sleep. */
export function skyGoals(i: SkyGoalsInput): SkyGoal[] {
  const out: SkyGoal[] = []
  for (const p of i.lifts) { const g = liftGoal(p, i.units); if (g) out.push(g) }
  if (i.weightGoal) out.push(weightGoal(i.weightGoal, i.weightTrend, i.today, i.units))
  if (i.reading) { const g = readingGoal(i.reading, i.today); if (g) out.push(g) }
  for (const s of i.habits) { const g = habitGoal(s); if (g) out.push(g) }
  if (i.nights) { const g = sleepGoal(i.nights, i.sleepGoalMinutes, i.today); if (g) out.push(g) }
  return out
}
