import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays } from '../src/shared/logic.ts'
import { bodyPhrases, bodyWeek, habitWeekCounts, keepingLines, reviewTaskOf, reviewWeekStart, summaryComment, SUMMARY_HEAD } from '../src/shared/weekSummary.ts'
import { bridgeWeek } from '../src/shared/bridge.ts'
import type { Habit } from '../src/shared/habits.ts'
import type { Activity, Meal, WeeklyPlan, WeightEntry } from '../src/shared/types.ts'

let id = 1
const act = (date: string, kind: Activity['kind'], minutes: number | null = 30): Activity => ({ id: id++, kind, source: 'manual', externalId: null, date, startedAt: null, title: null, durationSec: minutes == null ? null : minutes * 60, distanceM: null, detail: {} })
const plan: WeeklyPlan = [['row'], ['lift'], [], ['lift'], ['row'], [], []]   // Mon row, Tue lift, Thu lift, Fri row
// Wed and Sat (Monday is 0)
const reading: Habit = { id: 'r', name: 'Reading time', kind: 'read', days: [2, 5], cue: 'Morning light', time: '06:30', fullMinutes: 30, minimumMinutes: 6, startDate: '2026-11-01', active: true }
const weigh = (date: string, kg: number): WeightEntry => ({ id: id++, date, measuredAt: `${date}T06:30:00`, kg, fatPct: null, source: 'withings' })
const meal = (date: string, kcal: number, proteinG: number): Meal => ({ id: id++, date, slot: 'lunch', description: 'x', portion: 'normal' as Meal['portion'], kcal, proteinG, source: 'manual', kcalLow: null, kcalHigh: null, note: null })

test('the review week: Sunday looks at the week so far, any other day at the last full week', () => {
  assert.deepEqual(reviewWeekStart('2026-11-29'), { start: '2026-11-23', end: '2026-11-29', partial: true })
  assert.deepEqual(reviewWeekStart('2026-12-02'), { start: '2026-11-23', end: '2026-11-29', partial: false })
})

test('the body for a week: active minutes, planned workouts, sleep, weight trend, food', () => {
  const weekActs = [act('2026-11-23', 'row', 30), act('2026-11-24', 'lift', 60), act('2026-11-26', 'lift', 55), act('2026-11-27', 'walk', 20), act('2026-11-28', 'hike', null)]
  const weights = [...Array.from({ length: 14 }, (_, i) => weigh(addDays('2026-11-09', i), 83)), ...Array.from({ length: 7 }, (_, i) => weigh(addDays('2026-11-23', i), 82.5))]
  const b = bodyWeek({
    today: '2026-11-30', activities: weekActs, typical: { hike: 120 }, activeGoal: 150, plan, program: null,
    nights: [{ date: '2026-11-24', minutes: 420 } as never, { date: '2026-11-25', minutes: 490 } as never, { date: '2026-11-26', minutes: null } as never],
    sleepGoal: 480, weights, meals: [meal('2026-11-24', 900, 60), meal('2026-11-24', 1000, 70), meal('2026-11-25', 1800, 120)], units: 'lb'
  })
  assert.equal(b.weekStart, '2026-11-23')
  assert.equal(b.activeMinutes, 30 + 60 + 55 + 20 + 120, 'the hike counts at its typical length')
  assert.deepEqual([b.workoutsDone, b.workoutsPlanned], [3, 4], 'Friday\'s row was missed')
  assert.deepEqual(b.sleep, { nights: 2, avgMinutes: 455, atGoal: 1, goal: 480 })
  assert.equal(b.weight!.units, 'lb')
  assert.ok(b.weight!.change! < 0, 'the trend went down over the week')
  assert.deepEqual(b.food, { days: 2, kcal: 1850, proteinG: 125 })
  const p = bodyPhrases(b)
  assert.equal(p.active, '285 of 150 active min')
  assert.equal(p.sleep, 'sleep 7h35 a night (goal 8h00), 1 of 2 nights at goal')
  assert.equal(p.food, 'food logged 2 days, ~1,850 kcal, 125 g protein a day')
  assert.equal(bodyWeek({ today: '2026-11-30', activities: [], typical: {}, activeGoal: 150, plan, program: null, nights: null, sleepGoal: 480, weights: [], meals: [], units: 'kg' }).sleep, null, 'no Garmin, no sleep line')
})

test('the Todoist summary: habits, what to keep first, then the body; and the task it goes on', () => {
  const acts = [act('2026-11-25', 'read'), act('2026-11-28', 'read')]
  const counts = habitWeekCounts([reading], acts, '2026-11-23', '2026-11-29')
  assert.deepEqual(counts, [{ name: 'Reading time', scheduled: 2, kept: 2 }])
  const b = bodyWeek({ today: '2026-11-29', range: { start: '2026-11-23', end: '2026-11-29', partial: true }, activities: acts, typical: {}, activeGoal: 150, plan, program: null, nights: null, sleepGoal: 480, weights: [], meals: [], units: 'lb' })
  const text = summaryComment(b, [{ name: 'Meditation', state: 'slipping', quietDays: 2 }], counts)
  assert.ok(text.startsWith(`${SUMMARY_HEAD} · Nov 23–Nov 29 (so far)\n`))
  assert.ok(text.includes('- Habits: Reading time 2/2'))
  assert.ok(text.includes('- Keep these first: Meditation (slipping)'))
  assert.ok(text.includes('- Sleep: no nights from Garmin'))
  assert.ok(text.includes('- Weight: no weigh-ins'))
  const tasks = [{ id: 'a', content: 'Pay bills', due: { date: '2026-12-06', is_recurring: true } }, { id: 'b', content: '🗓️ Weekly review: read the recap + Praxis review', due: { date: '2026-12-06T19:00:00', is_recurring: true } }]
  assert.equal(reviewTaskOf(tasks)?.id, 'b')
  assert.equal(reviewTaskOf([{ ...tasks[1], due: null }]), null)
})

test('Praxis gets the habits to keep first and the body with the week', () => {
  const lapsed = { ...reading, days: [0, 1, 2, 3, 4, 5, 6] }
  const w = bridgeWeek([lapsed], [act('2026-11-15', 'read')], '2026-11-29', undefined)!
  assert.deepEqual(w.keeping, keepingLines([lapsed], [act('2026-11-15', 'read')], '2026-11-29'))
  assert.equal(w.keeping![0].state, 'lapsed')
  assert.equal(w.body, undefined)
})
