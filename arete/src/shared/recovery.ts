// Recovery steers the weekly progression: after a poor night a step up in weight waits, a short session after a poor
// night doesn't take your weight down, and a run of poor nights takes one step off until you've slept. Without
// nights from your watch nothing changes: the progression runs exactly as it does without Garmin.
// A night is judged the way the morning readiness judges it (sleep against your own usual, Garmin's HRV status),
// minus yesterday's training: a hard session is what progression is for, not a reason to hold it.
// The thresholds below are first guesses, kept in one place so they're easy to tune.
// Pure functions, so they can be tested.
import { addDays } from './logic.ts'
import { hm, hrvIsLow, sleepPoints, usualMinutes, type Night } from './readiness.ts'

/** A night this strained or worse is a poor night: under 5 h 30 (or 75% of your usual), or a bit short with HRV low. (Guess.) */
export const POOR_NIGHT_POINTS = 2
/** This many poor nights in a row, ending last night, lightens the next targets by one step. (Guess.) */
export const LIGHTEN_AFTER_NIGHTS = 3

export type RecoveryLevel = 'ok' | 'hold' | 'lighten'

export interface Recovery {
  /** The morning this is for (last night's date). */
  date: string
  /** ok: progress as usual. hold: no step up in weight. lighten: one step under what you last lifted. */
  level: RecoveryLevel
  /** Poor nights in a row, ending last night (0 when last night was fine). */
  poorRun: number
  /** The first night of that run, or null. */
  since: string | null
  /** Last night in a few words, e.g. "5 h 10 m of sleep, HRV low". Shown in the app only; never logged. */
  lastNight: string
}

/** Why a night counts as poor, in a few words, or null if it doesn't (or there's no sleep for it). */
export function poorNight(nights: Night[], date: string): string | null {
  const n = nights.find((x) => x.date === date && x.minutes != null)
  if (!n) return null
  const points = sleepPoints(n.minutes!, usualMinutes(nights, date)) + (hrvIsLow(n.hrvStatus) ? 1 : 0)
  return points >= POOR_NIGHT_POINTS ? describeNight(n) : null
}

function describeNight(n: Night): string {
  return `${hm(n.minutes!)} of sleep${hrvIsLow(n.hrvStatus) ? `, HRV ${n.hrvStatus!.toLowerCase()}` : ''}`
}

/** Recovery this morning from your nights, or null when last night's sleep isn't in (then nothing is held or lightened). */
export function recovery(nights: Night[], today: string): Recovery | null {
  const last = nights.find((n) => n.date === today && n.minutes != null)
  if (!last) return null
  let poorRun = 0
  while (poorRun < LIGHTEN_AFTER_NIGHTS && poorNight(nights, addDays(today, -poorRun))) poorRun++
  return {
    date: today,
    level: poorRun >= LIGHTEN_AFTER_NIGHTS ? 'lighten' : poorRun > 0 ? 'hold' : 'ok',
    poorRun,
    since: poorRun ? addDays(today, -(poorRun - 1)) : null,
    lastNight: describeNight(last)
  }
}

/** What the progression needs: this morning's recovery and which nights were poor (to judge the session after one). */
export interface RecoveryCheck {
  today: Recovery | null
  /** Whether the night before a session (keyed by the session's date) was poor. */
  poorBefore: (sessionDate: string) => boolean
}

/** Null when there are no nights at all (no watch): the progression then runs exactly as before. */
export function recoveryCheck(nights: Night[], today: string): RecoveryCheck | null {
  if (!nights.some((n) => n.minutes != null)) return null
  return { today: recovery(nights, today), poorBefore: (d) => poorNight(nights, d) != null }
}
