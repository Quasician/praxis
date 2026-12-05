// Readiness for the day, from your own nights and yesterday's training. It suggests how Praxis's morning commit should
// open (Full or Low); you still choose. Garmin's own Training Readiness isn't in its Personal API, so Arete works it out.
// Sleep is compared with your own recent nights, not a fixed number; HRV status is Garmin's, against your own baseline.
// Pure functions, so they can be tested.
import { addDays } from './logic.ts'
import type { Activity } from './types.ts'

/** One night from your watch, keyed by the morning it ended. */
export interface Night {
  date: string
  /** Time asleep. */
  minutes: number | null
  /** Garmin's Sleep Score, 0-100. */
  score: number | null
  /** Overnight HRV average (ms) and the 7-day average. */
  hrvAvg: number | null
  hrvWeekly: number | null
  /** Garmin's HRV status: BALANCED, UNBALANCED, LOW, POOR (or null before it has a baseline). */
  hrvStatus: string | null
  /** When your watch saw you fall asleep and wake up, local clock time "HH:MM" (not when you got into bed). */
  start?: string | null
  end?: string | null
}

export interface Readiness {
  date: string
  /** What the morning commit should open on. Never "slammed": that's about your calendar, not your body. */
  suggest: 'full' | 'low'
  /** One line on why, in plain words. */
  why: string
  sleepMinutes: number | null
  /** Your average over the nights before (up to 28), once there are at least 7. */
  usualMinutes: number | null
  hrvStatus: string | null
  hardYesterday: string | null
  /** Whether last night's sleep was in: without it the suggestion goes by training alone. */
  hasSleep: boolean
}

export const BASELINE_NIGHTS = 28
export const MIN_BASELINE = 7

const isLower = (a: Activity) => a.kind === 'lift' && /lower|leg/i.test(a.title ?? '')
const isIntervals = (a: Activity) => a.kind === 'row' && /hiit|interval|sprint/i.test(`${a.title ?? ''} ${a.detail.workoutType ?? ''}`)

/**
 * 0.30: one session that counts as hard on its own: a lower-body lift, rowing intervals, a hike, or two hours or more.
 * The same rules as `hardDay`, session by session, for the training history Praxis plans the week with.
 */
export function isHardSession(a: Activity): boolean {
  return isLower(a) || isIntervals(a) || a.kind === 'hike' || (a.durationSec ?? 0) >= 120 * 60
}

/** Yesterday's session that counts as hard, in a few words, or null. */
export function hardDay(activities: Activity[], day: string): string | null {
  const mine = activities.filter((a) => a.date === day)
  if (mine.some(isLower)) return 'a lower-body day yesterday'
  if (mine.some(isIntervals)) return 'intervals yesterday'
  if (mine.some((a) => a.kind === 'hike')) return 'a hike yesterday'
  const minutes = mine.reduce((s, a) => s + (a.durationSec ?? 0), 0) / 60
  if (minutes >= 120) return `${Math.round(minutes / 60 * 10) / 10} hours of training yesterday`
  return null
}

export const hm = (m: number) => `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} m`

/** Your average time asleep over the nights before `day` (up to 28), once there are at least 7; otherwise null. */
export function usualMinutes(nights: Night[], day: string): number | null {
  const before = nights
    .filter((n) => n.date < day && n.date >= addDays(day, -BASELINE_NIGHTS) && n.minutes != null)
    .map((n) => n.minutes!)
  return before.length >= MIN_BASELINE ? Math.round(before.reduce((s, m) => s + m, 0) / before.length) : null
}

/** How short a night was: 2 for well short (under 5 h 30 or under 75% of your usual), 1 for a bit short, else 0. */
export function sleepPoints(minutes: number, usual: number | null): number {
  const ratio = usual ? minutes / usual : null
  if (minutes < 330 || (ratio != null && ratio < 0.75)) return 2
  if (minutes < 375 || (ratio != null && ratio < 0.88)) return 1
  return 0
}

export const hrvIsLow = (status: string | null | undefined) => status === 'LOW' || status === 'POOR'

export function readiness(nights: Night[], activities: Activity[], today: string): Readiness {
  const last = nights.find((n) => n.date === today && n.minutes != null)
  const usual = usualMinutes(nights, today)
  const hard = hardDay(activities, addDays(today, -1))
  const hrv = last?.hrvStatus ?? nights.find((n) => n.date === today)?.hrvStatus ?? null
  const hrvLow = hrvIsLow(hrv)

  let points = 0
  const why: string[] = []
  if (last) {
    const m = last.minutes!
    points += sleepPoints(m, usual)
    why.push(`${hm(m)} of sleep${usual ? ` (you usually get ${hm(usual)})` : ''}`)
  } else {
    why.push('no sleep from your watch yet, so this goes by training alone')
  }
  if (hrvLow) {
    points += 1
    why.push(`HRV ${hrv!.toLowerCase()}`)
  } else if (hrv === 'BALANCED') why.push('HRV balanced')
  if (hard) {
    points += 1
    why.push(hard)
  }
  const suggest = points >= 2 ? 'low' : 'full'
  return {
    date: today,
    suggest,
    why: `${suggest === 'low' ? 'Low' : 'Full'}: ${why.join(' · ')}.`,
    sleepMinutes: last?.minutes ?? null,
    usualMinutes: usual,
    hrvStatus: hrv,
    hardYesterday: hard,
    hasSleep: !!last
  }
}
