// Where you should be: a nightly sleep goal (a flat line) and a weight goal (a straight line from your trend weight on
// the day you set it to your target on its date). The charts draw both as dashed guide lines. Pure functions.
import { daysBetween } from './logic.ts'

/** Time asleep a night you're aiming for, in minutes. Adults are generally advised to get 7 hours or more. */
export const DEFAULT_SLEEP_GOAL = 450

/** Active minutes a week you're aiming for. The U.S. guideline is 150-300 of moderate activity; more helps with fat loss. */
export const DEFAULT_ACTIVE_GOAL = 300
export const validActiveGoal = (m: unknown): m is number => typeof m === 'number' && Number.isInteger(m) && m >= 30 && m <= 2000

/** When you aim to fall asleep and wake up, "HH:MM". */
export const DEFAULT_BEDTIME_GOAL = '22:30'
export const DEFAULT_WAKE_GOAL = '06:15'
export const validClock = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)

/** A clock time as hours after noon (9 pm = 9, half past midnight = 12.5, 6 am = 18), so a night reads as one stretch. */
export function nightHours(t: string): number {
  const [h = NaN, m = NaN] = t.split(':').map(Number)
  const x = h + m / 60
  return x < 12 ? x + 12 : x - 12
}
/** Back from hours after noon to "10:30 pm". */
export function clockText(hoursAfterNoon: number): string {
  const total = Math.round(((hoursAfterNoon + 12) % 24) * 60)
  const h = Math.floor(total / 60) % 24, m = total % 60
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`
}

export interface WeightGoal {
  targetKg: number
  /** YYYY-MM-DD the target is for. */
  by: string
  /** Where the line starts: the day you set the goal and your trend weight then. */
  startDate: string
  startKg: number
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export function validWeightGoal(g: unknown): g is WeightGoal {
  if (!g || typeof g !== 'object') return false
  const x = g as Record<string, unknown>
  const kg = (v: unknown) => typeof v === 'number' && isFinite(v) && v >= 20 && v <= 400
  return kg(x['targetKg']) && kg(x['startKg']) && typeof x['by'] === 'string' && DATE.test(x['by']) &&
    typeof x['startDate'] === 'string' && DATE.test(x['startDate']) && x['by'] > x['startDate']
}

export const validSleepGoal = (m: unknown): m is number => typeof m === 'number' && Number.isInteger(m) && m >= 300 && m <= 660

/** Where the goal line says you should be on a date (the target itself after its date), or null before it starts. */
export function goalPace(g: WeightGoal, date: string): number | null {
  if (date < g.startDate) return null
  if (date >= g.by) return g.targetKg
  const t = daysBetween(g.startDate, date) / daysBetween(g.startDate, g.by)
  return g.startKg + (g.targetKg - g.startKg) * t
}

/** The goal line clipped to a chart's dates: its ends, plus the bend where it reaches the target. */
export function goalLine(g: WeightGoal, from: string, to: string): { date: string; kg: number }[] {
  const start = from > g.startDate ? from : g.startDate
  if (start > to) return []
  const dates = [start, ...(g.by > start && g.by < to ? [g.by] : []), to]
  return [...new Set(dates)].map((date) => ({ date, kg: goalPace(g, date)! }))
}

/** "1.2 lb a week" style pace, in kg a week (negative: losing). */
export const weeklyPaceKg = (g: WeightGoal) => ((g.targetKg - g.startKg) / daysBetween(g.startDate, g.by)) * 7

