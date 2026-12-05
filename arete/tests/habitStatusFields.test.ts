// What habitStatus reports around the proved core (strength, repetitions and the miss streak are modelled in Lean):
// the kept counts, the 28-day calendar, the next planned day, when a habit formed, whether it needs attention, its stage
// and its last done day. Mutation testing (docs/mutation-testing.md) found these unpinned.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays } from '../src/shared/logic.ts'
import { FORMED_STRENGTH, REPETITION_RATE, habitStatus, type Habit } from '../src/shared/habits.ts'
import type { Activity } from '../src/shared/types.ts'

let id = 1
const act = (date: string, kind: Activity['kind'] = 'row'): Activity =>
  ({ id: id++, kind, source: 'manual', externalId: null, date, startedAt: null, title: null, durationSec: 25 * 60, distanceM: null, detail: {} })
const habit = (extra: Partial<Habit> = {}): Habit => ({
  id: 'h', name: 'Row', kind: 'row', days: [0, 1, 2, 3, 4, 5, 6], cue: 'After coffee', time: null, fullMinutes: 25, minimumMinutes: 5,
  startDate: '2026-10-01', active: true, ...extra
})
/** One activity on every day from `from` through `to`, except the dates in `skip`. */
const daily = (from: string, to: string, skip: string[] = []): Activity[] => {
  const out: Activity[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (!skip.includes(d)) out.push(act(d))
  return out
}
// Monday 30 November 2026 (weekdays count from Monday = 0).
const MON = '2026-11-30', TUE = '2026-12-01', WED = '2026-12-02'

test('habitStatus: only activities of its kind, from its start, count; lastDone ignores later dates', () => {
  const h = habit({ startDate: '2026-11-25' })
  const acts = [act('2026-11-24'), act('2026-11-25'), act('2026-11-26', 'lift'), act('2026-11-27'), act('2026-12-05'), act('2026-11-29', 'lift')]
  const s = habitStatus(h, acts, '2026-11-29')
  assert.equal(s.repetitions, 2, 'the 25th and the 27th; the row before the start and the lifts do not count')
  assert.equal(s.lastDone, '2026-11-27', 'a dated-ahead row and a lift today are not your last row')
  assert.equal(habitStatus(h, [act('2026-11-26'), act('2026-11-25')], '2026-11-29').lastDone, '2026-11-26', 'the latest, whatever the order')
  assert.equal(habitStatus(h, [act('2026-11-29')], '2026-11-29').lastDone, '2026-11-29', 'today counts')
  assert.equal(habitStatus(h, [], '2026-11-29').lastDone, null)
})

test('habitStatus: today counts once done, and is not a miss before it is over', () => {
  const h = habit({ startDate: '2026-11-25' })
  const four = daily('2026-11-25', '2026-11-28')
  const open = habitStatus(h, four, '2026-11-29')
  assert.deepEqual([open.repetitions, open.missStreak, open.missDates, open.dontMissTwice], [4, 0, [], false])
  const doneToday = habitStatus(h, [...four, act('2026-11-29')], '2026-11-29')
  assert.equal(doneToday.repetitions, 5)
  assert.equal(doneToday.todayLevel, 'full')
})

test('habitStatus: kept and planned days over the last 14 and 28 days, today not included', () => {
  const today = '2026-11-15'
  // Misses: 17 Oct (29 days back, outside both), 20 Oct (inside 28 only) and 3 Nov (inside both). Done today too.
  const s = habitStatus(habit(), daily('2026-10-01', today, ['2026-10-17', '2026-10-20', '2026-11-03']), today)
  assert.deepEqual([s.scheduled28, s.kept28, s.scheduled14, s.kept14], [28, 26, 14, 13])
  const mondays = habitStatus(habit({ days: [0] }), daily('2026-10-01', today), today)
  assert.deepEqual([mondays.scheduled28, mondays.kept28, mondays.scheduled14, mondays.kept14], [4, 4, 2, 2], 'only planned days count')
})

test('habitStatus: the calendar is always the last 28 days, and shows a day as done only when it was planned (or is today)', () => {
  const h = habit({ startDate: '2026-11-28', days: [0, 2] })       // Mondays and Wednesdays, from Saturday the 28th
  const s = habitStatus(h, [act('2026-11-28'), act(MON), act(TUE)], TUE)
  assert.equal(s.days.length, 28)
  assert.deepEqual([s.days[0].date, s.days[27].date], [addDays(TUE, -27), TUE], 'oldest first, through today')
  assert.ok(s.days.slice(0, 24).every((d) => !d.scheduled && d.level === 'none'), 'before the start: empty')
  assert.deepEqual(s.days.slice(24).map((d) => [d.date, d.scheduled, d.level]),
    [['2026-11-28', false, 'none'], ['2026-11-29', false, 'none'], [MON, true, 'full'], [TUE, false, 'full']],
    "a row on an unplanned Saturday isn't shown; today's row is")
  const long = habitStatus(habit(), daily('2026-10-01', '2026-11-29'), '2026-11-29')
  assert.equal(long.days.length, 28, 'an old habit: still 28 days')
  assert.equal(long.days[0].date, addDays('2026-11-29', -27))
  assert.ok(long.days.every((d) => d.scheduled && d.level === 'full'))
})

test('habitStatus: the next planned day is today until it is done, then the next one within a week', () => {
  const monWed = habit({ days: [0, 2] })
  assert.equal(habitStatus(monWed, [], MON).nextScheduled, MON, 'today, not done yet')
  assert.equal(habitStatus(monWed, [act(MON)], MON).nextScheduled, WED, 'done: the next planned day')
  assert.equal(habitStatus(monWed, [], TUE).nextScheduled, WED)
  assert.equal(habitStatus(habit({ days: [0] }), [act(MON)], MON).nextScheduled, '2026-12-07', 'a weekly habit: a week on')
  assert.equal(habitStatus(habit({ days: [] }), [], MON).nextScheduled, null, 'never planned')
  assert.equal(habitStatus(habit({ days: [0], endDate: MON }), [act(MON)], MON).nextScheduled, null, 'its last day was today')
})

test('habitStatus: formed on the day strength reaches 90% with most recent days kept; attention after two misses', () => {
  const n = Math.ceil(Math.log(1 - FORMED_STRENGTH) / Math.log(1 - REPETITION_RATE)) // repetitions to 90%
  const start = '2026-08-01', formedDay = addDays(start, n - 1)
  const s = habitStatus(habit({ startDate: start }), daily(start, '2026-11-29'), '2026-11-29')
  assert.deepEqual([s.formedOn, s.stage, s.needsAttention], [formedDay, 'formed', false])
  const almost = habitStatus(habit({ startDate: start }), daily(start, addDays(formedDay, -1)), addDays(formedDay, -1))
  assert.deepEqual([almost.formedOn, almost.stage], [null, 'sticking'], 'a day short')
  // Formed, then two missed days: flagged at once, long before strength drops under 75%.
  const twoMisses = habitStatus(habit({ startDate: start }), daily(start, '2026-11-26'), '2026-11-29')
  assert.deepEqual([twoMisses.missStreak, twoMisses.missDates, twoMisses.needsAttention, twoMisses.formedOn], [2, ['2026-11-27', '2026-11-28'], true, formedDay])
  const oneMiss = habitStatus(habit({ startDate: start }), daily(start, '2026-11-27'), '2026-11-29')
  assert.equal(oneMiss.needsAttention, false, 'one miss: not yet')
  const back = habitStatus(habit({ startDate: start }), [...daily(start, '2026-11-26'), act('2026-11-29')], '2026-11-29')
  assert.deepEqual([back.missStreak, back.missDates, back.needsAttention], [0, [], false], 'done today: the slip is over')
  // Kept most days, but not 80% of the last four weeks: strong is not enough.
  const patchy = daily('2026-06-01', '2026-11-29').filter((a) => a.date < '2026-10-01' || Number(a.date.slice(8)) % 3 !== 0)
  const p = habitStatus(habit({ startDate: '2026-11-01', days: [0, 1, 2, 3, 4, 5, 6] }), patchy, '2026-11-29')
  assert.equal(p.formedOn, null)
})

test('habitStatus: stage is upcoming before the start, queued while waiting, starting on day one', () => {
  assert.equal(habitStatus(habit({ startDate: TUE }), [], MON).stage, 'upcoming')
  assert.equal(habitStatus(habit({ startDate: MON }), [], MON).stage, 'starting', 'the first day is not upcoming')
  assert.equal(habitStatus(habit({ startDate: MON, queued: true }), [], MON).stage, 'queued')
  const run = (n: number) => habitStatus(habit({ startDate: '2026-11-01' }), daily('2026-11-01', addDays('2026-11-01', n - 1)), addDays('2026-11-01', n - 1)).stage
  assert.deepEqual([run(3), run(10), run(29)], ['starting', 'building', 'sticking'], 'about 13%, 37% and 73% strong')
})
