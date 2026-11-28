import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clockText, goalLine, goalPace, nightHours, validClock, validSleepGoal, validWeightGoal, weeklyPaceKg, type WeightGoal } from '../src/shared/targets.ts'

const g: WeightGoal = { targetKg: 76, by: '2027-01-29', startDate: '2026-11-30', startKg: 80 } // 60 days, -4 kg

test('the weight goal line runs straight from your trend weight to the target, then stays there', () => {
  assert.equal(goalPace(g, '2026-11-29'), null, 'nothing before it starts')
  assert.equal(goalPace(g, '2026-11-30'), 80)
  assert.equal(goalPace(g, '2026-12-30'), 78)
  assert.equal(goalPace(g, '2027-03-01'), 76)
  assert.ok(Math.abs(weeklyPaceKg(g) - -4 / 60 * 7) < 1e-9)
})

test('the line is clipped to the chart and bends at the target date', () => {
  assert.deepEqual(goalLine(g, '2026-11-01', '2026-12-30'), [{ date: '2026-11-30', kg: 80 }, { date: '2026-12-30', kg: 78 }])
  assert.deepEqual(goalLine(g, '2027-01-15', '2027-02-15').map((p) => p.date), ['2027-01-15', '2027-01-29', '2027-02-15'])
  assert.deepEqual(goalLine(g, '2026-10-01', '2026-10-30'), [], 'a window before the goal has no line')
})

test('goals are checked before they are saved', () => {
  assert.ok(validWeightGoal(g))
  assert.ok(!validWeightGoal({ ...g, by: '2026-11-01' }), 'the date must come after the start')
  assert.ok(!validWeightGoal({ ...g, targetKg: 5 }))
  assert.ok(validSleepGoal(450))
  assert.ok(!validSleepGoal(120))
  assert.ok(!validSleepGoal(450.5))
})

test('bedtimes and wake times read as one stretch of night, and back to clock times', () => {
  assert.equal(nightHours('21:00'), 9)
  assert.equal(nightHours('00:30'), 12.5)
  assert.equal(nightHours('06:15'), 18.25)
  assert.equal(clockText(10.5), '10:30 pm')
  assert.equal(clockText(12), '12 am')
  assert.equal(clockText(18.25), '6:15 am')
  assert.ok(validClock('22:30'))
  assert.ok(!validClock('24:00'))
  assert.ok(!validClock('9:30'))
})
