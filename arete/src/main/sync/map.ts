// Turns Hevy, Concept2 and Garmin API records into Arete activities. Kept free of
// network and database code so it can be tested on sample payloads.
import type { ActivityDetail, ActivityKind, ActivitySource, LiftSummary } from '../../shared/types.ts'
import { estimateOneRepMax } from '../../shared/logic.ts'
import { toLocalDate } from '../../shared/logic.ts'

export interface ActivityRow {
  kind: ActivityKind
  source: ActivitySource
  externalId: string
  date: string
  startedAt: string | null
  title: string | null
  durationSec: number | null
  distanceM: number | null
  detail: ActivityDetail
}

// ---------- Hevy (https://api.hevyapp.com/docs) ----------

export interface HevySet {
  weight_kg?: number | null
  reps?: number | null
  duration_seconds?: number | null
  type?: string | null
}

/** Bumped when per-exercise detail gains fields, so older imports are re-read once. */
export const HEVY_DETAIL_VERSION = 3

export interface HevyWorkout {
  id: string
  title?: string | null
  start_time?: string | null
  end_time?: string | null
  exercises?: { title?: string | null; exercise_template_id?: string | null; sets?: HevySet[] | null }[] | null
}

export function mapHevyWorkout(w: HevyWorkout): ActivityRow | null {
  if (!w?.id || !w.start_time) return null
  const start = new Date(w.start_time)
  // A start no calendar day can be written for (before 1970 or past 9999) is a broken record, not a workout.
  if (isNaN(start.getTime()) || start.getFullYear() < 1970 || start.getFullYear() > 9999) return null
  const end = w.end_time ? new Date(w.end_time) : null
  const exercises = w.exercises ?? []
  let sets = 0
  let volumeKg = 0
  const lifts: LiftSummary[] = []
  for (const ex of exercises) {
    const lift: LiftSummary = {
      name: ex.title?.trim() || 'Exercise',
      templateId: ex.exercise_template_id ?? null,
      sets: 0,
      bestE1rmKg: null,
      topWeightKg: null,
      bestReps: 0,
      workSets: []
    }
    for (const s of ex.sets ?? []) {
      if (s.type === 'warmup') continue
      sets++
      lift.sets++
      const reps = s.reps ?? 0
      const weight = s.weight_kg ?? 0
      if (weight && reps) volumeKg += weight * reps
      lift.bestReps = Math.max(lift.bestReps, reps)
      lift.workSets!.push({
        kg: s.weight_kg && s.weight_kg > 0 ? Math.round(s.weight_kg * 1000) / 1000 : null,
        reps: s.reps ?? null,
        sec: s.duration_seconds && s.duration_seconds > 0 ? Math.round(s.duration_seconds) : null
      })
      if (s.duration_seconds && s.duration_seconds > 0) lift.bestSeconds = Math.max(lift.bestSeconds ?? 0, Math.round(s.duration_seconds))
      if (weight > 0) {
        lift.topWeightKg = Math.max(lift.topWeightKg ?? 0, weight)
        const e1rm = estimateOneRepMax(weight, reps)
        if (e1rm != null) lift.bestE1rmKg = Math.max(lift.bestE1rmKg ?? 0, Math.round(e1rm * 10) / 10)
      }
    }
    if (lift.sets > 0) lifts.push(lift)
  }
  return {
    kind: 'lift',
    source: 'hevy',
    externalId: w.id,
    date: toLocalDate(start),
    startedAt: start.toISOString(),
    title: w.title ?? null,
    durationSec: end && !isNaN(end.getTime()) ? Math.round((end.getTime() - start.getTime()) / 1000) : null,
    distanceM: null,
    // Absurd numbers from a broken answer can overflow; a volume that isn't a number counts as none.
    detail: { exercises: exercises.length, sets, volumeKg: Number.isFinite(volumeKg) ? Math.round(volumeKg) : 0, lifts, liftsVersion: HEVY_DETAIL_VERSION }
  }
}

// ---------- Concept2 Logbook (https://log.concept2.com/developers/documentation) ----------

export interface Concept2Result {
  id: number | string
  /** Local time of the workout, e.g. "2026-11-20 07:05:00". */
  date?: string | null
  date_utc?: string | null
  type?: string | null
  distance?: number | null
  /** Tenths of a second. */
  time?: number | null
  workout_type?: string | null
  stroke_rate?: number | null
  calories_total?: number | null
  heart_rate?: { average?: number | null } | null
}

function concept2Kind(type: string | null | undefined): ActivityKind {
  return type === 'rower' ? 'row' : 'other'
}

export function mapConcept2Result(r: Concept2Result): ActivityRow | null {
  if (r?.id == null || !r.date) return null
  // The logbook's "date" is already the rower's local time; take the calendar day as-is.
  const date = r.date.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const durationSec = r.time ? r.time / 10 : null
  const distanceM = r.distance ?? null
  const detail: ActivityDetail = {}
  if (durationSec && distanceM) detail.paceSecPer500 = durationSec / (distanceM / 500)
  if (r.heart_rate?.average) detail.avgHeartRate = r.heart_rate.average
  if (r.stroke_rate) detail.strokeRate = r.stroke_rate
  if (r.workout_type) detail.workoutType = r.workout_type
  if (r.calories_total) detail.calories = r.calories_total
  let startedAt: string | null = null
  if (r.date_utc) {
    const t = new Date(r.date_utc.replace(' ', 'T') + 'Z')
    if (!isNaN(t.getTime())) startedAt = t.toISOString()
  }
  return {
    kind: concept2Kind(r.type),
    source: 'concept2',
    externalId: String(r.id),
    date,
    startedAt,
    title: r.workout_type ? splitCamel(r.workout_type) : null,
    durationSec: durationSec ? Math.round(durationSec) : null,
    distanceM,
    detail
  }
}

function splitCamel(s: string): string {
  return s.replace(/([a-z])([A-Z])/g, '$1 $2')
}

// ---------- Garmin Connect Personal API (/activitylist-service/activities/search/activities) ----------

export interface GarminActivity {
  activityId?: number | string | null
  activityName?: string | null
  /** Local time, "yyyy-MM-dd HH:mm:ss" with no offset. */
  startTimeLocal?: string | null
  /** UTC, "yyyy-MM-dd HH:mm:ss" with no offset suffix. */
  startTimeGMT?: string | null
  activityType?: { typeKey?: string | null } | null
  /** Timer time in seconds (pauses left out). */
  duration?: number | null
  /** Start to finish in seconds, pauses included. */
  elapsedDuration?: number | null
  distance?: number | null
  averageHR?: number | null
  calories?: number | null
}

/** Shorter than this is a watch started by accident, not a session. */
export const GARMIN_MIN_SEC = 120

/** Garmin's activity type keys (and their sub-types) as Arete's kinds. */
export function garminKind(typeKey: string | null | undefined): ActivityKind {
  const k = (typeKey ?? '').toLowerCase()
  if (k.includes('walk')) return 'walk'
  if (k.includes('hik') || k === 'mountaineering') return 'hike'
  if (k.includes('rowing')) return 'row'
  if (k.includes('run')) return 'run'
  if (k.includes('strength')) return 'lift'
  if (k.includes('climb') || k.includes('boulder')) return 'climb'
  if (k === 'yoga' || k.includes('stretch') || k.includes('mobility')) return 'stretch'
  if (k.includes('meditat') || k.includes('breath')) return 'meditate'
  return 'other'
}

export function mapGarminActivity(a: GarminActivity): ActivityRow | null {
  if (a?.activityId == null || !a.startTimeLocal) return null
  // Garmin's local start time is the wall clock where you were: take the calendar day as-is.
  const date = a.startTimeLocal.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const secs = [a.duration, a.elapsedDuration].find((x): x is number => typeof x === 'number' && isFinite(x) && x > 0)
  if (secs == null || secs < GARMIN_MIN_SEC) return null
  let startedAt: string | null = null
  if (a.startTimeGMT) {
    const t = new Date(a.startTimeGMT.replace(' ', 'T') + 'Z')
    if (!isNaN(t.getTime())) startedAt = t.toISOString()
  }
  const kind = garminKind(a.activityType?.typeKey)
  const distanceM = typeof a.distance === 'number' && a.distance > 0 ? Math.round(a.distance) : null
  const detail: ActivityDetail = {}
  if (a.averageHR) detail.avgHeartRate = Math.round(a.averageHR)
  if (a.calories) detail.calories = Math.round(a.calories)
  return {
    kind,
    source: 'garmin',
    externalId: String(a.activityId),
    date,
    startedAt,
    title: a.activityName?.trim() || null,
    durationSec: Math.round(secs),
    distanceM,
    detail
  }
}

/** Hevy and Concept2 record a workout in full; the watch's copy of the same workout is left out. */
export const PRIMARY_SOURCES: readonly ActivitySource[] = ['hevy', 'concept2']

const SLACK_MS = 10 * 60_000

/**
 * True when two records of the same kind are one workout: their times overlap (give or take ten minutes), or either
 * has no start time, so all that's known is the day.
 */
export function sameSession(
  a: { kind: ActivityKind; date: string; startedAt: string | null; durationSec: number | null },
  b: { kind: ActivityKind; date: string; startedAt: string | null; durationSec: number | null }
): boolean {
  if (a.kind !== b.kind || a.date !== b.date) return false
  const as = a.startedAt ? Date.parse(a.startedAt) : NaN
  const bs = b.startedAt ? Date.parse(b.startedAt) : NaN
  if (isNaN(as) || isNaN(bs)) return true
  const ae = as + (a.durationSec ?? 0) * 1000
  const be = bs + (b.durationSec ?? 0) * 1000
  return as < be + SLACK_MS && bs < ae + SLACK_MS
}
