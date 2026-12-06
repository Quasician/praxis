import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dailyTargets, intakeLeft, targetsWhy, MIN_KCAL, ROUGH_KCAL_PER_KG, type TargetsInput } from '../src/shared/intake.ts'
import type { Balance } from '../src/shared/energy.ts'
import type { WeightGoal } from '../src/shared/targets.ts'

const TODAY = '2026-12-06'
// 90 kg down to 84 kg by early March: 6 kg over 12 weeks, 0.5 kg a week.
const goal: WeightGoal = { targetKg: 84, by: '2027-02-28', startDate: TODAY, startKg: 90 }
const balance = (burn: number): Balance => ({ end: '2026-12-05', intake: 2400, loggedDays: 18, weightChangeKg: -0.3, burn })
const base: TargetsInput = { goal, trendKg: 90, balance: balance(2800), today: TODAY }

test('no goal or no weight: no targets', () => {
  assert.equal(dailyTargets({ ...base, goal: null }), null)
  assert.equal(dailyTargets({ ...base, trendKg: null }), null)
})

test('losing: calories are the measured burn less what the pace needs, protein from the goal weight', () => {
  const t = dailyTargets(base)
  assert.ok(t)
  assert.equal(t.aim, 'lose')
  assert.equal(t.basis, 'measured')
  assert.equal(t.paceKg, -0.5)
  // 0.5 kg a week = 3,850 kcal a week = 550 a day under 2,800.
  assert.equal(t.kcal, 2250)
  assert.equal(t.proteinG, 150)   // 84 kg × 1.8 = 151 → 150
  assert.equal(t.capped, false)
  assert.equal(t.floored, false)
})

test('the pace is re-planned from where you are now, so a slow start asks a little more', () => {
  const behind = dailyTargets({ ...base, trendKg: 89.5, today: '2026-12-27' })   // 9 weeks left, 5.5 kg to go
  assert.ok(behind)
  assert.ok(behind.paceKg < -0.6 && behind.paceKg > -0.62)
  assert.ok(behind.kcal < 2250)
})

test('a goal that is too fast is capped at 1% of your weight a week', () => {
  const t = dailyTargets({ ...base, goal: { ...goal, by: '2026-12-27' } })   // 6 kg in 3 weeks
  assert.ok(t)
  assert.equal(t.capped, true)
  assert.equal(t.paceKg, -0.9)
  assert.equal(t.kcal, 1810)   // 2800 − 0.9 × 7700 / 7 = 1810
})

test('never below the floor, nor more than 1,000 under what you burn', () => {
  const low = dailyTargets({ ...base, balance: balance(1700) })
  assert.ok(low)
  assert.equal(low.kcal, MIN_KCAL)
  assert.equal(low.floored, true)
  const high = dailyTargets({ ...base, trendKg: 150, goal: { ...goal, targetKg: 120 }, balance: balance(3600) })
  assert.ok(high)
  assert.equal(high.kcal, 2600)   // capped pace of 1.5 kg a week would be 1,650 under; the floor holds it at 1,000
  assert.equal(high.floored, true)
})

test('without enough logged days the burn is a rough guess from your weight, and says so', () => {
  const t = dailyTargets({ ...base, balance: null })
  assert.ok(t)
  assert.equal(t.basis, 'rough')
  assert.equal(t.burn, 90 * ROUGH_KCAL_PER_KG)
})

test('near the target, or gaining, the aim changes', () => {
  const hold = dailyTargets({ ...base, trendKg: 84.3 })
  assert.equal(hold?.aim, 'hold')
  assert.equal(hold?.kcal, 2800)
  assert.equal(hold?.proteinG, 150)   // 84.3 × 1.8 = 151.7 → 150
  const gain = dailyTargets({ ...base, trendKg: 70, goal: { ...goal, targetKg: 74 } })
  assert.equal(gain?.aim, 'gain')
  assert.equal(gain?.paceKg, 0.33)
  assert.equal(gain?.capped, false)
  assert.equal(gain?.proteinG, 125)   // 70 × 1.8 = 126 → 125, from the weight now
})

test('past the date with a gap left: keep going at the sensible rate', () => {
  const t = dailyTargets({ ...base, today: '2027-03-10', trendKg: 86 })
  assert.equal(t?.aim, 'lose')
  assert.equal(t?.paceKg, -0.86)
})

test('intakeLeft says what is left and when the day is over', () => {
  const t = dailyTargets(base)
  assert.ok(t)
  assert.deepEqual(intakeLeft(t, 1500, 90), { kcal: 750, proteinG: 60, over: false })
  assert.deepEqual(intakeLeft(t, 2500, 200), { kcal: -250, proteinG: 0, over: true })
})

test('targetsWhy says where the numbers come from, in your units', () => {
  const t = dailyTargets(base)
  assert.ok(t)
  assert.equal(targetsWhy(t, goal, 'kg'), 'Losing 0.5 kg a week to 84.0 kg: you burn about 2,800 kcal a day, measured from your meals and weight.')
  const rough = dailyTargets({ ...base, balance: null })
  assert.ok(rough)
  assert.match(targetsWhy(rough, goal, 'lb'), /^Losing 1\.1 lb a week to 185\.2 lb: you burn roughly 2,790 kcal a day, a guess/)
  const fast = dailyTargets({ ...base, goal: { ...goal, by: '2026-12-27' } })
  assert.ok(fast)
  assert.match(targetsWhy(fast, goal, 'kg'), /slower than the date asks/)
})
