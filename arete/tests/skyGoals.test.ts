import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays } from '../src/shared/logic.ts'
import { goalProgress, type LiftGoal } from '../src/shared/goals.ts'
import { liftHistories } from '../src/shared/progress.ts'
import { habitStatus, type Habit } from '../src/shared/habits.ts'
import { readingPlan, type Book } from '../src/shared/reading.ts'
import { MAX_BOOKS, NUMBER_STEPS, SLEEP_NIGHTS, skyGoals, type SkyGoalsInput } from '../src/shared/skyGoals.ts'
import type { Activity } from '../src/shared/types.ts'

const TODAY = '2026-12-20'
const none: SkyGoalsInput = { today: TODAY, units: 'kg', lifts: [], weightGoal: null, weightTrend: [], reading: null, habits: [], nights: null, sleepGoalMinutes: 450 }

let id = 1
const lift = (date: string, e1rm: number): Activity => ({
  id: id++, kind: 'lift', source: 'hevy', externalId: String(id), date, startedAt: null, title: null, durationSec: 3600, distanceM: null,
  detail: { lifts: [{ name: 'Bench', templateId: null, sets: 3, bestE1rmKg: e1rm, topWeightKg: null, bestReps: 0 }] }
})
const bench: LiftGoal = { id: 'g1', label: 'Bench', exercise: 'Bench', metric: 'e1rm', regions: ['chest'], startDate: '2026-12-01', deadline: '2027-02-28', baseline: 60, target: 72, rule: {} }

test('nothing to draw: no goals at all', () => {
  assert.deepEqual(skyGoals(none), [])
})

test('a strength goal lights a star for each step passed, on the day it was passed', () => {
  const acts = [lift('2026-12-05', 62), lift('2026-12-12', 64.5), lift('2026-12-19', 63)]
  const p = goalProgress(bench, liftHistories(acts), TODAY, 'kg')
  const [g] = skyGoals({ ...none, lifts: [p] })
  assert.ok(g)
  assert.equal(g.id, 'lift:g1')
  assert.equal(g.stars.length, NUMBER_STEPS + 1)
  assert.deepEqual(g.stars.map((s) => s.lit), [true, true, true, false, false, false, false]) // 60 start, 62, 64 lit; 66 not
  assert.equal(g.stars[1]?.on, '2026-12-05')
  assert.equal(g.stars[2]?.on, '2026-12-12')
  assert.equal(g.stars[0]?.title, 'Start: 60 kg')
  assert.equal(g.stars.at(-1)?.title, 'Goal: 72 kg')
  assert.equal(g.target, '2027-02-28')
  assert.match(g.line, /^best 64\.5 kg of 72 kg · /)
  assert.equal(g.reached, null)
})

test('a strength goal with no exercise picked is left out', () => {
  const p = goalProgress({ ...bench, exercise: null }, [], TODAY, 'kg')
  assert.deepEqual(skyGoals({ ...none, lifts: [p] }), [])
})

test('a weight goal going down lights stars as the trend passes them, and says when it is behind', () => {
  const goal = { targetKg: 80, by: '2027-02-28', startDate: '2026-11-01', startKg: 86 }
  const trend = [{ date: '2026-11-01', value: 86 }, { date: '2026-11-20', value: 84.9 }, { date: TODAY, value: 84.8 }]
  const [g] = skyGoals({ ...none, weightGoal: goal, weightTrend: trend })
  assert.ok(g)
  assert.equal(g.kind, 'weight')
  assert.deepEqual(g.stars.map((s) => s.lit), [true, true, false, false, false, false, false])
  assert.equal(g.stars[1]?.on, '2026-11-20')
  // 49 of 119 days in: the line says about 83.5 kg, the trend is 84.8.
  assert.equal(g.behind, true)
  assert.match(g.line, /behind$/)
  const ahead = skyGoals({ ...none, weightGoal: goal, weightTrend: [...trend.slice(0, 2), { date: TODAY, value: 83 }] })[0]
  assert.equal(ahead?.behind, false)
  const done = skyGoals({ ...none, weightGoal: goal, weightTrend: [...trend, { date: '2026-12-21', value: 79.9 }], today: '2026-12-21' })[0]
  assert.equal(done?.reached, '2026-12-21')
  assert.ok(done?.stars.every((s) => s.lit))
})

test('weight in pounds reads in pounds', () => {
  const goal = { targetKg: 80, by: '2027-02-28', startDate: '2026-11-01', startKg: 86 }
  const [g] = skyGoals({ ...none, units: 'lb', weightGoal: goal, weightTrend: [{ date: TODAY, value: 84 }] })
  assert.equal(g?.stars.at(-1)?.title, 'Goal: 176 lb')
  assert.match(g?.line ?? '', /^trend 185 of 176 lb/)
})

const book = (n: number, round: number, finished: string | null, finishBy: string | null = null): Book =>
  ({ id: `b${n}`, title: `Book ${n}`, type: 'fiction', round, rounds: 3, note: null, alongside: null, start: null, finishBy, finished })

test('the reading plan is a star per book, lit when finished, late when a book is past its date', () => {
  const plan = readingPlan([book(1, 1, '2026-11-10'), book(2, 1, '2026-12-01'), book(3, 2, null, '2027-01-15'), book(4, 3, null, '2027-03-01')])
  const [g] = skyGoals({ ...none, reading: plan })
  assert.ok(g)
  assert.deepEqual(g.stars.map((s) => [s.title, s.lit]), [['Book 1', true], ['Book 2', true], ['Book 3', false], ['Book 4', false]])
  assert.equal(g.target, '2027-03-01')
  assert.equal(g.line, '2 of 4 books · round 2 of 3')
  assert.equal(g.behind, false)
  const late = readingPlan([book(1, 1, null, '2026-12-10'), book(2, 2, null)])
  assert.equal(skyGoals({ ...none, reading: late })[0]?.behind, true)
  assert.equal(skyGoals({ ...none, reading: readingPlan([]) }).length, 0)
})

test('a long reading plan shows the books nearest now', () => {
  const books = Array.from({ length: 30 }, (_, i) => book(i, i + 1, i < 20 ? addDays('2026-01-01', i * 7) : null))
  const g = skyGoals({ ...none, reading: readingPlan(books) })[0]
  assert.equal(g?.stars.length, MAX_BOOKS)
  assert.ok(g?.stars.some((s) => s.title === 'Book 20'))
  assert.ok(g?.stars.some((s) => s.lit) && g?.stars.some((s) => !s.lit))
})

const row: Habit = { id: 'h1', name: 'Morning row', kind: 'row', days: [0, 1, 2, 3, 4, 5, 6], cue: 'After my alarm', time: '07:00', fullMinutes: 25, minimumMinutes: 5, startDate: '2026-11-01', active: true }
const rowOn = (date: string): Activity => ({ id: id++, kind: 'row', source: 'manual', externalId: null, date, startedAt: null, title: null, durationSec: 1500, distanceM: null, detail: {} })

test('a forming habit gets a star per tenth of its strength; a formed one leaves the sky', () => {
  const acts = Array.from({ length: 12 }, (_, i) => rowOn(addDays('2026-12-08', i)))
  const s = habitStatus(row, acts, TODAY)
  const [g] = skyGoals({ ...none, habits: [s] })
  assert.ok(g)
  assert.equal(g.id, 'habit:h1')
  assert.equal(g.stars.length, 9)
  assert.equal(g.stars.filter((x) => x.lit).length, Math.floor(s.strength * 10))
  assert.match(g.line, /more days in a row to formed$/)
  const formed = habitStatus({ ...row, startDate: '2026-09-01' }, Array.from({ length: 110 }, (_, i) => rowOn(addDays('2026-09-01', i))), TODAY)
  assert.equal(formed.stage, 'formed')
  assert.deepEqual(skyGoals({ ...none, habits: [formed] }), [])
})

test('sleep is the last two weeks of nights, lit where you slept your goal', () => {
  const nights = Array.from({ length: SLEEP_NIGHTS }, (_, i) => ({ date: addDays(TODAY, -i), minutes: i % 2 ? 470 : 400 }))
  const [g] = skyGoals({ ...none, nights })
  assert.ok(g)
  assert.equal(g.stars.length, SLEEP_NIGHTS)
  assert.equal(g.stars.filter((s) => s.lit).length, 7)
  assert.equal(g.stars.at(-1)?.title, 'Dec 20: 6h 40m')
  assert.equal(g.line, '7 of the last 14 nights at 7h 30m')
  assert.equal(g.behind, false)
  assert.equal(skyGoals({ ...none, nights: nights.map((n) => ({ ...n, minutes: 400 })) })[0]?.behind, true)
  assert.deepEqual(skyGoals({ ...none, nights: [] }), [])
})
