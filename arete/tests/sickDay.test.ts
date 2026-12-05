import { test } from 'node:test'
import assert from 'node:assert/strict'
import { habitStatus, markSickDay, unmarkSickDay, type Habit } from '../src/shared/habits.ts'
import { isSickDay, setSickDay, sickFromPraxis, sickMark, validSickDay, type SickDay } from '../src/shared/sickDay.ts'
import { latestSick } from '../src/shared/bridgeContract.ts'
import { areteToday, parsePraxisToday } from '../src/shared/bridge.ts'
import { addDays } from '../src/shared/logic.ts'
import type { Activity } from '../src/shared/types.ts'

const TODAY = '2026-11-28'
const row: Habit = {
  id: 'h1', name: 'Morning row', kind: 'row', days: [0, 1, 2, 3, 4, 5, 6], cue: 'After my alarm',
  time: '06:30', fullMinutes: 25, minimumMinutes: 5, startDate: '2026-10-01', active: true, todoistTaskIds: ['t-row']
}
let id = 1
const did = (date: string): Activity => ({
  id: id++, kind: 'row', source: 'manual', externalId: null, date, startedAt: null, title: null, durationSec: 25 * 60, distanceM: null, detail: {}
})
// Rowed every day for three weeks, except the day before yesterday (a single miss).
const acts = Array.from({ length: 21 }, (_, i) => addDays(TODAY, -21 + i)).filter((d) => d !== addDays(TODAY, -2)).map(did)

test('a sick day is not a miss: yesterday sick keeps strength and the miss streak as if the day were not there', () => {
  const yesterday = addDays(TODAY, -1)
  const withoutYesterday = acts.filter((a) => a.date !== yesterday)
  const missed = habitStatus(row, withoutYesterday, TODAY)
  const [sickRow] = markSickDay([row], yesterday)
  assert.ok(sickRow)
  const sick = habitStatus(sickRow, withoutYesterday, TODAY)
  assert.equal(missed.missStreak, 2)
  assert.equal(sick.missStreak, 1, 'only the real miss before it counts')
  assert.ok(sick.strength > missed.strength)
  assert.equal(sick.days.find((d) => d.date === yesterday)?.scheduled, false)
})

test('today as a sick day: not scheduled, so no "don\'t miss twice" and nothing to do', () => {
  const [sickRow] = markSickDay([row], TODAY)
  assert.ok(sickRow)
  const s = habitStatus(sickRow, acts, TODAY)
  assert.equal(s.todayScheduled, false)
  assert.equal(s.dontMissTwice, false)
  // Tomorrow it's back.
  assert.equal(habitStatus(sickRow, acts, addDays(TODAY, 1)).todayScheduled, true)
})

test('marking skips queued, retired and already-paused habits; unmarking removes only the sick day', () => {
  const queued: Habit = { ...row, id: 'q', queued: true }
  const retired: Habit = { ...row, id: 'r', active: false, pauses: [{ from: '2026-11-01', to: null }] }
  const paused: Habit = { ...row, id: 'p', pauses: [{ from: '2026-11-20', to: '2026-12-01' }] }
  const own: Habit = { ...row, id: 'o', pauses: [{ from: '2026-11-02', to: '2026-11-05' }] }
  const marked = markSickDay([row, queued, retired, paused, own], TODAY)
  assert.deepEqual(marked[0]?.pauses, [{ from: TODAY, to: addDays(TODAY, 1) }])
  assert.equal(marked[1], queued)
  assert.equal(marked[2], retired)
  assert.equal(marked[3], paused)
  assert.deepEqual(marked[4]?.pauses, [{ from: '2026-11-02', to: '2026-11-05' }, { from: TODAY, to: addDays(TODAY, 1) }])
  const back = unmarkSickDay(marked, TODAY)
  assert.deepEqual(back[0]?.pauses, [])
  assert.deepEqual(back[4]?.pauses, own.pauses)
  assert.equal(back[3], paused)
})

test('setSickDay: taking it twice pauses once; taking it back undoes it', () => {
  const a = setSickDay([row], null, TODAY, true, `${TODAY}T08:00:00.000Z`)
  assert.ok(isSickDay(a.sick, TODAY))
  const b = setSickDay(a.habits, a.sick, TODAY, true, `${TODAY}T09:00:00.000Z`)
  assert.equal(b.habits, a.habits)
  const c = setSickDay(b.habits, b.sick, TODAY, false, `${TODAY}T10:00:00.000Z`)
  assert.ok(!isSickDay(c.sick, TODAY))
  assert.deepEqual(c.habits[0]?.pauses, [])
  // Yesterday's sick day isn't today's.
  assert.ok(!isSickDay(a.sick, addDays(TODAY, 1)))
  assert.equal(sickMark(a.sick, addDays(TODAY, 1)), undefined)
})

test('latestSick: whichever changed last, this side on a tie', () => {
  const early = { on: true, at: `${TODAY}T08:00:00.000Z` }
  const late = { on: false, at: `${TODAY}T09:00:00.000Z` }
  assert.equal(latestSick(early, late), late)
  assert.equal(latestSick(late, early), late)
  assert.equal(latestSick(early, { ...early, on: false }), early)
  assert.equal(latestSick(null, early), early)
  assert.equal(latestSick(early, undefined), early)
  assert.equal(latestSick(null, null), null)
})

test('sickFromPraxis: follows a newer different mark only', () => {
  const at = (h: number) => `${TODAY}T${String(h).padStart(2, '0')}:00:00.000Z`
  const mine: SickDay = { date: TODAY, on: true, at: at(8) }
  assert.deepEqual(sickFromPraxis(null, { on: true, at: at(9) }, TODAY), { on: true, at: at(9) })
  assert.equal(sickFromPraxis(null, { on: false, at: at(9) }, TODAY), null, 'nothing to take back')
  assert.equal(sickFromPraxis(mine, { on: true, at: at(9) }, TODAY), null, 'already sick')
  assert.equal(sickFromPraxis(mine, { on: false, at: at(7) }, TODAY), null, 'older than ours')
  assert.deepEqual(sickFromPraxis(mine, { on: false, at: at(9) }, TODAY), { on: false, at: at(9) })
  assert.equal(sickFromPraxis(mine, { on: false, at: at(8) }, TODAY), null, 'a tie keeps ours')
  // Yesterday's mark of ours says nothing about today.
  assert.deepEqual(sickFromPraxis({ ...mine, date: addDays(TODAY, -1) }, { on: true, at: at(1) }, TODAY), { on: true, at: at(1) })
  assert.equal(sickFromPraxis(mine, undefined, TODAY), null)
})

test("the bridge carries today's mark both ways, and reads bad marks as none", () => {
  const file = areteToday([row], acts, [], TODAY, '0.32.0', new Date(`${TODAY}T15:00:00Z`), { sick: { date: TODAY, on: true, at: `${TODAY}T08:00:00.000Z` } })
  assert.deepEqual(file.sick, { on: true, at: `${TODAY}T08:00:00.000Z` })
  const old = areteToday([row], acts, [], TODAY, '0.32.0', new Date(`${TODAY}T15:00:00Z`), { sick: { date: addDays(TODAY, -1), on: true, at: 'x' } })
  assert.equal('sick' in old, false)
  const base = { app: 'praxis', version: 1, date: TODAY }
  assert.deepEqual(parsePraxisToday(JSON.stringify({ ...base, sick: { on: true, at: `${TODAY}T08:00:00.000Z` } }), TODAY)?.sick, { on: true, at: `${TODAY}T08:00:00.000Z` })
  assert.equal(parsePraxisToday(JSON.stringify({ ...base, sick: { on: 'yes', at: `${TODAY}T08:00:00.000Z` } }), TODAY)?.sick, null)
  assert.equal(parsePraxisToday(JSON.stringify({ ...base, sick: { on: true, at: 'soon' } }), TODAY)?.sick, null)
  assert.equal(parsePraxisToday(JSON.stringify(base), TODAY)?.sick, null)
})

test('validSickDay reads stored marks', () => {
  assert.ok(validSickDay({ date: TODAY, on: false, at: `${TODAY}T08:00:00.000Z` }))
  assert.ok(!validSickDay({ date: 'today', on: true, at: '' }))
  assert.ok(!validSickDay(null))
  assert.ok(!validSickDay('2026-11-28'))
  const ok = { date: TODAY, on: true, at: `${TODAY}T08:00:00.000Z` }
  for (const bad of [{ ...ok, date: 20261128 }, { ...ok, date: `x${TODAY}` }, { ...ok, date: `${TODAY}x` }, { ...ok, on: 'yes' }, { ...ok, at: 5 }, { ...ok, at: 'x'.repeat(41) }])
    assert.ok(!validSickDay(bad), JSON.stringify(bad))
  assert.ok(validSickDay({ ...ok, at: 'x'.repeat(40) }))
  // No mark from Praxis even when ours is older or missing.
  assert.equal(sickFromPraxis({ date: TODAY, on: true, at: `${TODAY}T08:00:00.000Z` }, null, TODAY), null)
})
