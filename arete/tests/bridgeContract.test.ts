// The bridge contract (src/shared/bridgeContract.ts) from Arete's side: what Arete writes fits it exactly, Arete's
// reader keeps every field of Praxis's example file, and the schema kit itself catches what it should.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  areteTodaySchema,
  checkAreteToday,
  checkPraxisToday,
  exampleAreteToday,
  examplePraxisToday,
  pathsIn,
  praxisTodaySchema,
  readerGaps,
  ARETE_FILE as CONTRACT_ARETE_FILE,
  PRAXIS_FILE as CONTRACT_PRAXIS_FILE,
  BRIDGE_VERSION as CONTRACT_VERSION,
  type AreteTodayFile,
  type PraxisTodayFile
} from '../src/shared/bridgeContract.ts'
import { areteToday, bridgeWeek, parsePraxisToday, ARETE_FILE, PRAXIS_FILE, BRIDGE_VERSION, type PraxisToday } from '../src/shared/bridge.ts'
import { bodyWeek } from '../src/shared/weekSummary.ts'
import type { Habit } from '../src/shared/habits.ts'
import type { Routine } from '../src/shared/progression.ts'
import type { Activity, Meal, WeeklyPlan, WeightEntry } from '../src/shared/types.ts'
import type { Night } from '../src/shared/readiness.ts'
import { addDays } from '../src/shared/logic.ts'

const TODAY = '2026-11-28'

/** Fields of Praxis's file Arete reads but deliberately doesn't keep. Empty means Arete keeps all of them. */
const ARETE_IGNORES: string[] = []

test('contract: the names and version match the ones Arete uses', () => {
  assert.equal(CONTRACT_VERSION, BRIDGE_VERSION)
  assert.equal(CONTRACT_ARETE_FILE, ARETE_FILE)
  assert.equal(CONTRACT_PRAXIS_FILE, PRAXIS_FILE)
})

test('contract: each example fills in every field the schema has, and fits it', () => {
  assert.deepEqual(checkAreteToday(exampleAreteToday()), [])
  assert.deepEqual(checkPraxisToday(examplePraxisToday()), [])
  assert.deepEqual(pathsIn(exampleAreteToday()).sort(), areteTodaySchema.paths('').sort())
  assert.deepEqual(pathsIn(examplePraxisToday()).sort(), praxisTodaySchema.paths('').sort())
})

test('contract: the checker names unknown, missing and mistyped fields', () => {
  const f = exampleAreteToday() as unknown as Record<string, unknown> & { habits: Record<string, unknown>[] }
  f.mood = 'great'
  delete f.units
  f.habits[0].doneToday = 'mostly'
  f.habits[0].strength = Number.NaN
  assert.deepEqual(checkAreteToday(f).sort(), [
    'habits[0].doneToday: expected "full" or "minimum" or "none", got string "mostly"',
    'habits[0].strength: expected a finite number, got number',
    'mood: not in the bridge contract',
    'units: missing'
  ])
  assert.deepEqual(checkPraxisToday(null), ['(file): expected an object, got null'])
  assert.deepEqual(readerGaps({ a: 1, b: { c: [1, 2] }, d: 4 }, { a: 1, b: { c: [1, 3] } }, ['d']), ['b.c[]'])
})

// Everything Arete can put in its file at once: habits, a session, meals, a program, routines, Garmin nights, syncs
// and the week with its body.
const row: Habit = {
  id: 'h1', name: 'Morning row', kind: 'row', days: [0, 1, 2, 3, 4, 5, 6], cue: 'After my alarm',
  time: '06:30', fullMinutes: 25, minimumMinutes: 5, startDate: '2026-10-01', active: true, todoistTaskIds: ['t-row']
}
let id = 1
const act = (date: string, kind: Activity['kind'], minutes: number, extra: Partial<Activity> = {}): Activity => ({
  id: id++, kind, source: 'manual', externalId: null, date, startedAt: null, title: null, durationSec: minutes * 60, distanceM: null, detail: {}, ...extra
})
const meals: Meal[] = Array.from({ length: 14 }, (_, i) => ({ id: 100 + i, date: addDays(TODAY, -i), slot: 'lunch', description: 'secret soup', portion: 'normal', kcal: 500, proteinG: 30, source: 'manual', kcalLow: null, kcalHigh: null, note: null }))
const routine = {
  id: 'r1', title: 'Push A', notes: null,
  exercises: [{ exercise_template_id: 'bench', title: 'Bench press', sets: [{ type: 'normal', reps: 8, weight_kg: 60 }] }]
} as unknown as Routine
const nights: Night[] = Array.from({ length: 30 }, (_, i) => ({
  date: addDays(TODAY, i - 29), minutes: 420 + i, score: 80, hrvAvg: 50, hrvWeekly: 52, hrvStatus: 'BALANCED'
}))
const plan: WeeklyPlan = [['row'], ['lift'], [], ['lift'], ['row'], [], []]
const weights: WeightEntry[] = Array.from({ length: 28 }, (_, i) => {
  const date = addDays(TODAY, i - 27)
  return { id: i + 1, date, measuredAt: `${date}T06:30:00`, kg: 82 - i * 0.05, fatPct: null, source: 'withings' }
})

function fullAreteFile() {
  const acts = [
    act('2026-11-20', 'row', 30, { detail: { paceSecPer500: 150 } }),
    act(TODAY, 'lift', 50, { source: 'hevy', startedAt: `${TODAY}T14:00:00.000Z`, title: 'Push A' })
  ]
  const data = areteToday([row], acts, meals, TODAY, '0.28.1', new Date(`${TODAY}T15:00:00Z`), {
    units: 'lb',
    program: { name: 'Base', kind: 'row', start: '2026-11-16', weeks: 6 },
    routines: [routine],
    goals: [],
    nights,
    plan,
    sick: { date: TODAY, on: true, at: `${TODAY}T13:00:00.000Z` }
  })
  // What src/main/bridge.ts adds before writing.
  data.sync = { hevy: { ok: true, at: `${TODAY}T14:58:00.000Z`, message: '1 workout' } }
  const body = bodyWeek({
    today: TODAY, activities: acts, typical: {}, activeGoal: 150, plan, program: null,
    nights, sleepGoal: 480, weights, meals, units: 'lb'
  })
  data.week = bridgeWeek([row], acts, TODAY, body)
  return data
}

test("Arete's file fits the contract exactly, with every part filled in", () => {
  const data = fullAreteFile()
  assert.ok(data.habits[0].last && data.sessions.length && data.program && data.routines[0].exercises.length && data.readiness, 'the fixture should fill every part')
  assert.ok(data.week?.keeping && data.week.body?.sleep && data.week.body.weight && data.week.body.food, 'and the week with its body')
  assert.ok(data.training?.program && data.training.days.some((d) => d.sessions.length && d.planned.length && d.sleepMinutes), 'and the training history')
  assert.ok(data.sick, 'and a sick day')
  // Through JSON, as Praxis sees it.
  const sent: unknown = JSON.parse(JSON.stringify(data))
  assert.deepEqual(checkAreteToday(sent), [])
  // And the type Arete writes is the contract's type.
  const typed: AreteTodayFile = data
  assert.ok(typed)
})

test("Arete's reader keeps every field of Praxis's example file", () => {
  const sent = examplePraxisToday(TODAY)
  const read = parsePraxisToday(JSON.stringify(sent), TODAY)
  assert.ok(read, 'the example should parse')
  assert.deepEqual(readerGaps(sent, read, ARETE_IGNORES), [])
  // The reader still takes a file that leaves out every optional field.
  const bare: PraxisTodayFile = { ...sent }
  delete bare.vault
  delete bare.habitTicks
  assert.ok(parsePraxisToday(JSON.stringify(bare), TODAY))
  const typed: PraxisToday | null = read
  assert.ok(typed)
})
