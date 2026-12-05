// 0.32: sick days. Take one in Arete or in Praxis and both apps follow: today's habits are set aside (no misses, no
// dip in strength) and Praxis clears the day. The two bridge files each carry the day's mark with when it last changed,
// and whichever changed last wins (`latestSick` in the contract), so taking it back in either app sticks too.
import { latestSick, type SickMark } from './bridgeContract.ts'
import { markSickDay, unmarkSickDay, type Habit } from './habits.ts'

/** The last sick-day change Arete knows of. */
export interface SickDay {
  /** YYYY-MM-DD. */
  date: string
  on: boolean
  /** ISO time of the change. */
  at: string
}

export const isSickDay = (sick: SickDay | null | undefined, date: string): boolean => !!sick && sick.on && sick.date === date

/** Today's mark for the bridge file, or undefined when nothing was said about today. */
export function sickMark(sick: SickDay | null | undefined, today: string): SickMark | undefined {
  return sick && sick.date === today ? { on: sick.on, at: sick.at } : undefined
}

/**
 * Takes a sick day (on) or takes it back (off) for `date`: the habits with today's pauses added or removed, and the new
 * mark. Marking a day that is already marked changes no habit.
 */
export function setSickDay(habits: Habit[], prev: SickDay | null, date: string, on: boolean, at: string): { habits: Habit[]; sick: SickDay } {
  const was = isSickDay(prev, date)
  const next = on === was ? habits : on ? markSickDay(habits, date) : unmarkSickDay(habits, date)
  return { habits: next, sick: { date, on, at } }
}

/**
 * Praxis's mark for today, when it is newer than Arete's and says something different: the change Arete should make.
 * Null when there's nothing to do.
 */
export function sickFromPraxis(mine: SickDay | null, theirs: SickMark | null | undefined, today: string): { on: boolean; at: string } | null {
  if (!theirs) return null
  const own = sickMark(mine, today)
  const latest = latestSick(own, theirs)
  if (latest !== theirs || (own && own.on === theirs.on)) return null
  if (!own && !theirs.on) return null
  return { on: theirs.on, at: theirs.at }
}

/** Reads a stored sick day back (settings file), or null when it isn't one. */
export function validSickDay(x: unknown): x is SickDay {
  if (!x || typeof x !== 'object') return false
  const s = x as Record<string, unknown>
  return typeof s['date'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s['date']) && typeof s['on'] === 'boolean' && typeof s['at'] === 'string' && s['at'].length <= 40
}
