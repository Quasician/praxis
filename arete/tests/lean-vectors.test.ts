// The Lean models in lean/ are proved correct (see lean/README.md). This checks that the TypeScript the app runs
// gives the same answers as those models on every example in tests/lean-vectors.json, which `lake exe vectors`
// prints. CI regenerates the file from the proofs and fails if it changed without being committed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { addDays } from '../src/shared/logic.ts'
import { habitStatus, type Habit } from '../src/shared/habits.ts'
import { progressExercise, type Performed, type RoutineExercise } from '../src/shared/progression.ts'
import type { Activity } from '../src/shared/types.ts'

type ProgRow = [number, number, number[], number, number, number, boolean, [number, number, string] | null]
const vectors = JSON.parse(fs.readFileSync(new URL('./lean-vectors.json', import.meta.url), 'utf8')) as {
  strength: [string, number, number][]
  progression: ProgRow[]
}

const SCALE = 1e12

test('habit strength matches the proved Lean model', () => {
  assert.ok(vectors.strength.length > 1000)
  const start = '2026-01-05'
  const habit: Habit = {
    id: 'h', name: 'Row', kind: 'row', days: [0, 1, 2, 3, 4, 5, 6], cue: 'After coffee', time: '07:00',
    fullMinutes: 20, minimumMinutes: 5, startDate: start, active: true
  }
  for (const [days, strength, repetitions] of vectors.strength) {
    const activities: Activity[] = []
    for (let i = 0; i < days.length; i++) {
      if (days[i] === '1') {
        activities.push({ id: i, kind: 'row', source: 'manual', externalId: null, date: addDays(start, i), startedAt: null, title: null, durationSec: null, distanceM: null, detail: {} })
      }
    }
    // Seen on the day after the last one, so every day in the pattern is counted.
    const s = habitStatus(habit, activities, addDays(start, days.length))
    assert.equal(s.repetitions, repetitions, days)
    // The model rounds down to 12 places each day; allow for that.
    assert.ok(Math.abs(s.strength - strength / SCALE) < 1e-9 * (days.length + 1), `${days}: ${s.strength} vs ${strength / SCALE}`)
  }
})

const STEP = 2.5
const WHY: Record<string, RegExp> = { heavier: /heavier/, lighter: /lighter/, stay: /^Same weight/, followDown: /less than planned/ }

test('double progression matches the proved Lean model', () => {
  assert.ok(vectors.progression.length > 1000)
  for (const row of vectors.progression) {
    const [planned, lifted, reps, sets, lo, hi, tried, out] = row
    const ex: RoutineExercise = {
      title: 'Bench Press', exercise_template_id: 'b', superset_id: null, rest_seconds: null, notes: null,
      sets: Array.from({ length: sets }, () => ({ type: 'normal', weight_kg: planned * STEP, reps: lo, rep_range: { start: lo, end: hi } }))
    }
    const last: Performed = { date: '2026-01-05', sets: reps.map((r) => ({ kg: lifted * STEP, reps: r, sec: null })) }
    const got = progressExercise(ex, last, [lo, hi], STEP, tried ? '2026-01-01' : null)
    const label = JSON.stringify(row)
    // The model doesn't know the routine's current targets; when its answer is what's already there, the app
    // rightly reports nothing to change.
    if (out === null || (out[0] === planned && out[1] === lo)) {
      assert.equal(got, null, label)
      continue
    }
    assert.ok(got, label)
    for (const s of got.sets) {
      assert.ok(Math.abs(s.weight_kg! - out[0] * STEP) < 1e-9, label)
      assert.equal(s.reps, out[1], label)
    }
    assert.match(got.why, WHY[out[2]], label)
  }
})
