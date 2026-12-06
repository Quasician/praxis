// Time away (Praxis 6.4). A date range you're away, set in Praxis: the habits you chose rest for those days. Each gets
// one pause over the range, so the days aren't scheduled: no misses, no dip in strength, and the miss streak and "don't
// miss twice" carry on as if the days weren't there (as a sick day does for one day). Praxis owns the range and tells
// the engine; changing it takes the old pauses away and adds the new ones (keeping the days already away).
import { addDays } from './logic.ts'
import type { Habit } from './habits.ts'

export interface Away {
  /** First day away, YYYY-MM-DD. */
  from: string
  /** Last day away, YYYY-MM-DD (included). */
  to: string
  /** The habits that rest while you're away, by id. */
  habits: string[]
}

const YMD = /^\d{4}-\d{2}-\d{2}$/

/** Whether `date` is a day away. */
export const awayOn = (away: Away | null | undefined, date: string): boolean => !!away && date >= away.from && date <= away.to

/** Whether this habit rests on `date`. */
export const restsOn = (away: Away | null | undefined, habitId: string, date: string): boolean =>
  awayOn(away, date) && !!away?.habits.includes(habitId)

/** The pause a stay away gives each of its habits: [from, the day after to). */
const pauseOf = (away: Away) => ({ from: away.from, to: addDays(away.to, 1) })

/** The habits with the stay's pause added to each chosen one that is running (not paused for good, not still queued). */
export function markAway(habits: Habit[], away: Away): Habit[] {
  const p = pauseOf(away)
  return habits.map((h) =>
    !away.habits.includes(h.id) || !h.active || h.queued || (h.pauses ?? []).some((x) => x.from === p.from && x.to === p.to)
      ? h
      : { ...h, pauses: [...(h.pauses ?? []), p] }
  )
}

/** The habits with the stay's pause taken away again, and nothing else. */
export function unmarkAway(habits: Habit[], away: Away): Habit[] {
  const p = pauseOf(away)
  return habits.map((h) =>
    (h.pauses ?? []).some((x) => x.from === p.from && x.to === p.to)
      ? { ...h, pauses: (h.pauses ?? []).filter((x) => !(x.from === p.from && x.to === p.to)) }
      : h
  )
}

/** Same range, same habits. */
export const sameAway = (a: Away | null | undefined, b: Away | null | undefined): boolean =>
  (!a && !b) || (!!a && !!b && a.from === b.from && a.to === b.to && [...a.habits].sort().join() === [...b.habits].sort().join())

/**
 * Changes the stay (null: no time away): the old one's pauses go, the new one's come. The days of the old stay before
 * `today` stay rested (back early, or a new stay set after a trip), so they never turn into misses. Saying the same
 * again changes nothing.
 */
export function setAway(habits: Habit[], prev: Away | null, next: Away | null, today: string): { habits: Habit[]; away: Away | null } {
  if (sameAway(prev, next)) return { habits, away: prev }
  let out = prev ? unmarkAway(habits, prev) : habits
  if (prev && prev.from < today) {
    const yesterday = addDays(today, -1)
    out = markAway(out, { ...prev, to: prev.to < yesterday ? prev.to : yesterday })
  }
  return { habits: next ? markAway(out, next) : out, away: next }
}

/** Reads a stored or sent stay back, or false when it isn't one. At most a year long. */
export function validAway(x: unknown): x is Away {
  if (!x || typeof x !== 'object') return false
  const a = x as Record<string, unknown>
  const { from, to, habits } = a
  return (
    typeof from === 'string' && YMD.test(from) && typeof to === 'string' && YMD.test(to) && from <= to && to <= addDays(from, 366) &&
    Array.isArray(habits) && habits.length <= 100 && habits.every((h) => typeof h === 'string' && h.length > 0 && h.length <= 100)
  )
}
