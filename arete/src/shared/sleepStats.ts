// 0.21 The Sleep page's numbers, from your Garmin nights. Each night is labelled by the morning it ends (as everywhere
// in Arete), so "Sunday night" is the night dated Monday. Pure functions, so they can be tested.
import { addDays } from './logic.ts'
import { hardDay, type Night } from './readiness.ts'
import { nightHours } from './targets.ts'
import type { Activity } from './types.ts'

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)
const round = (x: number | null) => (x == null ? null : Math.round(x))

export interface SleepSummary {
  /** Nights with time asleep recorded. */
  nights: number
  avgMinutes: number | null
  /** Nights at or over your goal. */
  atGoal: number
  avgScore: number | null
  avgHrv: number | null
  lowHrv: number
  /** Average fell-asleep and woke-up times, as hours after noon (see nightHours). */
  avgStart: number | null
  avgEnd: number | null
  /** How much your bedtime moves: the typical distance from your average, in minutes. */
  bedtimeSpread: number | null
  /** The last 7 nights' shortfall against your goal, in minutes (nights over the goal don't pay it back). */
  debt7: number | null
}

export function sleepSummary(nights: Night[], goalMinutes: number, today: string): SleepSummary {
  const asleep = nights.filter((n) => n.minutes != null)
  const starts = nights.filter((n) => n.start).map((n) => nightHours(n.start!))
  const meanStart = avg(starts)
  const spread = meanStart == null || starts.length < 3 ? null : Math.sqrt(avg(starts.map((s) => (s - meanStart) ** 2))!) * 60
  const week = asleep.filter((n) => n.date > addDays(today, -7) && n.date <= today)
  return {
    nights: asleep.length,
    avgMinutes: round(avg(asleep.map((n) => n.minutes!))),
    atGoal: asleep.filter((n) => n.minutes! >= goalMinutes).length,
    avgScore: round(avg(nights.map((n) => n.score).filter((x): x is number => x != null))),
    avgHrv: round(avg(nights.map((n) => n.hrvAvg).filter((x): x is number => x != null))),
    lowHrv: nights.filter((n) => n.hrvStatus === 'LOW' || n.hrvStatus === 'POOR').length,
    avgStart: meanStart,
    avgEnd: avg(nights.filter((n) => n.end).map((n) => nightHours(n.end!))),
    bedtimeSpread: round(spread),
    debt7: week.length ? week.reduce((s, n) => s + Math.max(0, goalMinutes - n.minutes!), 0) : null
  }
}

export const NIGHT_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Average time asleep by the evening you went to bed: Sunday night through Saturday night. */
export function byBedtimeDay(nights: Night[]): { day: string; nights: number; avgMinutes: number | null }[] {
  return NIGHT_NAMES.map((day, i) => {
    // The evening before the morning a night is dated.
    const mine = nights.filter((n) => n.minutes != null && new Date(`${addDays(n.date, -1)}T12:00:00Z`).getUTCDay() === i)
    return { day, nights: mine.length, avgMinutes: round(avg(mine.map((n) => n.minutes!))) }
  })
}

/** Nights after a hard training day against the rest: time asleep and HRV. */
export function afterTraining(nights: Night[], activities: Activity[]): { hard: { nights: number; avgMinutes: number | null; avgHrv: number | null }; other: { nights: number; avgMinutes: number | null; avgHrv: number | null } } {
  const asleep = nights.filter((n) => n.minutes != null)
  const isHard = (n: Night) => hardDay(activities, addDays(n.date, -1)) != null
  const part = (xs: Night[]) => ({
    nights: xs.length,
    avgMinutes: round(avg(xs.map((n) => n.minutes!))),
    avgHrv: round(avg(xs.map((n) => n.hrvAvg).filter((x): x is number => x != null)))
  })
  return { hard: part(asleep.filter(isHard)), other: part(asleep.filter((n) => !isHard(n))) }
}
