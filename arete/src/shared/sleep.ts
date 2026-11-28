// Weekly sleep from your Garmin nights: average time asleep, Sleep Score and overnight HRV per week (Monday to Sunday),
// for the Progress page. Pure functions, so they can be tested.
import { addDays, weekStartOf } from './logic.ts'
import type { Night } from './readiness.ts'

export interface SleepWeek {
  weekStart: string
  /** Nights with sleep recorded. */
  nights: number
  /** Average, shortest and longest time asleep, minutes. */
  avgMinutes: number | null
  minMinutes: number | null
  maxMinutes: number | null
  avgScore: number | null
  /** Average overnight HRV, ms. */
  avgHrv: number | null
  /** Nights Garmin called HRV low or poor. */
  lowHrvNights: number
  /** The week isn't over yet. */
  partial: boolean
}

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null)

export function weeklySleep(nights: Night[], weeks: number, today: string): SleepWeek[] {
  const thisWeek = weekStartOf(today)
  const out: SleepWeek[] = []
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(thisWeek, -7 * i)
    const end = addDays(start, 6)
    const mine = nights.filter((n) => n.date >= start && n.date <= end && n.date <= today)
    const mins = mine.map((n) => n.minutes).filter((m): m is number => m != null)
    out.push({
      weekStart: start,
      nights: mins.length,
      avgMinutes: avg(mins),
      minMinutes: mins.length ? Math.min(...mins) : null,
      maxMinutes: mins.length ? Math.max(...mins) : null,
      avgScore: avg(mine.map((n) => n.score).filter((s): s is number => s != null)),
      avgHrv: avg(mine.map((n) => n.hrvAvg).filter((h): h is number => h != null)),
      lowHrvNights: mine.filter((n) => n.hrvStatus === 'LOW' || n.hrvStatus === 'POOR').length,
      partial: start === thisWeek
    })
  }
  return out
}

/** The last four full weeks together, for the card's headline. */
export function recentSleep(nights: Night[], today: string): { nights: number; avgMinutes: number | null; avgScore: number | null; avgHrv: number | null } {
  const from = addDays(weekStartOf(today), -28), to = addDays(weekStartOf(today), -1)
  const mine = nights.filter((n) => n.date >= from && n.date <= to)
  const mins = mine.map((n) => n.minutes).filter((m): m is number => m != null)
  return {
    nights: mins.length,
    avgMinutes: avg(mins),
    avgScore: avg(mine.map((n) => n.score).filter((s): s is number => s != null)),
    avgHrv: avg(mine.map((n) => n.hrvAvg).filter((h): h is number => h != null))
  }
}

/**
 * A 7-night average of time asleep, for each night that has one: the nights in the 7 days ending that morning, once
 * there are at least 3 of them. Like the weight trend, it shows the direction without one bad night shaking it.
 */
export function sleepTrend(nights: Night[], days = 7, min = 3): { date: string; minutes: number }[] {
  const asleep = nights.filter((n) => n.minutes != null).sort((a, b) => a.date.localeCompare(b.date))
  const out: { date: string; minutes: number }[] = []
  for (const n of asleep) {
    const from = addDays(n.date, -(days - 1))
    const window = asleep.filter((x) => x.date >= from && x.date <= n.date)
    if (window.length >= min) out.push({ date: n.date, minutes: Math.round(window.reduce((s, x) => s + x.minutes!, 0) / window.length) })
  }
  return out
}
