import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { Store } from '../src/main/db.ts'
import { Repo } from '../src/main/repo.ts'
import { fetchActivities } from '../src/main/importers/garminApi.ts'
import { garminKind, mapConcept2Result, mapGarminActivity, mapHevyWorkout, sameSession } from '../src/main/sync/map.ts'
import { doneLevel, type Habit } from '../src/shared/habits.ts'
import { isTwoKTest, weeklyMinutes } from '../src/shared/progress.ts'

const require = createRequire(import.meta.url)
const wasm = require.resolve('sql.js/dist/sql-wasm.wasm')

async function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-garmin-'))
  const store = await Store.open(path.join(dir, 'arete.sqlite'), wasm)
  return { store, repo: new Repo(store) }
}

const walk = {
  activityId: 9001,
  activityName: 'Milpitas Walking',
  startTimeLocal: '2026-11-29 12:05:10',
  startTimeGMT: '2026-11-29 20:05:10',
  activityType: { typeKey: 'walking' },
  duration: 2531.4,
  elapsedDuration: 2702.9,
  distance: 3120.6,
  averageHR: 101.2,
  calories: 182
}

const habit = (kind: Habit['kind'], fullMinutes: number): Habit => ({
  id: kind,
  name: kind,
  kind,
  days: [0, 1, 2, 3, 4, 5, 6],
  cue: 'After lunch',
  time: null,
  fullMinutes,
  minimumMinutes: 5,
  startDate: '2026-11-01',
  active: true
})

test('a Garmin activity keeps its real (timer) length, local day and UTC start', () => {
  const row = mapGarminActivity(walk)!
  assert.equal(row.kind, 'walk')
  assert.equal(row.source, 'garmin')
  assert.equal(row.externalId, '9001')
  assert.equal(row.date, '2026-11-29')
  assert.equal(row.startedAt, '2026-11-29T20:05:10.000Z')
  assert.equal(row.durationSec, 2531)
  assert.equal(row.distanceM, 3121)
  assert.deepEqual(row.detail, { avgHeartRate: 101, calories: 182 })
  // No timer time: the elapsed time is used.
  assert.equal(mapGarminActivity({ ...walk, duration: null })!.durationSec, 2703)
})

test('Garmin activities that are not sessions are left out', () => {
  assert.equal(mapGarminActivity({ ...walk, duration: 45, elapsedDuration: 50 }), null)
  assert.equal(mapGarminActivity({ ...walk, duration: null, elapsedDuration: null }), null)
  assert.equal(mapGarminActivity({ ...walk, startTimeLocal: null }), null)
  assert.equal(mapGarminActivity({ ...walk, activityId: null }), null)
})

test('Garmin activity types map to Arete kinds', () => {
  const cases: [string, string][] = [
    ['walking', 'walk'], ['casual_walking', 'walk'], ['speed_walking', 'walk'],
    ['hiking', 'hike'], ['running', 'run'], ['treadmill_running', 'run'], ['trail_running', 'run'],
    ['indoor_rowing', 'row'], ['rowing', 'row'], ['strength_training', 'lift'],
    ['indoor_climbing', 'climb'], ['bouldering', 'climb'], ['yoga', 'stretch'], ['meditation', 'meditate'],
    ['cycling', 'other'], ['lap_swimming', 'other']
  ]
  for (const [key, kind] of cases) assert.equal(garminKind(key), kind, key)
  assert.equal(garminKind(null), 'other')
})

test('activities are read page by page for the days asked', async () => {
  const urls: string[] = []
  const page = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ ...walk, activityId: from + i }))
  const f = (async (url: string) => {
    urls.push(url)
    const start = Number(new URL(url).searchParams.get('start'))
    return new Response(JSON.stringify(start === 0 ? page(100, 0) : page(3, 100)), { status: 200 })
  }) as typeof fetch
  const list = await fetchActivities('tok', '2026-11-26', '2026-11-29', f)
  assert.equal(list.length, 103)
  assert.equal(urls.length, 2)
  const q = new URL(urls[0]).searchParams
  assert.match(urls[0], /\/activitylist-service\/activities\/search\/activities\?/)
  assert.equal(q.get('startDate'), '2026-11-26')
  assert.equal(q.get('endDate'), '2026-11-29')
  assert.equal(new URL(urls[1]).searchParams.get('start'), '100')
})

test('a synced Garmin walk replaces the planned-length check-in from a Todoist tick', async () => {
  const { store, repo } = await fresh()
  repo.addHabitCheckIn('walk', '2026-11-29', 'Daily walk', 30)
  assert.equal(repo.upsertSynced(mapGarminActivity(walk)!), true)
  const day = repo.listActivities('2026-11-29', '2026-11-29')
  assert.equal(day.length, 1)
  assert.equal(day[0].source, 'garmin')
  assert.equal(day[0].durationSec, 2531)
  // 42 real minutes of a 30-minute habit is the full version.
  assert.equal(doneLevel(habit('walk', 30), '2026-11-29', day), 'full')
  // Read again on the next sync: still one walk, not counted twice.
  assert.equal(repo.upsertSynced(mapGarminActivity(walk)!), false)
  assert.equal(repo.listActivities('2026-11-29', '2026-11-29').length, 1)
  store.close()
})

test('a row on the Concept2 and on the watch counts once, with the Concept2 numbers, whichever syncs first', async () => {
  const c2 = mapConcept2Result({ id: 77, date: '2026-11-29 07:02:00', date_utc: '2026-11-29 15:02:00', type: 'rower', distance: 8000, time: 24_600 })!
  const watch = mapGarminActivity({ ...walk, activityId: 5, activityName: 'Indoor Rowing', activityType: { typeKey: 'indoor_rowing' },
    startTimeLocal: '2026-11-29 07:01:30', startTimeGMT: '2026-11-29 15:01:30', duration: 2490, distance: 7400 })!
  const rowHabit = habit('row', 60)

  // Watch first, then Concept2.
  {
    const { store, repo } = await fresh()
    repo.addHabitCheckIn('row', '2026-11-29', 'Rowing', 60)
    repo.upsertSynced(watch)
    repo.upsertSynced(c2)
    const day = repo.listActivities('2026-11-29', '2026-11-29')
    assert.deepEqual(day.map((a) => [a.source, a.durationSec]), [['concept2', 2460]])
    assert.equal(doneLevel(rowHabit, '2026-11-29', day), 'minimum')
    // The watch's copy comes back on the next Garmin read and is left out again.
    assert.equal(repo.upsertSynced(watch), false)
    assert.equal(repo.listActivities('2026-11-29', '2026-11-29').length, 1)
    store.close()
  }
  // Concept2 first, then the watch.
  {
    const { store, repo } = await fresh()
    repo.upsertSynced(c2)
    assert.equal(repo.upsertSynced(watch), false)
    assert.deepEqual(repo.listActivities('2026-11-29', '2026-11-29').map((a) => a.source), ['concept2'])
    store.close()
  }
})

test('a Hevy workout and the watch’s strength activity count once; separate sessions both count', async () => {
  const { store, repo } = await fresh()
  const hevy = mapHevyWorkout({ id: 'h1', title: 'Lower B', start_time: '2026-11-27T18:00:00Z', end_time: '2026-11-27T18:34:50Z', exercises: [] })!
  repo.upsertSynced(hevy)
  const strength = { ...walk, activityId: 6, activityType: { typeKey: 'strength_training' }, startTimeLocal: '2026-11-27 10:01:00', startTimeGMT: '2026-11-27 18:01:00', duration: 2000 }
  assert.equal(repo.upsertSynced(mapGarminActivity(strength)!), false)
  // An evening walk the same day is its own session.
  const evening = { ...walk, activityId: 7, startTimeLocal: '2026-11-27 19:00:00', startTimeGMT: '2026-11-28 03:00:00' }
  assert.equal(repo.upsertSynced(mapGarminActivity(evening)!), true)
  const week = weeklyMinutes(repo.listActivities('2026-11-23', '2026-11-29'), {}, 1, '2026-11-29')[0]
  assert.equal(week.measured, Math.round(2090 / 60 + 2531 / 60))
  store.close()
})

test('sessions on the same day are told apart by their times', () => {
  const a = { kind: 'row' as const, date: '2026-11-29', startedAt: '2026-11-29T15:00:00Z', durationSec: 1800 }
  assert.equal(sameSession(a, { ...a, startedAt: '2026-11-29T15:05:00Z' }), true)
  assert.equal(sameSession(a, { ...a, startedAt: '2026-11-29T15:38:00Z' }), true) // within ten minutes of the end
  assert.equal(sameSession(a, { ...a, startedAt: '2026-11-30T01:00:00Z' }), false)
  assert.equal(sameSession(a, { ...a, kind: 'walk' }), false)
  assert.equal(sameSession(a, { ...a, startedAt: null }), true)
})

test('a watch row never counts as a 2,000 m test', () => {
  const row = mapGarminActivity({ ...walk, activityType: { typeKey: 'indoor_rowing' }, duration: 450, distance: 2000 })!
  assert.equal(isTwoKTest({ ...row, id: 1 }), false)
  assert.equal(isTwoKTest({ ...row, id: 1, source: 'concept2' }), true)
})

test('a Garmin sync brings in nights and activities; activities failing still keeps the sleep', async () => {
  const { syncGarmin } = await import('../src/main/garmin.ts')
  const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ exp: 4_000_000_000 })).toString('base64url')}.c2ln`
  const settings = { getSecret: (k: string) => (k === 'garmin' ? 'key' : null) } as unknown as Parameters<typeof syncGarmin>[0]
  const real = globalThis.fetch
  let activities: () => Response = () => new Response(JSON.stringify([walk]), { status: 200 })
  globalThis.fetch = (async (url: string) => {
    if (url.includes('/token')) return new Response(jwt, { status: 200 })
    if (url.includes('sleep-service')) return new Response(JSON.stringify([{ calendarDate: '2026-11-29', sleepTimeSeconds: 27_000 }]), { status: 200 })
    if (url.includes('hrv-service')) return new Response('{}', { status: 200 })
    if (url.includes('activitylist-service')) return activities()
    return new Response('', { status: 404 })
  }) as typeof fetch
  try {
    const { store, repo } = await fresh()
    const now = new Date('2026-11-29T21:00:00Z')
    assert.match(await syncGarmin(settings, repo, now), /7 h 30 m of sleep · 1 new activity$/)
    assert.equal(repo.listActivities('2026-11-29', '2026-11-29')[0].source, 'garmin')
    activities = () => new Response('', { status: 500 })
    assert.match(await syncGarmin(settings, repo, now), /of sleep · activities didn't come through this time$/)
    store.close()
  } finally {
    globalThis.fetch = real
  }
})
