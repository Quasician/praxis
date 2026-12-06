// Withings Public API: sign-in tokens and weigh-ins, for the owner's own account only.
// The network calls take a fetch function so the mapping can be tested without Electron or the internet.
import type { WithingsWeight } from './withings.ts'
import * as v from 'valibot'
import { readWithingsMeasures, WithingsReply } from '../../shared/incoming.ts'
import { log } from '../log.ts'

/** Withings won't redirect to localhost, so the sign-in lands on this page (on the arete repo's GitHub Pages site),
 *  which hands it straight to Arete on this PC at CALLBACK_PORT. It must match the URL registered on Withings. */
export const REDIRECT_URI = 'https://quasician.github.io/arete/withings-callback.html'
export const CALLBACK_PORT = 47815
export const CALLBACK_PATH = '/withings/callback'
export const AUTHORIZE_URL = 'https://account.withings.com/oauth2_user/authorize2'
const TOKEN_URL = 'https://wbsapi.withings.net/v2/oauth2'
const MEASURE_URL = 'https://wbsapi.withings.net/measure'
const TIMEOUT_MS = 20_000
const MAX_PAGES = 100

/** Measure types: 1 weight (kg), 6 fat ratio (%), 8 fat mass (kg). */
const WEIGHT = 1
const FAT_RATIO = 6
const FAT_MASS = 8

export interface WithingsToken {
  access: string
  refresh: string
  /** When the access token stops working, epoch ms. */
  expiresAt: number
  userId: string
}

export class WithingsError extends Error {
  constructor(
    readonly code: number,
    message: string
  ) {
    super(message)
  }
}

type Fetch = typeof fetch

export function authorizeUrl(clientId: string, state: string): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: 'user.metrics',
    redirect_uri: REDIRECT_URI,
    state
  })
  return `${AUTHORIZE_URL}?${q}`
}

/** What a Withings status code means, in words. */
export function describeWithings(code: number): string {
  if (code === 401 || code === 342 || code === 343) return 'Withings signed Praxis out. Press Connect Withings in Connections again.'
  if (code === 503 || code === 293 || code === 100 || code === 101 || code === 102 || code === 200 || code === 2554)
    return `Withings refused the request (code ${code}). Check the Client ID, secret and callback URL in Settings.`
  if (code === 601) return 'Withings asked Praxis to slow down. It will try again later.'
  return `Withings returned an error (code ${code}).`
}

async function post(fetchFn: Fetch, url: string, form: Record<string, string>, bearer?: string) {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  if (!res.ok) throw new WithingsError(res.status, `Withings answered HTTP ${res.status}.`)
  let raw: unknown
  try {
    raw = await res.json()
  } catch {
    throw new WithingsError(-1, "Withings' answer wasn't JSON.")
  }
  const json = v.parse(WithingsReply, raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {})
  if (json.status !== 0) throw new WithingsError(json.status, describeWithings(json.status))
  return json.body ?? {}
}

function toToken(body: Record<string, unknown>, now: number): WithingsToken {
  const access = String(body.access_token ?? ''), refresh = String(body.refresh_token ?? '')
  if (!access || !refresh) throw new WithingsError(-1, 'Withings sent no sign-in token.')
  const expiresIn = Number(body.expires_in) || 10_800
  return { access, refresh, expiresAt: now + expiresIn * 1000, userId: String(body.userid ?? '') }
}

/** Swap the one-time code from the sign-in for tokens (the code only lives 30 seconds). */
export async function exchangeCode(fetchFn: Fetch, clientId: string, secret: string, code: string, now = Date.now()) {
  const body = await post(fetchFn, TOKEN_URL, {
    action: 'requesttoken',
    grant_type: 'authorization_code',
    client_id: clientId,
    client_secret: secret,
    code,
    redirect_uri: REDIRECT_URI
  })
  return toToken(body, now)
}

/** A fresh access token. Withings rotates the refresh token too, so the caller must save the result. */
export async function refreshToken(fetchFn: Fetch, clientId: string, secret: string, token: WithingsToken, now = Date.now()) {
  const body = await post(fetchFn, TOKEN_URL, {
    action: 'requesttoken',
    grant_type: 'refresh_token',
    client_id: clientId,
    client_secret: secret,
    refresh_token: token.refresh
  })
  return toToken(body, now)
}

/** Refresh a little early, so a sync never starts with a token that runs out midway. */
export const needsRefresh = (token: WithingsToken, now = Date.now()) => token.expiresAt - now < 5 * 60_000

interface Measure {
  value: number
  type: number
  unit: number
}
export interface MeasureGroup {
  grpid?: number
  date: number
  category?: number
  timezone?: string
  measures: Measure[]
}

/** Local date and time in the reading's own time zone, "2026-11-28T07:02:11", the same form as the export's Date column,
 *  so a weigh-in that came by export and by sync is recognised as the same one. */
export function localTime(epochSec: number, timeZone?: string): { date: string; measuredAt: string } {
  const opts: Intl.DateTimeFormatOptions = {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-CA', { ...opts, ...(timeZone ? { timeZone } : {}) }).formatToParts(new Date(epochSec * 1000))
  } catch {
    parts = new Intl.DateTimeFormat('en-CA', opts).formatToParts(new Date(epochSec * 1000))   // an unknown zone: this PC's
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  const date = `${get('year')}-${get('month')}-${get('day')}`
  return { date, measuredAt: `${date}T${get('hour')}:${get('minute')}:${get('second')}` }
}

const valueOf = (m: Measure) => m.value * Math.pow(10, m.unit)

/** Weigh-ins from getmeas groups: real measurements only (not goals), with a weight, body fat % when the scale gave it. */
export function weightsFromGroups(groups: MeasureGroup[], fallbackZone?: string): WithingsWeight[] {
  const out: WithingsWeight[] = []
  for (const g of groups) {
    if (g.category !== undefined && g.category !== 1) continue
    const w = g.measures.find((m) => m.type === WEIGHT)
    if (!w) continue
    const kg = valueOf(w)
    if (!(kg >= 20 && kg <= 400)) continue
    let fatPct: number | null = null
    const ratio = g.measures.find((m) => m.type === FAT_RATIO)
    const mass = g.measures.find((m) => m.type === FAT_MASS)
    if (ratio) {
      const p = valueOf(ratio)
      if (p > 1 && p < 75) fatPct = Math.round(p * 10) / 10
    } else if (mass) {
      const p = (valueOf(mass) / kg) * 100
      if (p > 1 && p < 75) fatPct = Math.round(p * 10) / 10
    }
    const when = localTime(g.date, g.timezone || fallbackZone)
    out.push({ ...when, kg: Math.round(kg * 1000) / 1000, fatPct })
  }
  return out
}

/** Everything changed since lastUpdate (0 = all history), page by page. Returns the weigh-ins and the next lastUpdate. */
export async function fetchWeights(fetchFn: Fetch, access: string, lastUpdate: number): Promise<{ rows: WithingsWeight[]; updateTime: number }> {
  const rows: WithingsWeight[] = []
  let offset: number | undefined
  let updateTime = lastUpdate
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await post(
      fetchFn,
      MEASURE_URL,
      {
        action: 'getmeas',
        meastypes: `${WEIGHT},${FAT_RATIO},${FAT_MASS}`,
        category: '1',
        lastupdate: String(lastUpdate),
        ...(offset !== undefined ? { offset: String(offset) } : {})
      },
      access
    )
    const read = readWithingsMeasures(body)
    if (read.dropped) log('sync', 'withings', `skipped ${read.dropped} measure group(s) that didn't fit the expected shape`)
    rows.push(...weightsFromGroups(read.items, read.timezone))
    if (read.updateTime !== null) updateTime = Math.max(updateTime, read.updateTime)
    if (read.more && read.offset !== null) offset = read.offset
    else break
  }
  return { rows, updateTime }
}
