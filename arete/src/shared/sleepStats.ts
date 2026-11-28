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

export interface SleepGoalProgress {
  /** Nights in the window with a time asleep / a fell-asleep time / a woke-up time. */
  nights: number
  atGoal: number
  bedNights: number
  /** Asleep no later than 30 minutes after the bedtime goal. */
  bedOnTime: number
  wakeNights: number
  /** Woke within 30 minutes either side of the wake-up goal. */
  wakeOnTime: number
  /** Nights in a row at your sleep goal, up to last night (a night with no data ends it). */
  streak: number
  /** Nights at goal in the 30 before this window, to compare. */
  previousAtGoal: number | null
  previousNights: number
}

const SLACK = 0.5 // half an hour

/** 0.22 How you're doing on your three sleep goals over the last `days` nights, for the Goals page. */
export function sleepGoalProgress(nights: Night[], goals: { minutes: number; bedtime: string; wake: string }, today: string, days = 30): SleepGoalProgress {
  const from = addDays(today, -(days - 1)), prevFrom = addDays(from, -days)
  const win = nights.filter((n) => n.date >= from && n.date <= today)
  const asleep = win.filter((n) => n.minutes != null)
  const bed = nightHours(goals.bedtime), wake = nightHours(goals.wake)
  const starts = win.filter((n) => n.start), ends = win.filter((n) => n.end)
  let streak = 0
  for (let d = today; d >= from; d = addDays(d, -1)) {
    const n = nights.find((x) => x.date === d)
    if (!n || n.minutes == null) {
      if (d === today) continue // last night's sleep may not be in yet
      break
    }
    if (n.minutes < goals.minutes) break
    streak++
  }
  const prev = nights.filter((n) => n.date >= prevFrom && n.date < from && n.minutes != null)
  return {
    nights: asleep.length,
    atGoal: asleep.filter((n) => n.minutes! >= goals.minutes).length,
    bedNights: starts.length,
    bedOnTime: starts.filter((n) => nightHours(n.start!) <= bed + SLACK).length,
    wakeNights: ends.length,
    wakeOnTime: ends.filter((n) => Math.abs(nightHours(n.end!) - wake) <= SLACK).length,
    streak,
    previousAtGoal: prev.length ? prev.filter((n) => n.minutes! >= goals.minutes).length : null,
    previousNights: prev.length
  }
}
