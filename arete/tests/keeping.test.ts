import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays } from '../src/shared/logic.ts'
import { habitStatus, isScheduled, keeping, keepingNudges, nextMonday, queueAdvice, restartHabit, restarting, retireHabit, validHabit, type Habit } from '../src/shared/habits.ts'
import { mergeTodoistHabits, ruleStarting } from '../src/shared/todoistHabits.ts'
import type { Activity } from '../src/shared/types.ts'

let id = 1
const act = (date: string, kind: Activity['kind'], minutes = 30): Activity => ({ id: id++, kind, source: 'manual', externalId: null, date, startedAt: null, title: null, durationSec: minutes * 60, distanceM: null, detail: {} })
// Every day from Nov 1; done Nov 1–20, then nothing (today Nov 29: missed Nov 21–28).
const daily: Habit = { id: 'r', name: 'Reading time', kind: 'read', days: [0, 1, 2, 3, 4, 5, 6], cue: 'With my morning light', time: '06:30', fullMinutes: 30, minimumMinutes: 6, startDate: '2026-11-01', active: true }
const done = (from: string, to: string, kind: Activity['kind'] = 'read') => { const out: Activity[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(act(d, kind)); return out }
const today = '2026-11-29'

test('slipping at two misses in a row; lapsed once nothing has been done for a week', () => {
  const slip = habitStatus(daily, done('2026-11-01', '2026-11-26'), today)
  assert.deepEqual(slip.missDates, ['2026-11-27', '2026-11-28'])
  assert.deepEqual(keeping([slip], today).map((k) => k.state), ['slipping'])
  assert.deepEqual(keeping([habitStatus(daily, done('2026-11-01', '2026-11-27'), today)], today), [], 'one miss is just a miss')
  const lapsed = keeping([habitStatus(daily, done('2026-11-01', '2026-11-20'), today)], today)[0]
  assert.equal(lapsed.state, 'lapsed')
  assert.equal(lapsed.quietDays, 9)
  assert.equal(lapsed.since, '2026-11-21')
  assert.deepEqual(keeping([habitStatus(daily, [...done('2026-11-01', '2026-11-26'), act(today, 'read')], today)], today), [], 'done today: back on track')
})

test('a formed habit is flagged at two misses, before its strength has visibly dropped', () => {
  const formed = done('2026-08-01', '2026-11-26')
  const s = habitStatus({ ...daily, startDate: '2026-08-01' }, formed, today)
  assert.ok(s.formedOn && s.strength > 0.75)
  assert.ok(s.needsAttention)
  assert.ok(!habitStatus({ ...daily, startDate: '2026-08-01' }, [...formed, act('2026-11-27', 'read'), act('2026-11-28', 'read')], today).needsAttention)
})

test('keep before you add: nothing new starts while a habit is slipping, restarting or fading', () => {
  const row: Habit = { ...daily, id: 'w', name: 'Morning row', kind: 'row', startDate: '2026-10-01' }
  const rowOk = done('2026-10-01', '2026-11-28', 'row')
  const slipping = queueAdvice([habitStatus(row, rowOk, today), habitStatus(daily, done('2026-11-01', '2026-11-26'), today)], today)
  assert.equal(slipping.blocked, true)
  assert.match(slipping.reason, /Reading time is slipping/)
  const restarted = queueAdvice([habitStatus({ ...daily, restartUntil: '2026-12-02' }, [], today)], today)
  assert.equal(restarted.blocked, true)
  assert.match(restarted.reason, /restart week/)
  assert.notEqual(queueAdvice([habitStatus(row, rowOk, today)], today).blocked, true)
})

test('restart: the gap after two misses is a break, not twenty misses; a week of minimums; Monday is a fresh start', () => {
  const s = habitStatus(daily, done('2026-11-01', '2026-11-20'), today)
  const before = s.strength
  const h = restartHabit(s, today)
  assert.deepEqual(h.pauses, [{ from: '2026-11-23', to: today }])
  assert.equal(h.restartUntil, '2026-12-05')
  assert.ok(restarting(h, today) && restarting(h, '2026-12-05') && !restarting(h, '2026-12-06'))
  const after = habitStatus(h, done('2026-11-01', '2026-11-20'), today)
  assert.ok(after.strength > before, 'only two misses count')
  assert.deepEqual(keeping([after], today), [], 'in its restart week it isn\'t asked about again')
  const monday = nextMonday(today)
  assert.equal(monday, '2026-11-30')
  const later = restartHabit(s, today, monday)
  assert.deepEqual(later.pauses, [{ from: '2026-11-23', to: '2026-11-30' }])
  assert.ok(!isScheduled(later, today) && isScheduled(later, monday))
  assert.ok(validHabit(later))
})

test('retire on purpose: paused with history, the day noted; bringing it back closes the break', () => {
  const s = habitStatus(daily, done('2026-11-01', '2026-11-20'), today)
  const r = retireHabit(s, today)
  assert.equal(r.active, false)
  assert.equal(r.retiredOn, today)
  assert.deepEqual(r.pauses, [{ from: '2026-11-23', to: null }])
  assert.ok(validHabit({ ...r, retiredRules: { t1: 'every wed, sat at 7:30pm' } }))
  const back = restartHabit(habitStatus(r, done('2026-11-01', '2026-11-20'), '2026-12-10'), '2026-12-10')
  assert.equal(back.active, true)
  assert.equal(back.retiredOn, null)
  assert.deepEqual(back.pauses, [{ from: '2026-11-23', to: '2026-12-10' }])
})

test('the repeat rule starts again from a day, keeping its end', () => {
  assert.equal(ruleStarting('every wed, sat at 7:30pm', '2026-11-30'), 'every wed, sat at 7:30pm starting 2026-11-30')
  assert.equal(ruleStarting('every tuesday at 6:30am ending 2027-01-12', '2026-11-30'), 'every tuesday at 6:30am starting 2026-11-30 ending 2027-01-12')
  assert.equal(ruleStarting('every day starting 2026-10-01', '2026-11-30'), 'every day starting 2026-11-30')
})

test('a retired habit whose task repeats again (dated in Todoist) is back, and no longer retired', () => {
  const r: Habit = { ...daily, active: false, retiredOn: '2026-11-20', retiredRules: { t: 'every day' }, todoistTaskIds: ['t'], pauses: [{ from: '2026-11-20', to: null }] }
  const task = { id: 't', content: '📚 Reading time', labels: ['habit'], due: { date: '2026-11-29T06:30:00', string: 'every day at 6:30am', is_recurring: true } }
  const h = mergeTodoistHabits([r], [task], today).habits[0]
  assert.equal(h.active, true)
  assert.equal(h.retiredOn, null)
  assert.equal(h.retiredRules, null)
})

test('notes: a lapse asks once; a restart morning says so', () => {
  const lapsed = habitStatus(daily, done('2026-11-01', '2026-11-20'), today)
  const n = keepingNudges([lapsed], today)
  assert.equal(n.length, 1)
  assert.equal(n[0].id, 'lapse:r:2026-11-21')
  const monday = restartHabit(lapsed, today, '2026-11-30')
  assert.deepEqual(keepingNudges([habitStatus(monday, [], '2026-11-30')], '2026-11-30').map((x) => x.id), ['restart:r:2026-11-30'])
})
