// Week-to-week progression for Hevy routines, so the numbers move toward your
// goals without doing the maths. Double progression, the same rule Hevy
// Trainer uses: keep the weight and add reps until every working set reaches
// the top of the range, then add one weight step and start again at the bottom.
// Pure functions, so they can be tested.
import type { RecoveryCheck } from './recovery.ts'
import type { Activity } from './types.ts'

export interface RoutineSet {
  type: string
  weight_kg?: number | null
  reps?: number | null
  distance_meters?: number | null
  duration_seconds?: number | null
  custom_metric?: number | null
  rep_range?: { start: number; end: number } | null
}

export interface RoutineExercise {
  title: string
  exercise_template_id: string
  superset_id: number | null
  rest_seconds: number | null
  notes: string | null
  sets: RoutineSet[]
}

export interface Routine {
  id: string
  title: string
  notes: string | null
  exercises: RoutineExercise[]
}

export interface Performed {
  date: string
  sets: { kg: number | null; reps: number | null; sec: number | null }[]
}

export type RepRange = [number, number]

export interface ProgressionSettings {
  /** Write the new targets into the Hevy routines after each sync. */
  enabled: boolean
  /** One weight step in kg (both dumbbells together, as you log them). */
  stepKg: number
  /** Rep ranges by Hevy exercise template id; others use the defaults. */
  ranges: Record<string, RepRange>
  /** Let sleep and HRV hold or lighten the next targets (see recovery.ts). Missing means on. */
  recovery?: boolean
}

export const MAIN_RANGE: RepRange = [6, 10]
export const ACCESSORY_RANGE: RepRange = [8, 12]
export const LB = 0.45359237
/** 5 lb for both dumbbells together: one 2.5 lb step on each. */
export const DEFAULT_STEP_KG = 5 * LB

export interface Change {
  routineId: string
  routine: string
  exercise: string
  templateId: string
  from: string
  to: string
  why: string
  /** Set when recovery made the change (one step lighter after poor nights). */
  recovery?: boolean
}

/** The latest working sets of each exercise, by Hevy exercise template id. */
export function latestPerformance(activities: Activity[]): Map<string, Performed> {
  const out = new Map<string, Performed>()
  for (const a of [...activities].sort((x, y) => (x.startedAt ?? x.date).localeCompare(y.startedAt ?? y.date))) {
    for (const l of a.detail.lifts ?? []) {
      if (!l.templateId || !l.workSets?.length) continue
      out.set(l.templateId, { date: a.date, sets: l.workSets })
    }
  }
  return out
}

/** By exercise template id, the local day Arete last changed its targets, from the progression log. */
export function lastChanged(log: { at: string; changes: { templateId: string }[] }[], toDay: (iso: string) => string): Map<string, string> {
  const out = new Map<string, string>()
  for (const entry of log) {
    const day = toDay(entry.at)
    for (const c of entry.changes) if (!out.has(c.templateId) || day > out.get(c.templateId)!) out.set(c.templateId, day)
  }
  return out
}

function roundTo(kg: number, step: number): number {
  return Math.round(Math.round(kg / step) * step * 1000) / 1000
}

const isWork = (s: RoutineSet) => s.type !== 'warmup'

/** Warm-ups, stretching and the like are routines of drills, not lifts to progress. */
export const NOT_PROGRESSED = /warm[\s-]?up|stretch|cool[\s-]?down|mobility|foam roll/i

function describe(sets: RoutineSet[], show: (kg: number) => string): string {
  const work = sets.filter(isWork)
  const s = work[0]
  if (!s) return '–'
  const reps = s.rep_range ? `${s.reps ?? s.rep_range.start} (${s.rep_range.start}–${s.rep_range.end})` : s.reps != null ? String(s.reps) : null
  if (s.duration_seconds) return `${work.length} × ${s.duration_seconds} s`
  if (s.weight_kg) {
    const weights = [...new Set(work.map((w) => show(w.weight_kg ?? 0)))]
    return `${work.length} × ${reps ?? '?'} @ ${weights.join(' / ')}`
  }
  return `${work.length} × ${reps ?? '?'}`
}

/**
 * Next targets for one exercise from its latest session. Returns the new sets
 * and why, or null to leave it as it is.
 */
export function progressExercise(
  ex: RoutineExercise,
  last: Performed | null,
  range: RepRange,
  stepKg: number,
  /** The day Arete last changed this exercise's targets (YYYY-MM-DD), or null if it never has. */
  changedOn: string | null = null
): { sets: RoutineSet[]; why: string } | null {
  if (!last || NOT_PROGRESSED.test(ex.title)) return null
  const work = ex.sets.filter(isWork)
  if (!work.length) return null
  const [lo, hi] = range
  const done = last.sets
  const planned = Math.max(0, ...work.map((s) => s.weight_kg ?? 0))
  const lifted = Math.max(0, ...done.map((s) => s.kg ?? 0))
  let next: (s: RoutineSet) => RoutineSet
  let why: string

  if (planned > 0 || lifted > 0) {
    // Every working set counts, so ramped sets (lighter first) move together.
    const reps = done.filter((s) => (s.kg ?? 0) > 0).map((s) => s.reps ?? 0)
    const fewest = Math.min(...reps)
    const topped = fewest >= hi && reps.length >= work.length
    if (planned > 0 && lifted < planned - 0.05) {
      // Under the planned weight. Usually the latest session is the one that earned the step up, and the heavier
      // weight hasn't been tried yet: leave it. But a session after Arete set this weight, done lighter and not at
      // the top of the range, means the weight was too heavy for now: follow it down rather than stay stuck.
      // A weight you set yourself in Hevy (no change by Arete on record) is left alone.
      const triedSince = changedOn != null && last.date > changedOn
      if (topped || !triedSince) return null
    }
    let weight = lifted
    let target: number
    if (topped) {
      weight = roundTo(lifted + stepKg, stepKg)
      target = lo
      why = `Every set reached ${hi}: one step heavier, back to ${lo} reps`
    } else if (Math.max(...reps) < lo - 1) {
      weight = roundTo(Math.max(stepKg, lifted - stepKg), stepKg)
      target = lo
      why = `Under ${lo} reps last time: one step lighter to build back up`
    } else {
      target = Math.min(hi, Math.max(lo, fewest + 1))
      why =
        planned > 0 && lifted < planned - 0.05
          ? `Lifted less than planned last time: stay at that weight, aim for ${target} on every set`
          : `Same weight, aim for ${target} on every set`
    }
    // Ramped sets (e.g. 100 then 120) keep their spacing: every working set moves by the same amount.
    const shift = planned > 0 ? weight - planned : 0
    next = (s) =>
      isWork(s)
        ? {
            ...s,
            weight_kg: planned > 0 && s.weight_kg ? Math.round((s.weight_kg + shift) * 1000) / 1000 : weight,
            reps: target,
            rep_range: { start: lo, end: hi }
          }
        : s
  } else if (done.some((s) => s.sec) || work.some((s) => s.duration_seconds)) {
    // Only straight holds (every set the same length) move on; mixed lengths are drills.
    if (new Set(work.map((s) => s.duration_seconds ?? 0)).size > 1) return null
    const best = Math.max(0, ...done.map((s) => s.sec ?? 0))
    if (!best) return null
    const target = best + 5
    next = (s) => (isWork(s) ? { ...s, duration_seconds: target } : s)
    why = `Held ${best} s: aim for ${target} s`
  } else {
    const reps = done.map((s) => s.reps ?? 0).filter((r) => r > 0)
    if (!reps.length) return null
    const target = Math.min(30, Math.min(...reps) + 1)
    next = (s) => (isWork(s) ? { ...s, reps: target, rep_range: null } : s)
    why = `Fewest reps last time was ${Math.min(...reps)}: aim for ${target} on every set`
  }

  const sets = ex.sets.map(next)
  const same = JSON.stringify(sets.filter(isWork)) === JSON.stringify(work)
  return same ? null : { sets, why }
}

const topWeight = (sets: RoutineSet[]) => Math.max(0, ...sets.filter(isWork).map((s) => s.weight_kg ?? 0))

export const HELD_STEP_UP = 'After a poor night: the step up waits for a better one'
export const HELD_STEP_UP_RUN = 'Poor nights in a row: the step up waits until you\'ve slept'
export const KEPT_AFTER_POOR_NIGHT = 'Short of your reps after a poor night: keeping the weight rather than dropping it'
export const LIGHTENED = 'Poor nights in a row: one step under what you last lifted, until you\'ve slept'

/**
 * Recovery's say over one exercise's next targets, given what double progression alone would do (`plan`, null for no
 * change). Only weighted lifts are steered, and only by what this morning's recovery and the night before the latest
 * session say:
 * - a run of poor nights: one step under what you last lifted (once per run: a session done during the run isn't
 *   lightened again);
 * - after a poor night: no step up beyond what you've already lifted;
 * - a session after a poor night that would take the weight down: the weight stays.
 * Returns the targets to write (null for none) and, when recovery stopped a change, why.
 */
export function steerByRecovery(
  ex: RoutineExercise,
  plan: { sets: RoutineSet[]; why: string } | null,
  last: Performed | null,
  stepKg: number,
  check: RecoveryCheck | null
): { next: { sets: RoutineSet[]; why: string; recovery?: boolean } | null; held: string | null } {
  const asPlanned = { next: plan, held: null }
  if (!check || !last || NOT_PROGRESSED.test(ex.title)) return asPlanned
  const current = topWeight(ex.sets)
  const lifted = Math.max(0, ...last.sets.map((s) => s.kg ?? 0))
  if (current <= 0 || lifted <= 0) return asPlanned
  const planned = plan ? topWeight(plan.sets) : current
  const r = check.today
  const sessionInRun = r?.since != null && last.date >= r.since

  if (r?.level === 'lighten' && !sessionInRun) {
    const weight = Math.min(planned, roundTo(Math.max(stepKg, lifted - stepKg), stepKg))
    if (weight < current - 0.001) {
      // Reps as planned, unless the plan was a step up (its reps restart at the bottom of the range for the heavier weight).
      const reps = plan && planned <= current + 0.001 ? plan.sets : ex.sets
      const shift = weight - current
      // A plan with fewer sets than the routine keeps the routine's own set for the rest (it used to leave a hole).
      const sets = ex.sets.map((s, i) =>
        isWork(s) && s.weight_kg
          ? { ...(reps[i] ?? s), weight_kg: Math.round(Math.max(Math.min(s.weight_kg, stepKg), s.weight_kg + shift) * 1000) / 1000 }
          : reps[i] ?? s
      )
      return { next: { sets, why: LIGHTENED, recovery: true }, held: null }
    }
    // Already at or under that (lightened on an earlier sync, or set lower yourself): stay until the run ends.
    if (planned > current + 0.001) return { next: null, held: HELD_STEP_UP_RUN }
  }
  if (r && r.level !== 'ok' && planned > Math.max(current, lifted) + 0.001) {
    return { next: null, held: r.level === 'lighten' || r.poorRun > 1 ? HELD_STEP_UP_RUN : HELD_STEP_UP }
  }
  if (planned < current - 0.001 && check.poorBefore(last.date)) return { next: null, held: KEPT_AFTER_POOR_NIGHT }
  return asPlanned
}

/**
 * New versions of the routines that change, a plain list of what changed, and what recovery held back (with what
 * the target would have been).
 */
export function planRoutines(
  routines: Routine[],
  performance: Map<string, Performed>,
  rangeFor: (ex: RoutineExercise) => RepRange,
  stepKg: number,
  show: (kg: number) => string,
  /** By exercise template id: the day Arete last changed its targets. */
  changedOn: Map<string, string> = new Map(),
  /** Sleep and HRV, from recoveryCheck(); null leaves the progression exactly as double progression has it. */
  recovery: RecoveryCheck | null = null
): { routines: Routine[]; changes: Change[]; held: Change[] } {
  const changed: Routine[] = []
  const changes: Change[] = []
  const held: Change[] = []
  for (const r of routines) {
    let touched = false
    const exercises = r.exercises.map((ex) => {
      const last = performance.get(ex.exercise_template_id) ?? null
      const plan = progressExercise(ex, last, rangeFor(ex), stepKg, changedOn.get(ex.exercise_template_id) ?? null)
      const { next, held: heldWhy } = steerByRecovery(ex, plan, last, stepKg, recovery)
      const about = { routineId: r.id, routine: r.title, exercise: ex.title, templateId: ex.exercise_template_id, from: describe(ex.sets, show) }
      if (heldWhy && plan) held.push({ ...about, to: describe(plan.sets, show), why: heldWhy, recovery: true })
      if (!next) return ex
      const work = ex.sets.filter(isWork)
      if (JSON.stringify(next.sets.filter(isWork)) === JSON.stringify(work)) return ex
      touched = true
      changes.push({ ...about, to: describe(next.sets, show), why: next.why, ...(next.recovery ? { recovery: true } : {}) })
      return { ...ex, sets: next.sets }
    })
    if (touched) changed.push({ ...r, exercises })
  }
  return { routines: changed, changes, held }
}

/**
 * Sessions until a goal's estimated one-rep max is reached if each session
 * adds a rep (and a step at the top of the range). Null if not within a year.
 */
export function sessionsToTarget(weightKg: number, reps: number, targetKg: number, range: RepRange, stepKg: number): number | null {
  const e1rm = (w: number, r: number) => w * (1 + r / 30)
  let w = weightKg
  let r = reps
  for (let n = 0; n <= 52; n++) {
    if (e1rm(w, r) >= targetKg - 0.05) return n
    if (r >= range[1]) {
      w = roundTo(w + stepKg, stepKg)
      r = range[0]
    } else r++
  }
  return null
}
