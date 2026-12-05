// Property tests: each rule is checked against hundreds of random inputs, not a few hand-picked ones.
// When one fails, fast-check shrinks the input to the smallest case that still breaks the rule and prints it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { addDays } from '../src/shared/logic.ts'
import { FORMED_STRENGTH, habitStatus, isScheduled, repetitionsBetween, type Habit } from '../src/shared/habits.ts'
import { DEFAULT_STEP_KG, progressExercise, type Performed, type RoutineExercise } from '../src/shared/progression.ts'
import { sameSession } from '../src/main/sync/map.ts'
import type { Activity } from '../src/shared/types.ts'
import { bridgeTraining, TRAINING_DAYS } from '../src/shared/bridge.ts'

const RUNS = { numRuns: 300 }

// ---- Habit strength ----

const habitInput = fc.record({
  days: fc.uniqueArray(fc.integer({ min: 0, max: 6 }), { minLength: 1, maxLength: 7 }),
  startOffset: fc.integer({ min: 0, max: 60 }),
  span: fc.integer({ min: -5, max: 150 }),
  // One entry per day from the start: no session, a check-in with no length, or a session of some minutes.
  log: fc.array(fc.option(fc.option(fc.integer({ min: 1, max: 60 }), { nil: undefined }), { nil: null }), { maxLength: 160 })
})

type HabitInput = typeof habitInput extends fc.Arbitrary<infer T> ? T : never

function build(input: HabitInput) {
  const start = addDays('2026-01-05', input.startOffset)
  const today = addDays(start, input.span)
  const habit: Habit = {
    id: 'h', name: 'Row', kind: 'row', days: input.days, cue: 'After coffee', time: '07:00',
    fullMinutes: 20, minimumMinutes: 5, startDate: start, active: true
  }
  const activities: Activity[] = []
  input.log.forEach((entry, i) => {
    if (entry === null) return
    activities.push({
      id: i, kind: 'row', source: 'manual', externalId: null, date: addDays(start, i), startedAt: null, title: null,
      durationSec: entry === undefined ? null : entry * 60, distanceM: null, detail: {}
    })
  })
  return { habit, activities, today }
}

test('habit strength stays between 0 and 1, and the counts add up', () => {
  fc.assert(
    fc.property(habitInput, (input) => {
      const { habit, activities, today } = build(input)
      const s = habitStatus(habit, activities, today)
      assert.ok(s.strength >= 0 && s.strength < 1)
      assert.ok(s.kept28 <= s.scheduled28 && s.scheduled28 <= 28)
      assert.ok(s.kept14 <= s.scheduled14 && s.scheduled14 <= 14)
      assert.ok(s.missStreak >= 0 && s.repetitions >= 0)
      assert.equal(s.days.length, 28)
      assert.equal(s.toFormed === 0, s.strength >= FORMED_STRENGTH)
    }),
    RUNS
  )
})

test('one more kept day never lowers strength; one more miss never raises it', () => {
  fc.assert(
    fc.property(habitInput, fc.boolean(), (input, kept) => {
      const { habit, activities, today } = build(input)
      const sofar = activities.filter((a) => a.date <= today)
      // The next planned day after today becomes the extra day, kept or missed.
      let day = addDays(today, 1)
      for (let i = 0; i < 14 && !isScheduled(habit, day); i++) day = addDays(day, 1)
      if (!isScheduled(habit, day)) return
      const extra: Activity[] = kept
        ? [{ id: -1, kind: 'row', source: 'manual', externalId: null, date: day, startedAt: null, title: null, durationSec: null, distanceM: null, detail: {} }]
        : []
      // Seen on that day before it's over, it isn't counted yet; seen the day after, it is.
      const base = habitStatus(habit, sofar, day)
      const after = habitStatus(habit, [...sofar, ...extra], addDays(day, 1))
      if (kept) assert.ok(after.strength >= base.strength - 1e-12)
      else assert.ok(after.strength <= base.strength + 1e-12)
      assert.equal(after.repetitions, base.repetitions + (kept ? 1 : 0))
      // A kept day ends the miss streak; a miss adds one to it.
      assert.equal(after.missStreak, kept ? 0 : base.missStreak + 1)
      if (!kept) {
        // A miss dips strength rather than resetting it: at least 82% is kept, and the first miss costs only 3%.
        assert.ok(after.strength >= base.strength * 0.82 - 1e-12)
        if (base.missStreak === 0) assert.ok(Math.abs(after.strength - base.strength * 0.97) < 1e-12)
      }
    }),
    RUNS
  )
})

test('repetitionsBetween is enough, and not one more than needed', () => {
  fc.assert(
    fc.property(fc.double({ min: 0, max: 0.89, noNaN: true }), (from) => {
      const n = repetitionsBetween(from, FORMED_STRENGTH)
      const rate = 1 - Math.pow(0.05, 1 / 66)
      const after = (k: number) => 1 - (1 - from) * Math.pow(1 - rate, k)
      assert.ok(after(n) >= FORMED_STRENGTH - 1e-9)
      if (n > 0) assert.ok(after(n - 1) < FORMED_STRENGTH)
    }),
    RUNS
  )
})

// ---- One workout counts once ----

const record = fc.record({
  startedAt: fc.option(fc.integer({ min: 0, max: 600 }).map((m) => new Date(Date.UTC(2026, 0, 5, 6, m)).toISOString()), { nil: null }),
  durationSec: fc.option(fc.integer({ min: 0, max: 7200 }), { nil: null })
})
const withDay = (r: { startedAt: string | null; durationSec: number | null }) => ({ kind: 'row' as const, date: '2026-01-05', ...r })

test('same session is symmetric, and a record is always the same session as itself', () => {
  fc.assert(
    fc.property(record, record, (a, b) => {
      assert.equal(sameSession(withDay(a), withDay(b)), sameSession(withDay(b), withDay(a)))
      assert.ok(sameSession(withDay(a), withDay(a)))
    }),
    RUNS
  )
})

test('different kinds or days are never the same session', () => {
  fc.assert(
    fc.property(record, record, (a, b) => {
      assert.equal(sameSession(withDay(a), { ...withDay(b), kind: 'lift' }), false)
      assert.equal(sameSession(withDay(a), { ...withDay(b), date: '2026-01-06' }), false)
    }),
    RUNS
  )
})

// ---- Double progression ----

const loaded = fc.record({
  step: fc.constantFrom(1, 2, 2.5, 5, DEFAULT_STEP_KG),
  plannedSteps: fc.integer({ min: 2, max: 60 }),
  sets: fc.integer({ min: 1, max: 5 }),
  lo: fc.integer({ min: 3, max: 10 }),
  width: fc.integer({ min: 1, max: 6 }),
  // Each set: lifted the planned weight, a step under, or a step over, for some reps.
  done: fc.array(fc.record({ delta: fc.constantFrom(-1, 0, 0, 0, 1), reps: fc.integer({ min: 0, max: 20 }) }), { minLength: 1, maxLength: 5 }),
  changedOn: fc.constantFrom(null, '2026-01-01', '2026-01-10'),
  sessionDay: fc.constantFrom('2026-01-01', '2026-01-05', '2026-01-10')
})

test('progression keeps reps in range, weights positive, warm-ups untouched, and only goes lighter when it says so', () => {
  fc.assert(
    fc.property(loaded, (x) => {
      const planned = x.plannedSteps * x.step
      const ex: RoutineExercise = {
        title: 'Bench Press', exercise_template_id: 'b', superset_id: null, rest_seconds: null, notes: null,
        sets: [
          { type: 'warmup', weight_kg: planned / 2, reps: 10 },
          ...Array.from({ length: x.sets }, () => ({ type: 'normal', weight_kg: planned, reps: x.lo }))
        ]
      }
      const last: Performed = { date: x.sessionDay, sets: x.done.map((d) => ({ kg: planned + d.delta * x.step, reps: d.reps, sec: null })) }
      const hi = x.lo + x.width
      const out = progressExercise(ex, last, [x.lo, hi], x.step, x.changedOn)
      if (!out) return
      assert.deepEqual(out.sets[0], ex.sets[0])
      const work = out.sets.slice(1)
      assert.equal(work.length, x.sets)
      for (const s of work) {
        assert.ok(s.reps! >= x.lo && s.reps! <= hi, `reps ${s.reps} outside ${x.lo}-${hi}`)
        assert.ok(Number.isFinite(s.weight_kg!) && s.weight_kg! > 0)
      }
      const lifted = Math.max(...last.sets.map((s) => s.kg ?? 0))
      const newWeight = Math.max(...work.map((s) => s.weight_kg!))
      if (!/lighter|less than planned/.test(out.why)) assert.ok(newWeight >= planned - 0.001, out.why)
      // Heavier only once every set reached the top, and then by about one step from what was lifted.
      // Weights are kept to the gram, so allow for that rounding.
      if (newWeight > Math.max(planned, lifted) + 0.001) {
        assert.match(out.why, /heavier/)
        assert.ok(newWeight - lifted <= x.step * 1.5 + 1e-9)
      }
      // Heavier only when every working set reached the top of the range, and then by one step (to the gram).
      if (/heavier/.test(out.why)) {
        assert.ok(last.sets.length >= x.sets && last.sets.every((s) => (s.reps ?? 0) >= hi), out.why)
        assert.ok(Math.abs(newWeight - lifted - x.step) < 0.001, `${lifted} -> ${newWeight}`)
      }
      // Lighter than what was lifted only when even the best set was well short of the range.
      if (newWeight < lifted - 0.001) assert.ok(Math.max(...last.sets.map((s) => s.reps ?? 0)) < x.lo - 1, out.why)
      // Under the planned weight, it only moves if this session came after Arete last set it.
      if (lifted < planned - 0.05) assert.ok(x.changedOn != null && x.sessionDay > x.changedOn)
    }),
    RUNS
  )
})

test('holds add exactly five seconds to the best hold', () => {
  fc.assert(
    fc.property(fc.integer({ min: 5, max: 300 }), fc.integer({ min: 1, max: 600 }), (planned, best) => {
      const ex: RoutineExercise = {
        title: 'Dead Hang', exercise_template_id: 'h', superset_id: null, rest_seconds: null, notes: null,
        sets: [{ type: 'normal', duration_seconds: planned }]
      }
      const out = progressExercise(ex, { date: 'd', sets: [{ kg: null, reps: null, sec: best }] }, [8, 12], 2.5)
      if (best + 5 === planned) assert.equal(out, null)
      else assert.equal(out!.sets[0].duration_seconds, best + 5)
    }),
    RUNS
  )
})

// ---- 0.30 Training history in the bridge ----

test('training history: 28 days in a row ending today, each training session in the window once, no practices', () => {
  const kinds = ['lift', 'row', 'walk', 'hike', 'piano', 'meditate'] as const
  const actArb = fc.record({ offset: fc.integer({ min: -40, max: 3 }), kind: fc.constantFrom(...kinds), minutes: fc.option(fc.integer({ min: 1, max: 200 })) })
  fc.assert(
    fc.property(fc.array(actArb, { maxLength: 40 }), (raw) => {
      const today = '2026-11-28'
      const acts: Activity[] = raw.map((r, i) => ({
        id: i, kind: r.kind, source: 'manual', externalId: null, date: addDays(today, r.offset), startedAt: null, title: null,
        durationSec: r.minutes == null ? null : r.minutes * 60, distanceM: null, detail: {}
      }))
      const t = bridgeTraining([], acts, null, [], null, today)
      assert.equal(t.days.length, TRAINING_DAYS)
      t.days.forEach((d, i) => assert.equal(d.date, addDays(today, i - TRAINING_DAYS + 1)))
      const inWindow = raw.filter((r) => r.offset <= 0 && r.offset > -TRAINING_DAYS && r.kind !== 'piano' && r.kind !== 'meditate')
      assert.equal(t.days.reduce((s, d) => s + d.sessions.length, 0), inWindow.length)
      assert.equal(t.plan.length, 7)
    }),
    RUNS
  )
})
