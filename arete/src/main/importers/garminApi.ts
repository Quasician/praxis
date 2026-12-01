// Garmin Connect's Personal API: your own key (made in Garmin Connect's web settings) is swapped for an access token that
// lasts 24 hours, and the token reads your nights. Endpoints and fields as Garmin's Personal API serves them; there is
// no refresh token, so a new one is asked for with the key when it runs out. The key never leaves the main process.
import type { Night } from '../../shared/readiness.ts'
import type { GarminActivity } from '../sync/map.ts'
import { readGarminActivities, readGarminHrv, readGarminSleep } from '../../shared/incoming.ts'
import { log } from '../log.ts'

const BASE = process.env['ARETE_GARMIN_BASE'] || 'https://personal.connectapi.garmin.com'
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token'
const TIMEOUT_MS = 20_000
export const KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken'

export class GarminError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

type Fetch = typeof fetch

export interface GarminToken {
  token: string
  /** When it stops working, ms. */
  until: number
}

function jwtExpiry(token: string): number | null {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { exp?: number }
    return typeof p.exp === 'number' ? p.exp * 1000 : null
  } catch {
    return null
  }
}

/** Swaps the key for a 24-hour access token. */
export async function exchangeKey(key: string, f: Fetch = fetch, now = Date.now()): Promise<GarminToken> {
  const res = await f(BASE + TOKEN_PATH, {
    method: 'POST',
    headers: { Authorization: `ApiKey ${key}`, Accept: '*/*' },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  const body = (await res.text()).trim()
  if (res.status === 401 || res.status === 403)
    throw new GarminError('Garmin turned the key down. It may have expired or been deleted: make a new one in Garmin Connect and save it in Settings.', res.status)
  if (!res.ok) throw new GarminError(`Garmin didn't give a token (HTTP ${res.status}).`, res.status)
  // The token comes back as plain text; accept a JSON wrapper too.
  let token = body
  if (body.startsWith('{')) {
    try {
      const j = JSON.parse(body) as Record<string, unknown>
      token = String(j['access_token'] ?? j['accessToken'] ?? j['token'] ?? '')
    } catch {
      // keep the text
    }
  }
  if (token.split('.').length !== 3) throw new GarminError("Garmin's answer wasn't a token.", res.status)
  return { token, until: jwtExpiry(token) ?? now + 24 * 3600_000 }
}

async function get(token: string, path: string, f: Fetch): Promise<unknown> {
  const res = await f(BASE + path, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (res.status === 401 || res.status === 403) throw new GarminError('Garmin asked to sign in again.', res.status)
  if (!res.ok) throw new GarminError(`Garmin answered HTTP ${res.status} for ${path.split('?')[0]}.`, res.status)
  const text = await res.text()
  try {
    return text ? (JSON.parse(text) as unknown) : null
  } catch {
    throw new GarminError(`Garmin's answer for ${path.split('?')[0]} wasn't JSON.`, res.status)
  }
}

/** Records that didn't fit the expected shape are skipped; the log says how many, never what was in them. */
const noteDropped = (what: string, dropped: number) => {
  if (dropped) log('sync', 'garmin', `skipped ${dropped} ${what} that didn't fit the expected shape`)
}

interface SleepRow {
  calendarDate?: string
  sleepTimeSeconds?: number | null
  /** Local wall-clock time, sent as milliseconds as if it were UTC. */
  sleepStartTimestampLocal?: number | null
  sleepEndTimestampLocal?: number | null
  sleepScores?: { overall?: { value?: number | null } | null } | null
}
interface HrvRow {
  calendarDate?: string
  lastNightAvg?: number | null
  weeklyAvg?: number | null
  status?: string | null
}

const ACTIVITY_PAGE = 100

/** Activities that started from start to end (local days, inclusive), oldest first. */
export async function fetchActivities(token: string, start: string, end: string, f: Fetch = fetch): Promise<GarminActivity[]> {
  const out: GarminActivity[] = []
  for (let from = 0; from < 50 * ACTIVITY_PAGE; from += ACTIVITY_PAGE) {
    const q = new URLSearchParams({ start: String(from), limit: String(ACTIVITY_PAGE), startDate: start, endDate: end, sortOrder: 'asc' })
    const page = await get(token, `/activitylist-service/activities/search/activities?${q}`, f)
    const read = readGarminActivities(page)
    noteDropped('activities', read.dropped)
    out.push(...read.items)
    if (read.items.length + read.dropped < ACTIVITY_PAGE) break
  }
  return out
}

/** Nights from start to end (inclusive, at most 28 days), sleep and HRV together. */
export async function fetchNights(token: string, start: string, end: string, f: Fetch = fetch): Promise<Night[]> {
  const sleep = readGarminSleep(await get(token, `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${start}&endDate=${end}`, f))
  noteDropped('nights', sleep.dropped)
  // HRV is a separate service; a watch or account without it shouldn't stop sleep from coming in.
  let hrv: HrvRow[] = []
  try {
    const read = readGarminHrv(await get(token, `/hrv-service/hrv/daily/${start}/${end}`, f))
    noteDropped('HRV days', read.dropped)
    hrv = read.items
  } catch (err) {
    if (!(err instanceof GarminError) || err.status === 401) throw err
  }
  return mapNights(sleep.items, hrv, start, end)
}

const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : null)
/** Garmin's local timestamps are local wall-clock time written as UTC milliseconds: read the clock straight off. */
const clock = (ms: unknown) => (typeof ms === 'number' && isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(11, 16) : null)

export function mapNights(sleep: SleepRow[], hrv: HrvRow[], start: string, end: string): Night[] {
  const by = new Map<string, Night>()
  const at = (d: string) => by.get(d) ?? by.set(d, { date: d, minutes: null, score: null, hrvAvg: null, hrvWeekly: null, hrvStatus: null, start: null, end: null }).get(d)!
  for (const s of sleep) {
    if (!s.calendarDate) continue
    const secs = n(s.sleepTimeSeconds)
    const night = at(s.calendarDate)
    night.minutes = secs != null && secs > 0 ? Math.round(secs / 60) : null
    night.score = n(s.sleepScores?.overall?.value)
    night.start = clock(s.sleepStartTimestampLocal)
    night.end = clock(s.sleepEndTimestampLocal)
  }
  for (const h of hrv) {
    if (!h.calendarDate) continue
    const night = at(h.calendarDate)
    night.hrvAvg = n(h.lastNightAvg)
    night.hrvWeekly = n(h.weeklyAvg)
    night.hrvStatus = typeof h.status === 'string' && h.status ? h.status.toUpperCase() : null
  }
  return [...by.values()].filter((x) => x.date >= start && x.date <= end && (x.minutes != null || x.hrvAvg != null)).sort((a, b) => a.date.localeCompare(b.date))
}
