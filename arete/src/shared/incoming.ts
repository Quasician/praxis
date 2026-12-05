// The shape of what the syncs read from Hevy, Concept2, Garmin and Withings, checked before Arete maps or stores it.
// Each record is read on its own: one that can't be used (no id, no start time) is dropped and counted, a field of the
// wrong type reads as null, and the rest of the sync goes on. Hevy routines are the exception: Arete writes them back
// whole, so a routine that doesn't fit exactly is left alone rather than repaired.
import * as v from 'valibot'
import { finite, orNull, readList } from './validate.ts'

/** A list field whose bad items are dropped (a missing or non-list field reads as empty). */
const listOf = <S extends v.GenericSchema>(item: S) => v.pipe(v.unknown(), v.transform((x) => readList(item, x).items))
const text = v.pipe(v.string(), v.minLength(1))
const id = v.union([text, v.pipe(v.number(), v.integer())])
const ymd = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/))

export interface Read<T> {
  items: T[]
  dropped: number
}
const listIn = <S extends v.GenericSchema>(item: S, data: unknown): Read<v.InferOutput<S>> => readList(item, data)
const field = (data: unknown, key: string): unknown =>
  data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>)[key] : undefined
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)

// ---------- Hevy workouts ----------
export const HevySet = v.looseObject({ weight_kg: orNull(finite), reps: orNull(finite), duration_seconds: orNull(finite), type: orNull(v.string()) })
export const HevyExercise = v.looseObject({ title: orNull(v.string()), exercise_template_id: orNull(v.string()), sets: listOf(HevySet) })
export const HevyWorkout = v.looseObject({
  id: text,
  title: orNull(v.string()),
  start_time: text,
  end_time: orNull(v.string()),
  exercises: listOf(HevyExercise)
})

/** One page of GET /v1/workouts. */
export function readHevyPage(data: unknown): Read<v.InferOutput<typeof HevyWorkout>> & { pageCount: number } {
  return { ...listIn(HevyWorkout, field(data, 'workouts')), pageCount: num(field(data, 'page_count')) ?? 0 }
}

// ---------- Hevy routines (written back whole, so read strictly) ----------
const RoutineSet = v.looseObject({
  index: v.optional(v.number()),
  type: v.string(),
  weight_kg: v.nullish(finite),
  reps: v.nullish(finite),
  distance_meters: v.nullish(finite),
  duration_seconds: v.nullish(finite),
  custom_metric: v.nullish(finite),
  rep_range: v.nullish(v.object({ start: finite, end: finite })),
  rpe: v.nullish(finite)
})
const RoutineExercise = v.looseObject({
  index: v.optional(v.number()),
  title: v.string(),
  exercise_template_id: text,
  supersets_id: v.nullish(v.number()),
  superset_id: v.nullish(v.number()),
  rest_seconds: v.nullish(v.union([v.string(), finite])),
  notes: v.nullish(v.string()),
  sets: v.array(RoutineSet)
})
export const HevyRoutine = v.looseObject({ id: text, title: v.string(), notes: v.nullish(v.string()), exercises: v.array(RoutineExercise) })
export type HevyRoutine = v.InferOutput<typeof HevyRoutine>

/** One page of GET /v1/routines: the routines that fit exactly, and how many didn't (those are never changed). */
export function readRoutinePage(data: unknown): Read<HevyRoutine> & { pageCount: number; raw: unknown[] } {
  const all = field(data, 'routines')
  const raw = Array.isArray(all) ? all.filter((r) => v.is(HevyRoutine, r)) : []
  return { ...listIn(HevyRoutine, all), pageCount: num(field(data, 'page_count')) ?? 1, raw }
}

// ---------- Concept2 ----------
export const Concept2Result = v.looseObject({
  id,
  date: text,
  date_utc: orNull(v.string()),
  type: orNull(v.string()),
  distance: orNull(finite),
  time: orNull(finite),
  workout_type: orNull(v.string()),
  stroke_rate: orNull(finite),
  calories_total: orNull(finite),
  heart_rate: orNull(v.looseObject({ average: orNull(finite) }))
})

/** One page of the logbook's results, and the next page's address if there is one. */
export function readConcept2Page(data: unknown): Read<v.InferOutput<typeof Concept2Result>> & { next: string | null } {
  const next = field(field(field(field(data, 'meta'), 'pagination'), 'links'), 'next')
  return { ...listIn(Concept2Result, field(data, 'data')), next: typeof next === 'string' ? next : null }
}

// ---------- Garmin ----------
export const GarminActivity = v.looseObject({
  activityId: id,
  activityName: orNull(v.string()),
  startTimeLocal: text,
  startTimeGMT: orNull(v.string()),
  activityType: orNull(v.looseObject({ typeKey: orNull(v.string()) })),
  duration: orNull(finite),
  elapsedDuration: orNull(finite),
  distance: orNull(finite),
  averageHR: orNull(finite),
  calories: orNull(finite)
})
export const readGarminActivities = (data: unknown) => listIn(GarminActivity, data)

export const SleepRow = v.looseObject({
  calendarDate: ymd,
  sleepTimeSeconds: orNull(finite),
  sleepStartTimestampLocal: orNull(finite),
  sleepEndTimestampLocal: orNull(finite),
  sleepScores: orNull(v.looseObject({ overall: orNull(v.looseObject({ value: orNull(finite) })) }))
})
export const HrvRow = v.looseObject({ calendarDate: ymd, lastNightAvg: orNull(finite), weeklyAvg: orNull(finite), status: orNull(v.string()) })

/** Garmin's sleep answer is a list, or an object holding it under dailySleepSummaries. */
export const readGarminSleep = (data: unknown) => listIn(SleepRow, Array.isArray(data) ? data : field(data, 'dailySleepSummaries'))
export const readGarminHrv = (data: unknown) => listIn(HrvRow, field(data, 'hrvSummaries'))

// ---------- Withings ----------
/** Epoch seconds a Date can hold, with room to spare: 1970 to the year 5138. */
const epochSec = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1e11))
export const WithingsMeasure = v.looseObject({ value: finite, type: finite, unit: v.pipe(v.number(), v.integer(), v.minValue(-20), v.maxValue(20)) })
export const WithingsGroup = v.looseObject({
  grpid: v.fallback(v.optional(v.number()), undefined),
  date: epochSec,
  category: v.fallback(v.optional(v.number()), undefined),
  timezone: v.fallback(v.optional(v.string()), undefined),
  measures: listOf(WithingsMeasure)
})

/** The body of a getmeas answer: the measure groups, the account's zone, and where the next page starts. */
export function readWithingsMeasures(body: unknown): Read<v.InferOutput<typeof WithingsGroup>> & {
  timezone: string | undefined
  updateTime: number | null
  more: boolean
  offset: number | null
} {
  const tz = field(body, 'timezone')
  return {
    ...listIn(WithingsGroup, field(body, 'measuregrps')),
    timezone: typeof tz === 'string' ? tz : undefined,
    updateTime: num(field(body, 'updatetime')),
    more: !!field(body, 'more'),
    offset: num(field(body, 'offset'))
  }
}

/** Withings wraps every answer as { status, body }; status 0 is success. */
export const WithingsReply = v.looseObject({
  status: v.fallback(v.number(), -1),
  body: v.fallback(v.optional(v.record(v.string(), v.unknown())), undefined)
})
