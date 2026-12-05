import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { addDays } from '../src/shared/logic.ts'
import type { Night } from '../src/shared/readiness.ts'
import { LIGHTEN_AFTER_NIGHTS, poorNight, recovery, recoveryCheck, type RecoveryCheck, type RecoveryLevel } from '../src/shared/recovery.ts'
import {
  DEFAULT_STEP_KG,
  HELD_STEP_UP,
  HELD_STEP_UP_RUN,
  KEPT_AFTER_POOR_NIGHT,
  LIGHTENED,
  planRoutines,
  progressExercise,
  steerByRecovery,
  type Performed,
  type Routine,
  type RoutineExercise
} from '../src/shared/progression.ts'

const TODAY = '2026-03-10'
const night = (date: string, minutes: number | null, hrvStatus: string | null = 'BALANCED'): Night => ({
  date, minutes, score: null, hrvAvg: null, hrvWeekly: null, hrvStatus
})
/** Two weeks of 7 h 30 nights before `today`, then the given nights (oldest first) ending today. */
function nightsEnding(today: string, ...last: [number | null, string?][]): Night[] {
  const out: Night[] = []
  for (let i = 14 + last.length - 1; i >= last.length; i--) out.push(night(addDays(today, -i), 450))
  last.forEach(([m, hrv], i) => out.push(night(addDays(today, -(last.length - 1 - i)), m, hrv ?? 'BALANCED')))
  return out
}

const bench: RoutineExercise = {
  title: 'Bench Press (Dumbbell)', exercise_template_id: 'b', superset_id: null, rest_seconds: 90, notes: null,
  sets: [
    { type: 'warmup', weight_kg: 20, reps: 10 },
    { type: 'normal', weight_kg: 40, reps: 10, rep_range: { start: 6, end: 10 } },
    { type: 'normal', weight_kg: 40, reps: 10, rep_range: { start: 6, end: 10 } }
  ]
}
const did = (date: string, kg: number, reps: number[]): Performed => ({ date, sets: reps.map((r) => ({ kg, reps: r, sec: null })) })
const routine: Routine = { id: 'r', title: 'Push', notes: null, exercises: [bench] }
const show = (kg: number) => `${kg} kg`
const STEP = 2.5
function plan(last: Performed, check: RecoveryCheck | null, ex: RoutineExercise = bench) {
  return planRoutines([{ ...routine, exercises: [ex] }], new Map([['b', last]]), () => [6, 10], STEP, show, new Map(), check)
}
const workWeights = (ex: RoutineExercise) => ex.sets.filter((s) => s.type !== 'warmup').map((s) => s.weight_kg)

// ---- Judging nights ----

test('no sleep for last night means no say at all', () => {
  assert.equal(recovery(nightsEnding(TODAY, [450], [null]), TODAY), null)
  assert.equal(recoveryCheck([], TODAY), null)
  assert.equal(recoveryCheck([night(TODAY, null, 'LOW')], TODAY), null)
})

test('a poor night is well short of sleep, or a bit short with HRV low; HRV low alone is not', () => {
  assert.equal(recovery(nightsEnding(TODAY, [450]), TODAY)!.level, 'ok')
  assert.equal(recovery(nightsEnding(TODAY, [450, 'LOW']), TODAY)!.level, 'ok')
  assert.equal(recovery(nightsEnding(TODAY, [360]), TODAY)!.level, 'ok') // 6 h against a usual 7 h 30: 80%, a bit short
  assert.equal(recovery(nightsEnding(TODAY, [360, 'LOW']), TODAY)!.level, 'hold')
  assert.equal(recovery(nightsEnding(TODAY, [320]), TODAY)!.level, 'hold')
  const r = recovery(nightsEnding(TODAY, [320, 'POOR']), TODAY)!
  assert.equal(r.lastNight, '5 h 20 m of sleep, HRV poor')
  assert.equal(r.since, TODAY)
})

test('a short night is judged against your own usual once there are a week of nights', () => {
  const long: Night[] = Array.from({ length: 10 }, (_, i) => night(addDays(TODAY, -10 + i), 540))
  assert.ok(poorNight([...long, night(TODAY, 390)], TODAY)) // 6 h 30 against 9 h: 72%
  assert.equal(poorNight([night(TODAY, 390)], TODAY), null) // no baseline: 6 h 30 is fine
})

test(`${LIGHTEN_AFTER_NIGHTS} poor nights in a row lighten; a missing night breaks the run`, () => {
  const r = recovery(nightsEnding(TODAY, [300], [300], [300]), TODAY)!
  assert.equal(r.level, 'lighten')
  assert.equal(r.since, addDays(TODAY, -2))
  assert.equal(recovery(nightsEnding(TODAY, [300], [null], [300], [300]), TODAY)!.level, 'hold')
  assert.equal(recovery(nightsEnding(TODAY, [300], [300], [450]), TODAY)!.level, 'ok')
})

// ---- Steering the progression ----

test('without nights, or after good ones, the progression is exactly double progression', () => {
  const last = did('2026-03-09', 40, [10, 10])
  const plain = planRoutines([routine], new Map([['b', last]]), () => [6, 10], STEP, show)
  assert.deepEqual(plan(last, null), { ...plain, held: [] })
  assert.deepEqual(plan(last, recoveryCheck(nightsEnding(TODAY, [450], [450]), TODAY)), { ...plain, held: [] })
  assert.equal(plain.changes[0].why, 'Every set reached 10: one step heavier, back to 6 reps')
})

test('after a poor night the step up waits, and the preview says what it would have been', () => {
  const out = plan(did('2026-03-09', 40, [10, 10]), recoveryCheck(nightsEnding(TODAY, [450], [320]), TODAY))
  assert.equal(out.changes.length, 0)
  assert.equal(out.routines.length, 0)
  assert.equal(out.held.length, 1)
  assert.equal(out.held[0].why, HELD_STEP_UP)
  assert.equal(out.held[0].to, '2 × 6 (6–10) @ 42.5 kg')
  // Adding a rep at the same weight still goes ahead.
  const reps = plan(did('2026-03-09', 40, [8, 8]), recoveryCheck(nightsEnding(TODAY, [450], [320]), TODAY))
  assert.equal(reps.changes[0].why, 'Same weight, aim for 9 on every set')
  assert.equal(reps.held.length, 0)
})

test("a short session after a poor night doesn't take the weight down", () => {
  // Session on the 9th, after a poor night ending the 9th; last night was fine.
  const nights = nightsEnding(TODAY, [450], [300], [450])
  const out = plan(did('2026-03-09', 40, [4, 4]), recoveryCheck(nights, TODAY))
  assert.equal(out.changes.length, 0)
  assert.equal(out.held[0].why, KEPT_AFTER_POOR_NIGHT)
  // After a good night, the same session takes it down as usual.
  const fine = plan(did('2026-03-09', 40, [4, 4]), recoveryCheck(nightsEnding(TODAY, [450], [450], [450]), TODAY))
  assert.match(fine.changes[0].why, /lighter/)
})

test('a run of poor nights sets one step under what you last lifted, keeping ramped sets apart, once per run', () => {
  const ramped: RoutineExercise = {
    ...bench,
    sets: [
      { type: 'warmup', weight_kg: 20, reps: 10 },
      { type: 'normal', weight_kg: 35, reps: 8, rep_range: { start: 6, end: 10 } },
      { type: 'normal', weight_kg: 40, reps: 8, rep_range: { start: 6, end: 10 } }
    ]
  }
  const nights = nightsEnding(TODAY, [450], [300], [300], [300])
  const last: Performed = { date: '2026-03-06', sets: [{ kg: 35, reps: 8, sec: null }, { kg: 40, reps: 7, sec: null }] }
  const out = plan(last, recoveryCheck(nights, TODAY), ramped)
  assert.equal(out.changes[0].why, LIGHTENED)
  assert.equal(out.changes[0].recovery, true)
  const next = out.routines[0].exercises[0]
  assert.deepEqual(workWeights(next), [32.5, 37.5])
  assert.deepEqual(next.sets[0], ramped.sets[0])
  assert.deepEqual(next.sets.slice(1).map((s) => s.reps), [8, 8]) // the rep target as planned
  // Planning again before you train changes nothing more.
  assert.equal(plan(last, recoveryCheck(nights, TODAY), next).changes.length, 0)
  // A session done during the run isn't lightened again: it holds instead.
  const during = plan(did('2026-03-09', 37.5, [10, 10]), recoveryCheck(nights, TODAY), next)
  assert.equal(during.changes.length, 0)
  assert.equal(during.held[0].why, HELD_STEP_UP_RUN)
})

test('lightening with a plan that has fewer sets than the routine keeps every set whole', () => {
  const nights = nightsEnding(TODAY, [450], [300], [300], [300])
  const last: Performed = { date: '2026-03-06', sets: [{ kg: 40, reps: 8, sec: null }, { kg: 40, reps: 8, sec: null }] }
  const short = { sets: bench.sets.slice(0, 2), why: 'Same weight, aim for 9 on every set' }
  const out = steerByRecovery(bench, short, last, STEP, recoveryCheck(nights, TODAY))
  assert.equal(out.next?.why, LIGHTENED)
  assert.equal(out.next?.sets.length, 3)
  for (const s of out.next?.sets ?? []) assert.equal(typeof s.type, 'string')
  assert.deepEqual(out.next?.sets[2], { ...bench.sets[2], weight_kg: 37.5 })
})

test('bodyweight and timed exercises are never steered', () => {
  const pull: RoutineExercise = { ...bench, title: 'Pull Up', sets: [{ type: 'normal', reps: 8 }] }
  const p = progressExercise(pull, { date: 'x', sets: [{ kg: null, reps: 8, sec: null }] }, [8, 12], STEP)
  const check = recoveryCheck(nightsEnding(TODAY, [300], [300], [300]), TODAY)
  assert.deepEqual(steerByRecovery(pull, p, { date: 'x', sets: [{ kg: null, reps: 8, sec: null }] }, STEP, check), { next: p, held: null })
})

// ---- Properties ----

const RUNS = { numRuns: 300 }
const LEVEL_ORDER: Record<RecoveryLevel, number> = { ok: 0, hold: 1, lighten: 2 }

const nightsArb = fc.array(
  fc.record({ minutes: fc.option(fc.integer({ min: 180, max: 600 }), { nil: null }), hrv: fc.constantFrom('BALANCED', 'UNBALANCED', 'LOW', 'POOR', null) }),
  { minLength: 1, maxLength: 20 }
)
const toNights = (xs: { minutes: number | null; hrv: string | null }[]): Night[] =>
  xs.map((x, i) => night(addDays(TODAY, -(xs.length - 1 - i)), x.minutes, x.hrv))

test('less sleep last night never makes recovery less cautious', () => {
  fc.assert(
    fc.property(nightsArb, fc.integer({ min: 1, max: 240 }), (xs, less) => {
      const nights = toNights(xs)
      const before = recovery(nights, TODAY)
      if (!before) return
      const shorter = nights.map((n) => (n.date === TODAY ? { ...n, minutes: Math.max(0, n.minutes! - less) } : n))
      assert.ok(LEVEL_ORDER[recovery(shorter, TODAY)!.level] >= LEVEL_ORDER[before.level])
    }),
    RUNS
  )
})

const steered = fc.record({
  step: fc.constantFrom(1, 2, 2.5, 5, DEFAULT_STEP_KG),
  plannedSteps: fc.integer({ min: 2, max: 60 }),
  sets: fc.integer({ min: 1, max: 5 }),
  lo: fc.integer({ min: 3, max: 10 }),
  width: fc.integer({ min: 1, max: 6 }),
  done: fc.array(fc.record({ delta: fc.constantFrom(-1, 0, 0, 0, 1), reps: fc.integer({ min: 0, max: 20 }) }), { minLength: 1, maxLength: 5 }),
  changedOn: fc.constantFrom(null, '2026-03-01', '2026-03-08'),
  sessionDay: fc.constantFrom('2026-03-02', '2026-03-07', '2026-03-09', TODAY),
  nights: nightsArb
})

function steeredCase(x: typeof steered extends fc.Arbitrary<infer T> ? T : never) {
  const current = x.plannedSteps * x.step
  const ex: RoutineExercise = {
    title: 'Bench Press', exercise_template_id: 'b', superset_id: null, rest_seconds: null, notes: null,
    sets: [{ type: 'warmup', weight_kg: current / 2, reps: 10 }, ...Array.from({ length: x.sets }, () => ({ type: 'normal', weight_kg: current, reps: x.lo }))]
  }
  const last: Performed = { date: x.sessionDay, sets: x.done.map((d) => ({ kg: current + d.delta * x.step, reps: d.reps, sec: null })) }
  const range: [number, number] = [x.lo, x.lo + x.width]
  const planned = progressExercise(ex, last, range, x.step, x.changedOn)
  const check = recoveryCheck(toNights(x.nights), TODAY)
  return { ex, last, range, planned, check, current, lifted: Math.max(...last.sets.map((s) => s.kg ?? 0)), out: steerByRecovery(ex, planned, last, x.step, check) }
}
const top = (sets: { type: string; weight_kg?: number | null }[]) => Math.max(...sets.filter((s) => s.type !== 'warmup').map((s) => s.weight_kg ?? 0))

test('recovery never sets a weight heavier than double progression or your routine would, and never touches warm-ups', () => {
  fc.assert(
    fc.property(steered, (x) => {
      const { ex, planned, check, current, lifted, out } = steeredCase(x)
      if (!check) assert.deepEqual(out, { next: planned, held: null })
      if (!out.next) return
      const w = top(out.next.sets)
      assert.ok(w <= Math.max(current, planned ? top(planned.sets) : current) + 0.001)
      if (check?.today && check.today.level !== 'ok') assert.ok(w <= Math.max(current, lifted) + 0.001, `${w} over ${current}/${lifted}`)
      assert.deepEqual(out.next.sets[0], ex.sets[0])
      for (const s of out.next.sets) assert.ok(Number.isFinite(s.weight_kg!) && s.weight_kg! > 0)
    }),
    RUNS
  )
})

test('only good nights let a step up through, and only a run of poor ones goes lighter than double progression', () => {
  fc.assert(
    fc.property(steered, (x) => {
      const { planned, check, current, lifted, out } = steeredCase(x)
      const plannedTop = planned ? top(planned.sets) : current
      const w = out.next ? top(out.next.sets) : current
      if (w < Math.min(plannedTop, current) - 0.001) {
        assert.equal(check!.today!.level, 'lighten')
        assert.equal(out.next!.why, LIGHTENED)
        // One step under what you lifted (to the step), never more.
        assert.ok(w >= Math.min(current, lifted - x.step * 1.5) - 0.001, `${w} from ${lifted}`)
      }
      if (out.held) assert.equal(out.next, null)
      if (out.held === KEPT_AFTER_POOR_NIGHT) assert.ok(check!.poorBefore(x.sessionDay))
      if (out.held === HELD_STEP_UP || out.held === HELD_STEP_UP_RUN) assert.notEqual(check!.today!.level, 'ok')
    }),
    RUNS
  )
})

test('planning again with the same nights and session changes nothing more', () => {
  fc.assert(
    fc.property(steered, (x) => {
      const { ex, last, range, out, check } = steeredCase(x)
      if (!out.next) return
      const applied = { ...ex, sets: out.next.sets }
      // Arete just set these targets today, after the session.
      const again = steerByRecovery(applied, progressExercise(applied, last, range, x.step, TODAY), last, x.step, check)
      if (!again.next) return
      assert.equal(top(again.next.sets), top(applied.sets), `${top(applied.sets)} -> ${top(again.next.sets)} (${out.next.why} / ${again.next.why})`)
    }),
    RUNS
  )
})
