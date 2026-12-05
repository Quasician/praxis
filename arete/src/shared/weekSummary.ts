// 0.28 The week in one look, for the places you review it away from Arete: Praxis's weekly review (through the bridge
// file) and the Sunday recap on your phone (a comment Arete posts on your weekly review task in Todoist). Habits that
// need keeping first, then the body: active minutes, workouts, sleep, weight trend and food. Pure functions.
import { addDays, buildWeek, morningTrend, weekStartOf, KG_PER_LB } from './logic.ts'
import { weeklyMinutes } from './progress.ts'
import { doneLevel, habitStatus, isScheduled, keeping, type Habit } from './habits.ts'
import type { Night } from './readiness.ts'
import type { Activity, Meal, TrainingProgram, TypicalMinutes, Units, WeeklyPlan, WeightEntry } from './types.ts'

const toUnits = (kg: number, units: Units) => (units === 'lb' ? kg / KG_PER_LB : kg)

/** A habit that needs keeping first: slipping (two planned days missed in a row) or lapsed (nothing for a week). */
export interface KeepingLine {
  name: string
  state: 'slipping' | 'lapsed'
  quietDays: number
}

export interface BodyWeek {
  weekStart: string
  /** The week isn't over (it's Sunday's look at the week so far). */
  partial: boolean
  activeMinutes: number
  activeGoal: number
  /** Planned workouts done / planned, from the weekly plan. */
  workoutsDone: number
  workoutsPlanned: number
  /** Nights with sleep from Garmin this week, their average, and how many reached your goal. Null without Garmin. */
  sleep: { nights: number; avgMinutes: number; atGoal: number; goal: number } | null
  /** The morning weight trend now and its change over the week, in your units. Null without weigh-ins. */
  weight: { trend: number; change: number | null; units: Units } | null
  /** Days with meals logged, and their average calories and protein. Null when nothing was logged. */
  food: { days: number; kcal: number | null; proteinG: number | null } | null
}

/** Which week a review looks at: on Sunday the week so far (the review happens that day), else the last full week. */
export function reviewWeekStart(today: string): { start: string; end: string; partial: boolean } {
  const thisWeek = weekStartOf(today)
  const sunday = addDays(thisWeek, 6) === today
  const start = sunday ? thisWeek : addDays(thisWeek, -7)
  return { start, end: sunday ? today : addDays(start, 6), partial: sunday }
}

/** Habits to keep first, as of today. */
export function keepingLines(habits: Habit[], activities: Activity[], today: string): KeepingLine[] {
  const statuses = habits.filter((h) => h.active && !h.queued).map((h) => habitStatus(h, activities, today))
  return keeping(statuses, today).map((k) => ({ name: k.status.habit.name, state: k.state, quietDays: k.quietDays }))
}

export function bodyWeek(input: {
  today: string
  /** Which week (default: reviewWeekStart). The Todoist summary uses this week so far. */
  range?: { start: string; end: string; partial: boolean }
  activities: Activity[]
  typical: TypicalMinutes
  activeGoal: number
  plan: WeeklyPlan
  program: TrainingProgram | null
  nights: Night[] | null
  sleepGoal: number
  weights: WeightEntry[]
  meals: Meal[]
  units: Units
}): BodyWeek {
  const { start, end, partial } = input.range ?? reviewWeekStart(input.today)
  const inWeek = <T extends { date: string }>(xs: T[]) => xs.filter((x) => x.date >= start && x.date <= end)
  const minutes = weeklyMinutes(input.activities, input.typical, 2, input.today).find((w) => w.weekStart === start)
  const week = buildWeek(start, input.plan, inWeek(input.activities), input.program)
  // On Sunday's look, only the days so far count as planned.
  const planned = week.days.filter((d) => d.date <= end).reduce((s, d) => s + d.planned.length, 0)
  const done = week.days.filter((d) => d.date <= end).reduce((s, d) => s + d.plannedDone.length, 0)
  const asleep = input.nights ? inWeek(input.nights).filter((n) => n.minutes != null) : []
  const trend = morningTrend(input.weights, 7).trend
  const last = trend.filter((p) => p.date <= end).at(-1)
  const before = trend.filter((p) => p.date < start).at(-1)
  const meals = inWeek(input.meals)
  const days = new Set(meals.map((m) => m.date))
  const sumOf = (pick: (m: Meal) => number | null) => {
    const known = meals.filter((m) => pick(m) != null)
    return known.length ? known.reduce((s, m) => s + pick(m)!, 0) : null
  }
  const kcal = sumOf((m) => m.kcal), protein = sumOf((m) => m.proteinG)
  return {
    weekStart: start,
    partial,
    activeMinutes: minutes ? Math.round(minutes.measured + minutes.estimated) : 0,
    activeGoal: input.activeGoal,
    workoutsDone: done,
    workoutsPlanned: planned,
    sleep: input.nights && asleep.length
      ? { nights: asleep.length, avgMinutes: Math.round(asleep.reduce((s, n) => s + n.minutes!, 0) / asleep.length), atGoal: asleep.filter((n) => n.minutes! >= input.sleepGoal).length, goal: input.sleepGoal }
      : null,
    weight: last ? { trend: Math.round(toUnits(last.value, input.units) * 10) / 10, change: before ? Math.round(toUnits(last.value - before.value, input.units) * 10) / 10 : null, units: input.units } : null,
    food: days.size ? { days: days.size, kcal: kcal == null ? null : Math.round(kcal / days.size), proteinG: protein == null ? null : Math.round(protein / days.size) } : null
  }
}

const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(1)}`
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const short = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`

/** The body in short phrases ("162 of 150 active min", "workouts 5 of 6"…), each one present only when there's data. */
export function bodyPhrases(b: BodyWeek): { active: string; workouts: string | null; sleep: string | null; weight: string | null; food: string | null } {
  return {
    active: `${b.activeMinutes} of ${b.activeGoal} active min`,
    workouts: b.workoutsPlanned ? `workouts ${b.workoutsDone} of ${b.workoutsPlanned} planned` : null,
    sleep: b.sleep ? `sleep ${hm(b.sleep.avgMinutes)} a night (goal ${hm(b.sleep.goal)}), ${b.sleep.atGoal} of ${b.sleep.nights} nights at goal` : null,
    weight: b.weight ? `weight trend ${b.weight.trend.toFixed(1)} ${b.weight.units}${b.weight.change != null ? ` (${signed(b.weight.change)} this week)` : ''}` : null,
    food: b.food ? `food logged ${b.food.days} day${b.food.days === 1 ? '' : 's'}${b.food.kcal != null ? `, ~${b.food.kcal.toLocaleString('en-US')} kcal` : ''}${b.food.proteinG != null ? `, ${b.food.proteinG} g protein a day` : ''}` : null
  }
}

/** The comment for the weekly review task in Todoist, which the Sunday recap reads. Starts with a fixed first line. */
export const SUMMARY_HEAD = 'Arete weekly summary'
export function summaryComment(b: BodyWeek, keepingList: KeepingLine[], habits: { name: string; scheduled: number; kept: number }[]): string {
  const p = bodyPhrases(b)
  const held = habits.filter((h) => h.scheduled > 0)
  const lines = [
    `${SUMMARY_HEAD} · ${short(b.weekStart)}–${short(addDays(b.weekStart, 6))}${b.partial ? ' (so far)' : ''}`,
    `- Habits: ${held.length ? held.map((h) => `${h.name} ${h.kept}/${h.scheduled}`).join(', ') : 'none planned'}`,
    `- Keep these first: ${keepingList.length ? keepingList.map((k) => (k.state === 'lapsed' ? `${k.name} (lapsed, nothing for ${k.quietDays} days)` : `${k.name} (slipping)`)).join(', ') : 'none, all holding'}`,
    `- Active: ${p.active}${p.workouts ? ` · ${p.workouts}` : ''}`,
    `- Sleep: ${p.sleep ? p.sleep.replace(/^sleep /, '') : 'no nights from Garmin'}`,
    `- Weight: ${p.weight ? p.weight.replace(/^weight trend /, 'trend ') : 'no weigh-ins'}`,
    `- Food: ${p.food ? p.food.replace(/^food /, '') : 'nothing logged'}`
  ]
  return lines.join('\n')
}

/** The weekly review task to put the summary on: a repeating task named "… weekly review …". */
export function reviewTaskOf<T extends { id: string; content: string; due?: { date: string; is_recurring?: boolean } | null }>(tasks: T[]): T | null {
  return tasks.find((t) => !!t.due?.is_recurring && /\bweekly review\b/i.test(t.content)) ?? null
}

/** The habits' kept counts for a week (minimums count), for the summary. */
export function habitWeekCounts(habits: Habit[], activities: Activity[], start: string, end: string): { name: string; scheduled: number; kept: number }[] {
  return habits
    .filter((h) => h.active && !h.queued)
    .map((h) => {
      const mine = activities.filter((a) => a.kind === h.kind && a.date >= start && a.date <= end)
      let scheduled = 0, kept = 0
      for (let d = start; d <= end; d = addDays(d, 1)) {
        if (!isScheduled(h, d)) continue
        scheduled++
        if (doneLevel(h, d, mine) !== 'none') kept++
      }
      return { name: h.name, scheduled, kept }
    })
}
