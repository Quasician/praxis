import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  REDIRECT_URI,
  WithingsError,
  authorizeUrl,
  exchangeCode,
  fetchWeights,
  localTime,
  needsRefresh,
  refreshToken,
  weightsFromGroups,
  type MeasureGroup
} from '../src/main/importers/withingsApi.ts'
import { parseWeightCsv } from '../src/main/importers/withings.ts'

// 2026-11-26 07:02:11 in Los Angeles (PST, UTC-8) = 15:02:11 UTC.
const T = Date.UTC(2026, 10, 26, 15, 2, 11) / 1000

test('sign-in link asks only for measurements and returns to the registered callback page', () => {
  const u = new URL(authorizeUrl('abc', 'xyz'))
  assert.equal(u.origin + u.pathname, 'https://account.withings.com/oauth2_user/authorize2')
  assert.equal(u.searchParams.get('scope'), 'user.metrics')
  assert.equal(u.searchParams.get('redirect_uri'), REDIRECT_URI)
  assert.equal(u.searchParams.get('state'), 'xyz')
})

test('times are local to the reading, in the export’s form, so synced and exported weigh-ins match', () => {
  assert.deepEqual(localTime(T, 'America/Los_Angeles'), { date: '2026-11-26', measuredAt: '2026-11-26T07:02:11' })
  // The same moment as the export's Date column: the two are recognised as one weigh-in.
  const exported = parseWeightCsv('Date,"Weight (kg)"\n"2026-11-26 07:02:11",81.65')[0]
  const synced = weightsFromGroups([{ date: T, category: 1, timezone: 'America/Los_Angeles', measures: [{ type: 1, value: 81650, unit: -3 }] }])[0]
  assert.equal(synced.measuredAt, exported.measuredAt)
  assert.equal(synced.kg, exported.kg)
})

test('weigh-ins: weight in kg from value × 10^unit, body fat % from the ratio or the fat mass, goals skipped', () => {
  const groups: MeasureGroup[] = [
    { date: T, category: 1, timezone: 'America/Los_Angeles', measures: [{ type: 1, value: 81650, unit: -3 }, { type: 6, value: 2001, unit: -2 }] },
    { date: T + 43200, category: 1, timezone: 'America/Los_Angeles', measures: [{ type: 1, value: 8200, unit: -2 }, { type: 8, value: 1640, unit: -2 }] },
    { date: T + 60, category: 2, measures: [{ type: 1, value: 75000, unit: -3 }] },          // a goal, not a weigh-in
    { date: T + 120, category: 1, measures: [{ type: 11, value: 62, unit: 0 }] }              // heart rate only
  ]
  const rows = weightsFromGroups(groups)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], { date: '2026-11-26', measuredAt: '2026-11-26T07:02:11', kg: 81.65, fatPct: 20 })
  assert.equal(rows[1].kg, 82)
  assert.equal(rows[1].fatPct, 20)
  assert.equal(rows[1].measuredAt, '2026-11-26T19:02:11')
})

type Call = { url: string; form: URLSearchParams; auth: string | null }
function fakeFetch(answers: unknown[], calls: Call[] = []) {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, form: new URLSearchParams(String(init.body)), auth: (init.headers as Record<string, string>).authorization ?? null })
    const next = answers.shift()
    return { ok: true, status: 200, json: async () => next } as Response
  }) as unknown as typeof fetch
}

test('getmeas: everything since lastupdate, page by page, and the next lastupdate', async () => {
  const calls: Call[] = []
  const f = fakeFetch(
    [
      { status: 0, body: { updatetime: 1800000000, timezone: 'America/Los_Angeles', more: 1, offset: 1, measuregrps: [{ date: T, category: 1, measures: [{ type: 1, value: 81650, unit: -3 }] }] } },
      { status: 0, body: { updatetime: 1800000000, timezone: 'America/Los_Angeles', more: 0, measuregrps: [{ date: T + 43200, category: 1, measures: [{ type: 1, value: 81200, unit: -3 }] }] } }
    ],
    calls
  )
  const r = await fetchWeights(f, 'ACCESS', 0)
  assert.equal(r.rows.length, 2)
  assert.equal(r.updateTime, 1800000000)
  assert.equal(calls[0].form.get('action'), 'getmeas')
  assert.equal(calls[0].form.get('lastupdate'), '0')
  assert.equal(calls[0].form.get('meastypes'), '1,6,8')
  assert.equal(calls[0].auth, 'Bearer ACCESS')
  assert.equal(calls[1].form.get('offset'), '1')
})

test('tokens: the code is swapped with the registered callback; a refresh keeps the new refresh token', async () => {
  const calls: Call[] = []
  const f = fakeFetch(
    [
      { status: 0, body: { userid: 7, access_token: 'a1', refresh_token: 'r1', expires_in: 10800 } },
      { status: 0, body: { userid: 7, access_token: 'a2', refresh_token: 'r2', expires_in: 10800 } }
    ],
    calls
  )
  const t = await exchangeCode(f, 'id', 'sec', 'CODE', 1000)
  assert.deepEqual(t, { access: 'a1', refresh: 'r1', expiresAt: 1000 + 10800 * 1000, userId: '7' })
  assert.equal(calls[0].form.get('grant_type'), 'authorization_code')
  assert.equal(calls[0].form.get('redirect_uri'), REDIRECT_URI)
  const t2 = await refreshToken(f, 'id', 'sec', t, 2000)
  assert.equal(t2.refresh, 'r2')
  assert.equal(calls[1].form.get('refresh_token'), 'r1')
  assert.equal(needsRefresh(t2, 2000), false)
  assert.equal(needsRefresh(t2, t2.expiresAt - 60_000), true)
})

test('a Withings error status becomes a plain message', async () => {
  const f = fakeFetch([{ status: 601, body: {} }])
  await assert.rejects(fetchWeights(f, 'A', 0), (e: unknown) => e instanceof WithingsError && e.code === 601 && /slow down/.test(e.message))
})
