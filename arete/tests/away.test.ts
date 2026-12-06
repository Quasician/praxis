import { test } from 'node:test'
import assert from 'node:assert/strict'
import { habitStatus, type Habit } from '../src/shared/habits.ts'
import { awayOn, markAway, restsOn, sameAway, setAway, unmarkAway, validAway, type Away } from '../src/shared/away.ts'
import { addDays } from '../src/shared/logic.ts'
import type { Activity } from '../src/shared/types.ts'

const TODAY = '2026-12-28'
const base: Omit<Habit, 'id' | 'name' | 'todoistTaskIds'> = {
  kind: 'row', days: [0, 1, 2, 3, 4, 5, 6], cue: 'After my alarm', time: '06:30', fullMinutes: 25, minimumMinutes: 5, startDate: '2026-10-01', active: true
}
const row: Habit = { ...base, id: 'h1', name: 'Morning row', todoistTaskIds: ['t-row'] }
const read: Habit = { ...base, id: 'h2', name: 'Read', kind: 'read', todoistTaskIds: ['t-read'] }
let id = 1
const did = (date: string): Activity => ({
  id: id++, kind: 'row', source: 'manual', externalId: null, date, startedAt: null, title: null, durationSec: 25 * 60, distanceM: null, detail: {}
})
// Rowed every day for a month, then away for the last 10 days (nothing done), back today.
const trip: Away = { from: addDays(TODAY, -10), to: addDays(TODAY, -1), habits: ['h1'] }
const acts = Array.from({ length: 40 }, (_, i) => addDays(TODAY, -50 + i)).filter((d) => d < trip.from).map(did)

test('days away are not misses: strength and the miss streak are as if the days were not there', () => {
  const missed = habitStatus(row, acts, TODAY)
  const [resting] = markAway([row], trip)
  assert.ok(resting)
  const away = habitStatus(resting, acts, TODAY)
  assert.ok(missed.missStreak >= 10)
  assert.equal(away.missStreak, 0)
  assert.ok(away.strength > missed.strength)
  assert.ok(away.days.filter((d) => d.date >= trip.from && d.date <= trip.to).every((d) => !d.scheduled))
})

test('only the chosen habits rest; paused or queued ones are left alone', () => {
  const paused: Habit = { ...row, id: 'h3', active: false }
  const queued: Habit = { ...row, id: 'h4', queued: true }
  const [a, b, c, d] = markAway([row, read, paused, queued], { ...trip, habits: ['h1', 'h3', 'h4'] })
  assert.deepEqual(a?.pauses, [{ from: trip.from, to: TODAY }])
  assert.equal(b, read)
  assert.equal(c, paused)
  assert.equal(d, queued)
})

test('setAway: the same again changes nothing; a new range takes the old rest away; none takes it all back', () => {
  const a = setAway([row, read], null, trip, trip.from)
  const again = setAway(a.habits, a.away, { ...trip, habits: [...trip.habits] }, trip.from)
  assert.equal(again.habits, a.habits)
  const longer: Away = { ...trip, to: addDays(TODAY, 3), habits: ['h1', 'h2'] }
  const b = setAway(a.habits, a.away, longer, trip.from)
  assert.deepEqual(b.habits[0]?.pauses, [{ from: trip.from, to: addDays(TODAY, 4) }])
  assert.deepEqual(b.habits[1]?.pauses, [{ from: trip.from, to: addDays(TODAY, 4) }])
  const c = setAway(b.habits, b.away, null, trip.from)
  assert.equal(c.away, null)
  assert.deepEqual(c.habits.map((h) => h.pauses ?? []), [[], []])
})

test('setAway keeps the days already away when the stay ends early or a new one replaces it', () => {
  const a = setAway([row], null, trip, trip.from)
  const mid = addDays(trip.from, 4)
  const back = setAway(a.habits, a.away, null, mid)
  assert.deepEqual(back.habits[0]?.pauses, [{ from: trip.from, to: mid }])
  const next: Away = { from: addDays(TODAY, 20), to: addDays(TODAY, 25), habits: ['h1'] }
  const after = setAway(a.habits, a.away, next, TODAY)
  assert.deepEqual(after.habits[0]?.pauses, [{ from: trip.from, to: TODAY }, { from: next.from, to: addDays(next.to, 1) }])
  assert.equal(habitStatus(after.habits[0]!, acts, TODAY).missStreak, 0)
})

test('unmarkAway leaves other pauses (a sick day, a real pause) in place', () => {
  const sick = { from: '2026-11-02', to: '2026-11-03' }
  const [h] = unmarkAway(markAway([{ ...row, pauses: [sick] }], trip), trip)
  assert.deepEqual(h?.pauses, [sick])
})

test('awayOn and restsOn include both ends of the range', () => {
  assert.equal(awayOn(trip, trip.from), true)
  assert.equal(awayOn(trip, trip.to), true)
  assert.equal(awayOn(trip, TODAY), false)
  assert.equal(awayOn(null, TODAY), false)
  assert.equal(restsOn(trip, 'h1', trip.to), true)
  assert.equal(restsOn(trip, 'h2', trip.to), false)
})

test('sameAway ignores the order of habits', () => {
  assert.equal(sameAway({ ...trip, habits: ['a', 'b'] }, { ...trip, habits: ['b', 'a'] }), true)
  assert.equal(sameAway(trip, null), false)
  assert.equal(sameAway(null, undefined), true)
})

test('validAway: a real range of at most a year, with habit ids', () => {
  assert.equal(validAway(trip), true)
  assert.equal(validAway({ ...trip, to: addDays(trip.from, -1) }), false)
  assert.equal(validAway({ ...trip, to: addDays(trip.from, 400) }), false)
  assert.equal(validAway({ ...trip, from: '12/1/2026' }), false)
  assert.equal(validAway({ ...trip, habits: [''] }), false)
  assert.equal(validAway({ ...trip, habits: 'h1' }), false)
  assert.equal(validAway(null), false)
})
