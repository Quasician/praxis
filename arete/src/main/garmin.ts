// Garmin: your nights (sleep and HRV) from your own Personal API key, for the morning's readiness, and your recorded
// activities (walks, hikes, runs, rows and the rest) with their real lengths.
// The key is encrypted like the other keys; the 24-hour access token it buys is kept in memory only.
import { addDays, toLocalDate } from '../shared/logic.ts'
import { hm } from '../shared/readiness.ts'
import { exchangeKey, fetchActivities, fetchNights, GarminError, type GarminToken } from './importers/garminApi.ts'
import { mapGarminActivity } from './sync/map.ts'
import { log } from './log.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'

const FIRST_DAYS = 28
const EACH_TIME_DAYS = 3
let token: { key: string; t: GarminToken } | null = null

export const garminConnected = (settings: Settings) => !!settings.getSecret('garmin')

async function access(key: string, now = Date.now()): Promise<string> {
  // A new token an hour before the old one runs out, or when the key changed.
  if (token && token.key === key && token.t.until - now > 3600_000) return token.t.token
  token = { key, t: await exchangeKey(key) }
  return token.t.token
}

/** Pulls the last few nights (four weeks the first time). Returns a line for Settings. */
export async function syncGarmin(settings: Settings, repo: Repo, now = new Date()): Promise<string> {
  const key = settings.getSecret('garmin')
  if (!key) return 'Not connected'
  const today = toLocalDate(now)
  // Four weeks the first time, and once more if nights saved before bedtimes were kept have none yet.
  const recent = repo.listNights(addDays(today, -(FIRST_DAYS - 1)), today)
  const backfill = !repo.hasNights() || recent.some((x) => x.minutes != null && !x.start)
  const start = addDays(today, -(backfill ? FIRST_DAYS - 1 : EACH_TIME_DAYS))
  let nights
  try {
    nights = await fetchNights(await access(key), start, today)
  } catch (err) {
    // The token was turned down mid-day: try once more with a fresh one.
    if (err instanceof GarminError && err.status === 401 && token) {
      token = null
      nights = await fetchNights(await access(key), start, today)
    } else throw err
  }
  repo.saveNights(nights)
  const last = nights.find((n) => n.date === today && n.minutes != null)
  const sleepLine = last ? `Last night: ${hm(last.minutes!)} of sleep${last.hrvStatus ? `, HRV ${last.hrvStatus.toLowerCase()}` : ''}` : `${nights.length} night${nights.length === 1 ? '' : 's'} read; last night isn't in yet`
  // Activities: four weeks the first time, then the last few days so edits and late uploads come through.
  // A failure here (other than the token) shouldn't hide the sleep that did come in.
  let activityLine = ''
  try {
    const from = repo.latestActivityDate('garmin') ? addDays(today, -EACH_TIME_DAYS) : addDays(today, -(FIRST_DAYS - 1))
    let added = 0
    for (const a of await fetchActivities(await access(key), from, today)) {
      const row = mapGarminActivity(a)
      if (row && repo.upsertSynced(row)) added++
    }
    if (added) activityLine = added === 1 ? ' · 1 new activity' : ` · ${added} new activities`
  } catch (err) {
    if (err instanceof GarminError && err.status === 401) throw err
    log('garmin activities FAILED', err)
    activityLine = " · activities didn't come through this time"
  }
  return sleepLine + activityLine
}

/** Days until the key runs out (by the date you saved), or null. */
export function keyDaysLeft(settings: Settings, today: string): number | null {
  const until = settings.public().garminKeyExpires
  if (!until || !garminConnected(settings)) return null
  return Math.round((Date.parse(`${until}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 864e5)
}
