// Pulls workouts from Hevy (lifting) and the Concept2 Logbook (rowing).
import type { Repo } from '../repo.ts'
import type { Settings } from '../settings.ts'
import type { SyncReport, SyncSource, SyncStatus } from '../../shared/types.ts'
import { addDays } from '../../shared/logic.ts'
import { mapConcept2Result, mapHevyWorkout, type Concept2Result, type HevyWorkout } from './map.ts'
import { syncWithings, withingsConnected } from '../withings.ts'
import { WithingsError } from '../importers/withingsApi.ts'
import { garminConnected, syncGarmin } from '../garmin.ts'
import { GarminError } from '../importers/garminApi.ts'
import { readConcept2Page, readHevyPage } from '../../shared/incoming.ts'
import { log } from '../log.ts'

// The release checks point this at a stand-in Hevy (the routines in hevyRoutines.ts read the same variable).
const HEVY_BASE = process.env['ARETE_HEVY_BASE'] || 'https://api.hevyapp.com'
const MAX_PAGES = 200
const TIMEOUT_MS = 20_000

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status}`)
  return (await res.json()) as unknown
}

/** Records that didn't fit the expected shape are skipped; the log says how many, never what was in them. */
const noteDropped = (service: string, dropped: number) => {
  if (dropped) log('sync', service, `skipped ${dropped} record(s) that didn't fit the expected shape`)
}

function describeError(err: unknown, service: string): string {
  if (err instanceof WithingsError || err instanceof GarminError) return err.message
  if (err instanceof HttpError) {
    if (err.status === 401 || err.status === 403) return `${service} rejected the key. Check it in Settings.`
    if (err.status === 429) return `${service} asked us to slow down. Praxis will try again later.`
    return `${service} returned an error (${err.status}).`
  }
  if (err instanceof Error && err.name === 'TimeoutError') return `${service} didn't respond in time.`
  return `Couldn't reach ${service}. Check your internet connection.`
}

export async function syncHevy(apiKey: string, repo: Repo): Promise<string> {
  // Re-read everything once if older imports lack per-exercise detail.
  const incremental = repo.latestActivityDate('hevy') !== null && !repo.hevyNeedsBackfill()
  let added = 0
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = readHevyPage(
      await getJson(`${HEVY_BASE}/v1/workouts?page=${page}&pageSize=10`, {
        'api-key': apiKey,
        accept: 'application/json'
      })
    )
    noteDropped('hevy', data.dropped)
    const workouts: HevyWorkout[] = data.items
    let allKnown = workouts.length > 0
    for (const w of workouts) {
      const row = mapHevyWorkout(w)
      if (!row) continue
      if (!repo.hasActivity('hevy', row.externalId)) allKnown = false
      if (repo.upsertSynced(row)) added++
    }
    // Newest workouts come first, so once a whole page is already known we've caught up.
    if (incremental && allKnown) break
    if (page >= data.pageCount || workouts.length + data.dropped === 0) break
  }
  return added === 1 ? '1 new workout' : `${added} new workouts`
}

export async function syncConcept2(token: string, repo: Repo): Promise<string> {
  const latest = repo.latestActivityDate('concept2')
  const params = new URLSearchParams()
  // Re-read the last two weeks so edits made in the logbook come through.
  if (latest) params.set('from', addDays(latest, -14))
  let url: string | undefined = `https://log.concept2.com/api/users/me/results?${params}`
  let added = 0
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const data = readConcept2Page(
      await getJson(url, {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.c2logbook.v1+json'
      })
    )
    noteDropped('concept2', data.dropped)
    for (const r of data.items as Concept2Result[]) {
      const row = mapConcept2Result(r)
      if (row && repo.upsertSynced(row)) added++
    }
    const next = data.next
    url = next && next.startsWith('https://log.concept2.com/') ? next : undefined
  }
  return added === 1 ? '1 new session' : `${added} new sessions`
}

let running: Promise<SyncReport> | null = null

/** Sync every service that has a key saved. Concurrent calls share one run. */
export function syncAll(settings: Settings, repo: Repo): Promise<SyncReport> {
  if (running) return running
  running = (async () => {
    const results: Partial<Record<SyncSource, SyncStatus>> = {}
    const jobs: ['hevy' | 'concept2', string, (key: string) => Promise<string>][] = [
      ['hevy', 'Hevy', (key) => syncHevy(key, repo)],
      ['concept2', 'Concept2', (key) => syncConcept2(key, repo)]
    ]
    for (const [source, label, run] of jobs) {
      const key = settings.getSecret(source)
      if (!key) continue
      let status: SyncStatus
      try {
        status = { at: new Date().toISOString(), ok: true, message: await run(key) }
      } catch (err) {
        status = { at: new Date().toISOString(), ok: false, message: describeError(err, label) }
      }
      settings.recordSync(source, status)
      results[source] = status
    }
    // Withings: weigh-ins from your scale, once you've connected it in Settings.
    if (withingsConnected(settings)) {
      let status: SyncStatus
      try {
        status = { at: new Date().toISOString(), ok: true, message: await syncWithings(settings, repo) }
      } catch (err) {
        status = { at: new Date().toISOString(), ok: false, message: describeError(err, 'Withings') }
      }
      settings.recordSync('withings', status)
      results.withings = status
    }
    // Garmin: your nights, once you've saved your Personal API key in Settings.
    if (garminConnected(settings)) {
      let status: SyncStatus
      try {
        status = { at: new Date().toISOString(), ok: true, message: await syncGarmin(settings, repo) }
      } catch (err) {
        status = { at: new Date().toISOString(), ok: false, message: describeError(err, 'Garmin') }
      }
      settings.recordSync('garmin', status)
      results.garmin = status
    }
    return { results }
  })().finally(() => {
    running = null
  })
  return running
}
