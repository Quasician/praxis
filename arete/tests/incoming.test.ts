// What the syncs read from Hevy, Concept2, Garmin and Withings is checked before it is mapped or stored: a record that
// can't be used is skipped and counted, and nothing a service sends can crash a sync. Examples first, then fuzzing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import {
  readConcept2Page,
  readGarminActivities,
  readGarminHrv,
  readGarminSleep,
  readHevyPage,
  readRoutinePage,
  readWithingsMeasures
} from '../src/shared/incoming.ts'
import { mapConcept2Result, mapGarminActivity, mapHevyWorkout } from '../src/main/sync/map.ts'
import { mapNights } from '../src/main/importers/garminApi.ts'
import { weightsFromGroups } from '../src/main/importers/withingsApi.ts'

const workout = { id: 'w1', title: 'Push', start_time: '2026-11-20T07:00:00Z', end_time: '2026-11-20T08:00:00Z', exercises: [{ title: 'Bench', exercise_template_id: 'T1', sets: [{ type: 'normal', weight_kg: 60, reps: 8 }] }] }

test('Hevy: a good workout is read as it was; a broken one is skipped, not the whole page', () => {
  const r = readHevyPage({ page: 1, page_count: 3, workouts: [workout, { id: 'w2' }, { title: 5 }, 'x', { ...workout, id: 'w3', exercises: 'none', title: 7 }] })
  assert.equal(r.pageCount, 3)
  assert.equal(r.dropped, 3)
  assert.deepEqual(r.items.map((w) => w.id), ['w1', 'w3'])
  assert.deepEqual(r.items[1].exercises, [], 'exercises that are not a list read as none')
  assert.equal(r.items[1].title, null, 'a title that is not text reads as none')
  assert.equal(mapHevyWorkout(r.items[0])?.detail.sets, 1)
})

test('Hevy: a set with a weight that is not a number keeps its reps and loses only the weight', () => {
  const r = readHevyPage({ workouts: [{ ...workout, exercises: [{ title: 'Row', sets: [{ weight_kg: '60kg', reps: 10 }, null, 4] }] }] })
  assert.deepEqual(r.items[0].exercises[0].sets, [{ weight_kg: null, reps: 10, duration_seconds: null, type: null }])
})

test('Hevy routines are written back whole, so one that does not fit exactly is left alone', () => {
  const good = { id: 'r1', title: 'A', notes: null, exercises: [{ index: 0, title: 'Squat', exercise_template_id: 'T', rest_seconds: '90', sets: [{ index: 0, type: 'normal', weight_kg: 100, reps: 5 }] }] }
  const bad = { ...good, id: 'r2', exercises: [{ ...good.exercises[0], sets: [{ type: 'normal', weight_kg: '100' }] }] }
  const r = readRoutinePage({ page_count: 1, routines: [good, bad] })
  assert.deepEqual(r.items.map((x) => x.id), ['r1'])
  assert.deepEqual(r.raw, [good], 'only the routines read are backed up and offered for changes')
  assert.equal(r.dropped, 1)
})

test('Concept2, Garmin and Withings skip what they cannot use and keep the rest', () => {
  const c2 = readConcept2Page({ data: [{ id: 1, date: '2026-11-20 07:05:00', distance: 5000, time: 12000 }, { date: 'x' }], meta: { pagination: { links: { next: 'https://log.concept2.com/next' } } } })
  assert.equal(c2.items.length, 1)
  assert.equal(c2.next, 'https://log.concept2.com/next')
  assert.equal(readConcept2Page(null).items.length, 0)

  const g = readGarminActivities([{ activityId: 1, startTimeLocal: '2026-11-20 07:00:00', duration: 1800, averageHR: 'high' }, { activityName: 'no id' }])
  assert.equal(g.items.length, 1)
  assert.equal(g.items[0].averageHR, null)
  assert.equal(readGarminSleep({ dailySleepSummaries: [{ calendarDate: '2026-11-20', sleepTimeSeconds: 27000 }, { calendarDate: 'yesterday' }] }).items.length, 1)
  assert.equal(readGarminHrv({ hrvSummaries: 'none' }).items.length, 0)

  const w = readWithingsMeasures({ measuregrps: [{ date: 1764000000, category: 1, measures: [{ value: 80000, type: 1, unit: -3 }] }, { date: 1e20, measures: [] }, { date: 1764000000, measures: [{ value: 'heavy', type: 1, unit: -3 }] }], more: 1, offset: 20, timezone: 'Europe/Paris' })
  assert.equal(w.items.length, 2)
  assert.equal(w.dropped, 1, 'a date no clock can show is skipped')
  assert.deepEqual(w.items[1].measures, [], 'a measure without a number is dropped')
  assert.deepEqual([w.more, w.offset, w.timezone], [true, 20, 'Europe/Paris'])
  assert.equal(weightsFromGroups(w.items, w.timezone)[0].kg, 80)
})

// ---------- fuzzing ----------
const json = fc.jsonValue({ maxDepth: 5 })
/** Near-valid records: the right keys with random values, so fuzzing gets past the first check. */
const shaped = <K extends string>(keys: readonly K[]) => fc.dictionary(fc.constantFrom(...keys), json, { maxKeys: keys.length })
const hevyWorkout = fc.record({
  id: fc.oneof(fc.string(), json),
  start_time: fc.oneof(fc.date({ noInvalidDate: true }).map((d) => d.toISOString()), fc.string(), json),
  end_time: fc.oneof(fc.date({ noInvalidDate: true }).map((d) => d.toISOString()), json),
  title: json,
  exercises: fc.oneof(json, fc.array(fc.record({ title: json, sets: fc.oneof(json, fc.array(shaped(['weight_kg', 'reps', 'duration_seconds', 'type'] as const))) }, { requiredKeys: [] })))
}, { requiredKeys: [] })
const PROPS = { numRuns: 400 }

test('property: any Hevy page reads and maps without throwing, and every row is well-formed', () => {
  fc.assert(fc.property(fc.oneof(json, fc.record({ page_count: json, workouts: fc.array(fc.oneof(hevyWorkout, json), { maxLength: 6 }) })), (page) => {
    const r = readHevyPage(page)
    for (const w of r.items) {
      const row = mapHevyWorkout(w)
      if (!row) continue
      assert.match(row.date, /^\d{4}-\d{2}-\d{2}$/)
      assert.ok(Number.isFinite(row.detail.sets) && Number.isFinite(row.detail.volumeKg))
    }
    assert.ok(Number.isFinite(r.pageCount))
  }), PROPS)
})

test('property: any Concept2 or Garmin answer reads and maps without throwing', () => {
  const c2 = shaped(['id', 'date', 'date_utc', 'type', 'distance', 'time', 'workout_type', 'stroke_rate', 'calories_total', 'heart_rate'] as const)
  const ga = shaped(['activityId', 'activityName', 'startTimeLocal', 'startTimeGMT', 'activityType', 'duration', 'elapsedDuration', 'distance', 'averageHR', 'calories'] as const)
  const night = shaped(['calendarDate', 'sleepTimeSeconds', 'sleepStartTimestampLocal', 'sleepEndTimestampLocal', 'sleepScores'] as const)
  const hrv = shaped(['calendarDate', 'lastNightAvg', 'weeklyAvg', 'status'] as const)
  fc.assert(fc.property(fc.oneof(json, fc.record({ data: fc.array(fc.oneof(c2, json)) })), fc.oneof(json, fc.array(fc.oneof(ga, json))), fc.oneof(json, fc.array(night)), fc.oneof(json, fc.record({ hrvSummaries: fc.array(hrv) })), (a, b, c, d) => {
    for (const r of readConcept2Page(a).items) mapConcept2Result(r)
    for (const r of readGarminActivities(b).items) {
      const row = mapGarminActivity(r)
      if (row) assert.ok(row.durationSec! > 0 && row.externalId.length > 0)
    }
    const nights = mapNights(readGarminSleep(c).items, readGarminHrv(d).items, '2000-01-01', '2100-01-01')
    for (const n of nights) assert.match(n.date, /^\d{4}-\d{2}-\d{2}$/)
  }), PROPS)
})

test('property: any Withings answer reads into weigh-ins without throwing, each a sane weight on a real date', () => {
  const measure = fc.record({ value: fc.oneof(fc.integer({ min: -1e9, max: 1e9 }), json), type: fc.oneof(fc.constantFrom(1, 6, 8), json), unit: fc.oneof(fc.integer({ min: -30, max: 30 }), json) }, { requiredKeys: [] })
  const group = fc.record({ date: fc.oneof(fc.integer({ min: -1e12, max: 1e12 }), fc.double(), json), category: fc.oneof(fc.constant(1), json), timezone: fc.oneof(fc.constantFrom('Europe/Paris', 'Not/AZone', ''), json), measures: fc.oneof(json, fc.array(measure)) }, { requiredKeys: [] })
  fc.assert(fc.property(fc.oneof(json, fc.record({ measuregrps: fc.oneof(json, fc.array(fc.oneof(group, json))), timezone: json, more: json, offset: json })), (body) => {
    const r = readWithingsMeasures(body)
    for (const w of weightsFromGroups(r.items, r.timezone)) {
      assert.ok(w.kg >= 20 && w.kg <= 400)
      assert.match(w.date, /^\d{4}-\d{2}-\d{2}$/)
    }
  }), PROPS)
})

test('property: a routine page reads without throwing, and only exact routines come through', () => {
  fc.assert(fc.property(fc.oneof(json, fc.record({ routines: fc.array(json) })), (page) => {
    const r = readRoutinePage(page)
    assert.equal(r.items.length, r.raw.length)
  }), PROPS)
})

test('a Hevy set with absurd numbers counts no volume rather than an infinite one', () => {
  const row = mapHevyWorkout({ id: 'x', start_time: '2026-12-01T10:00:00Z', exercises: [{ sets: [{ reps: -32689.65, weight_kg: -5.5e303 }] }] } as Parameters<typeof mapHevyWorkout>[0])
  assert.equal(row?.detail.volumeKg, 0)
})
