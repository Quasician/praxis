import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays } from '../src/shared/logic.ts'
import { exchangeKey, fetchNights, GarminError, mapNights } from '../src/main/importers/garminApi.ts'
import { hardDay, readiness, type Night } from '../src/shared/readiness.ts'
import type { Activity } from '../src/shared/types.ts'

const jwt = (exp: number) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.c2ln`
const reply = (status: number, body: string) => new Response(body, { status })

test('the key is swapped for a token (plain text or wrapped), and a turned-down key says so', async () => {
  const seen: { url: string; auth: string }[] = []
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, auth: String((init.headers as Record<string, string>)['Authorization']) })
    return reply(200, jwt(2_000_000_000))
  }) as typeof fetch
  const t = await exchangeKey('my-key', f)
  assert.equal(t.until, 2_000_000_000_000)
  assert.match(seen[0].url, /personal\.connectapi\.garmin\.com\/personalapitoken-service\/personal-api\/personal-api-key\/token$/)
  assert.equal(seen[0].auth, 'ApiKey my-key')
  const wrapped = await exchangeKey('k', (async () => reply(200, JSON.stringify({ access_token: jwt(1) }))) as typeof fetch)
  assert.equal(wrapped.until, 1000)
  await assert.rejects(exchangeKey('old', (async () => reply(401, 'no')) as typeof fetch), (e) => e instanceof GarminError && /expired or been deleted/.test(e.message))
  await assert.rejects(exchangeKey('k', (async () => reply(200, '<html>')) as typeof fetch), /wasn't a token/)
})

test('nights join sleep and HRV by morning; HRV missing on the account still lets sleep in', async () => {
  const sleep = [
    // 10:42 pm to 6:02 am local, sent as local clock time in UTC milliseconds.
    { calendarDate: '2026-11-27', sleepTimeSeconds: 26_400, sleepScores: { overall: { value: 81 } }, sleepStartTimestampLocal: Date.UTC(2026, 10, 26, 22, 42), sleepEndTimestampLocal: Date.UTC(2026, 10, 27, 6, 2) },
    { calendarDate: '2026-11-28', sleepTimeSeconds: 22_200, sleepScores: { overall: { value: 62 } } },
    { calendarDate: '2026-11-20', sleepTimeSeconds: 1 } // outside the range asked for
  ]
  const hrv = { hrvSummaries: [{ calendarDate: '2026-11-28', lastNightAvg: 41, weeklyAvg: 50, status: 'low' }] }
  const urls: string[] = []
  const f = (async (url: string) => {
    urls.push(url)
    return url.includes('sleep-service') ? reply(200, JSON.stringify(sleep)) : reply(200, JSON.stringify(hrv))
  }) as typeof fetch
  const nights = await fetchNights('tok', '2026-11-26', '2026-11-28', f)
  assert.ok(urls[0].endsWith('/sleep-service/sleep/dailySleepSummariesByDate?startDate=2026-11-26&endDate=2026-11-28'))
  assert.ok(urls[1].endsWith('/hrv-service/hrv/daily/2026-11-26/2026-11-28'))
  assert.deepEqual(nights, [
    { date: '2026-11-27', minutes: 440, score: 81, hrvAvg: null, hrvWeekly: null, hrvStatus: null, start: '22:42', end: '06:02' },
    { date: '2026-11-28', minutes: 370, score: 62, hrvAvg: 41, hrvWeekly: 50, hrvStatus: 'LOW', start: null, end: null }
  ])
  const noHrv = (async (url: string) => (url.includes('sleep-service') ? reply(200, JSON.stringify({ dailySleepSummaries: sleep })) : reply(404, ''))) as typeof fetch
  assert.equal((await fetchNights('tok', '2026-11-26', '2026-11-28', noHrv)).length, 2)
  const signedOut = (async () => reply(401, '')) as typeof fetch
  await assert.rejects(fetchNights('tok', '2026-11-26', '2026-11-28', signedOut), (e) => e instanceof GarminError && e.status === 401)
  assert.deepEqual(mapNights([{ calendarDate: '2026-11-28', sleepTimeSeconds: 0 }], [], '2026-11-28', '2026-11-28'), [], 'a night with nothing in it is left out')
})

let id = 1
const act = (date: string, kind: Activity['kind'], minutes: number, extra: Partial<Activity> = {}): Activity =>
  ({ id: id++, kind, source: 'hevy', externalId: null, date, startedAt: null, title: null, durationSec: minutes * 60, distanceM: null, detail: {}, ...extra })
const TODAY = '2026-11-28'
const usual = (minutes: number, count = 14): Night[] =>
  Array.from({ length: count }, (_, i) => ({ date: addDays(TODAY, -(i + 1)), minutes, score: null, hrvAvg: null, hrvWeekly: null, hrvStatus: 'BALANCED' }))
const lastNight = (minutes: number, hrvStatus: string | null = 'BALANCED'): Night => ({ date: TODAY, minutes, score: null, hrvAvg: null, hrvWeekly: null, hrvStatus })

test('hard days: lower body, intervals, a hike, or two hours of training', () => {
  assert.equal(hardDay([act('2026-11-27', 'lift', 60, { title: 'Lower A' })], '2026-11-27'), 'a lower-body day yesterday')
  assert.equal(hardDay([act('2026-11-27', 'lift', 60, { title: 'Upper A' })], '2026-11-27'), null)
  assert.equal(hardDay([act('2026-11-27', 'row', 30, { title: 'HIIT 8x1' })], '2026-11-27'), 'intervals yesterday')
  assert.equal(hardDay([act('2026-11-27', 'hike', 180)], '2026-11-27'), 'a hike yesterday')
  assert.equal(hardDay([act('2026-11-27', 'climb', 80), act('2026-11-27', 'row', 45)], '2026-11-27'), '2.1 hours of training yesterday')
})

test('readiness: a normal night is Full; short sleep with a hard day, or very short sleep, is Low', () => {
  const ok = readiness([...usual(450), lastNight(440)], [], TODAY)
  assert.equal(ok.suggest, 'full')
  assert.equal(ok.why, 'Full: 7 h 20 m of sleep (you usually get 7 h 30 m) · HRV balanced.')

  const shortAndHard = readiness([...usual(450), lastNight(380)], [act('2026-11-27', 'lift', 60, { title: 'Lower B' })], TODAY)
  assert.equal(shortAndHard.suggest, 'low')
  assert.equal(shortAndHard.why, 'Low: 6 h 20 m of sleep (you usually get 7 h 30 m) · HRV balanced · a lower-body day yesterday.')

  assert.equal(readiness([...usual(450), lastNight(320)], [], TODAY).suggest, 'low', 'under 5 h 30 m on its own')
  assert.equal(readiness([...usual(450), lastNight(390, 'LOW')], [], TODAY).suggest, 'low', 'a bit short, and HRV low')
  assert.equal(readiness([...usual(450), lastNight(440, 'LOW')], [], TODAY).suggest, 'full', 'HRV low alone stays Full')
})

test('readiness: no baseline until a week of nights; no sleep yet goes by training alone', () => {
  const early = readiness([...usual(450, 3), lastNight(400)], [], TODAY)
  assert.equal(early.usualMinutes, null)
  assert.equal(early.why, 'Full: 6 h 40 m of sleep · HRV balanced.')
  const none = readiness(usual(450), [act('2026-11-27', 'hike', 200)], TODAY)
  assert.equal(none.hasSleep, false)
  assert.equal(none.suggest, 'full')
  assert.equal(none.why, 'Full: no sleep from your watch yet, so this goes by training alone · a hike yesterday.')
})

import { recentSleep, weeklySleep } from '../src/shared/sleep.ts'

test('weekly sleep: averages per Monday-to-Sunday week, the current week marked as not over', () => {
  const n = (date: string, minutes: number | null, score: number | null, hrvAvg: number | null, hrvStatus: string | null = null): Night => ({ date, minutes, score, hrvAvg, hrvWeekly: null, hrvStatus })
  const nights = [
    n('2026-11-17', 420, 70, 50), n('2026-11-18', 480, 80, 54, 'LOW'), // week of Nov 16
    n('2026-11-23', 400, 60, 40, 'POOR'), n('2026-11-24', null, null, 46), n('2026-11-25', 440, 82, null), // week of Nov 23
    n('2026-11-26', 450, 75, 52) // still the week of Nov 23 (today is Wed Nov 26)
  ]
  const w = weeklySleep(nights, 3, '2026-11-26')
  assert.deepEqual(w.map((x) => x.weekStart), ['2026-11-09', '2026-11-16', '2026-11-23'])
  assert.deepEqual(w[0], { weekStart: '2026-11-09', nights: 0, avgMinutes: null, minMinutes: null, maxMinutes: null, avgScore: null, avgHrv: null, lowHrvNights: 0, partial: false })
  assert.deepEqual(w[1], { weekStart: '2026-11-16', nights: 2, avgMinutes: 450, minMinutes: 420, maxMinutes: 480, avgScore: 75, avgHrv: 52, lowHrvNights: 1, partial: false })
  assert.equal(w[2].nights, 3)
  assert.equal(w[2].avgMinutes, 430)
  assert.equal(w[2].avgHrv, 46)
  assert.equal(w[2].lowHrvNights, 1)
  assert.equal(w[2].partial, true)
  assert.deepEqual(recentSleep(nights, '2026-11-26'), { nights: 2, avgMinutes: 450, avgScore: 75, avgHrv: 52 }, 'the last four full weeks only')
})

import { sleepTrend } from '../src/shared/sleep.ts'

test('sleep trend: a 7-night average once three nights are in, gaps allowed', () => {
  const n = (date: string, minutes: number | null): Night => ({ date, minutes, score: null, hrvAvg: null, hrvWeekly: null, hrvStatus: null })
  const nights = [n('2026-11-20', 400), n('2026-11-21', 460), n('2026-11-22', null), n('2026-11-23', 430), n('2026-11-28', 300)]
  // Nov 20 and 21: too few nights yet. Nov 23: Nov 20, 21 and 23. Nov 28: only Nov 23 and 28 fall in its 7 days.
  assert.deepEqual(sleepTrend(nights), [{ date: '2026-11-23', minutes: 430 }])
  assert.deepEqual(sleepTrend([...nights, n('2026-11-26', 420)]).at(-1), { date: '2026-11-28', minutes: 383 })
})
