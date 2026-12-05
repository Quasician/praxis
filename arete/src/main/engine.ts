// The engine's two recurring jobs: the sync with every outside service, and keeping habit tasks in step with Todoist.
// Both are started by the app around the engine (on a timer, from the bridge, or by an operation in ops.ts).
import { log } from './log.ts'
import type { Engine } from './host.ts'
import { syncAll } from './sync/index.ts'
import { syncHabitTasks } from './habitSync.ts'
import { announceWins } from './announce.ts'
import { readPraxisToday, scheduleBridgeWrite } from './bridge.ts'
import { refreshRoutines } from './routines.ts'
import { tickStore } from './ticks.ts'
import { garminConnected, syncGarmin } from './garmin.ts'
import { withEngineTicks } from '../shared/bridge.ts'
import { toLocalDate } from '../shared/logic.ts'
import { syncWeekSummary } from './weekSummary.ts'
import { applyProgressionPlan } from './progress.ts'
import type { SyncReport } from '../shared/types.ts'

export async function runSync(e: Engine): Promise<SyncReport> {
  const { repo, settings, host } = e
  // 0.34: moved into Praxis, which syncs now; this copy stays quiet so nothing is written twice.
  if (host.quiet?.()) return { results: {} }
  const report = await syncAll(settings, repo)
  for (const [source, st] of Object.entries(report.results)) log('sync', source, st.ok ? 'ok' : 'FAILED', st.message)
  // After new workouts arrive, move the Hevy routines on to their next targets.
  if (settings.progression.enabled && report.results.hevy?.ok) {
    try {
      const { changes, held } = await applyProgressionPlan(settings, repo, host.dataDir)
      log('progression after sync', `${changes.length} change(s)`, `${held.length} held`)
      if (changes.length || held.length) {
        const moved = changes.length ? `; ${changes.length} routine target${changes.length === 1 ? '' : 's'} moved on` : ''
        const waiting = held.length ? `; ${held.length} held for recovery` : ''
        report.results.hevy = { ...report.results.hevy, message: `${report.results.hevy.message}${moved}${waiting}` }
        settings.recordSync('hevy', report.results.hevy)
      }
    } catch (err) {
      log('progression after sync FAILED', err)
      report.results.hevy = { at: new Date().toISOString(), ok: false, message: err instanceof Error ? err.message : String(err) }
      settings.recordSync('hevy', report.results.hevy)
    }
  }
  // The start card in Praxis shows each routine's next targets: read them after the progression may have moved them.
  if (report.results.hevy?.ok) await refreshRoutines(settings)
  const habitError = await runHabitSync(e, false)
  if (settings.getSecret('todoist') && settings.habitTasks) {
    report.results.todoist = {
      at: new Date().toISOString(),
      ok: !habitError,
      message: habitError ?? 'Habits are in step with Todoist'
    }
  }
  try {
    announceWins(e)
  } catch {
    // Announcing is a bonus; never let it break syncing.
  }
  // 0.28: the week so far, on the weekly review task in Todoist, for the Sunday recap on your phone.
  await syncWeekSummary(settings, repo).catch((err) => log('week summary failed', err))
  host.changed(report)
  scheduleBridgeWrite()
  return report
}

/** Syncs habit tasks with Todoist, records the outcome and refreshes the window. */
export async function runHabitSync(e: Engine, notifyWindow = true): Promise<string | null> {
  const { repo, settings, host } = e
  if (host.quiet?.() || !settings.getSecret('todoist') || !settings.habitTasks) return null
  // Ticks from a separate Praxis's file and the ones told to the engine directly, applied the same way.
  const ticks = tickStore(host.dataDir)
  const error = await syncHabitTasks(settings, repo, new Date(), (now) => withEngineTicks(readPraxisToday(now), ticks.list(toLocalDate(now))))
  log('todoist habits', error ? `FAILED ${error}` : 'ok')
  settings.recordSync('todoist', {
    at: new Date().toISOString(),
    ok: !error,
    message: error ?? 'Habits are in step with Todoist'
  })
  if (notifyWindow) host.changed({ results: {} })
  scheduleBridgeWrite()
  return error
}

let habitPass: Promise<unknown> | null = null
let habitAgain = false
/**
 * Runs the habit pass soon, in the background. Asked again while one runs, it runs once more after, so a tick told
 * meanwhile isn't left for the next sync.
 */
export function habitSyncSoon(e: Engine): void {
  if (habitPass) {
    habitAgain = true
    return
  }
  habitPass = runHabitSync(e)
    .catch(() => null)
    .finally(() => {
      habitPass = null
      if (habitAgain) {
        habitAgain = false
        habitSyncSoon(e)
      }
    })
}

let lookingForNight = false
/**
 * Between 5 and 11 in the morning, until last night's sleep is in: asks Garmin for it, so the morning shows it without
 * waiting for the hourly sync. Quiet (moved into Praxis) or without Garmin, it does nothing.
 */
export async function morningLook(e: Engine, now = new Date()): Promise<void> {
  const { repo, settings, host } = e
  if (lookingForNight || host.quiet?.() || !garminConnected(settings)) return
  const today = toLocalDate(now)
  if (now.getHours() < 5 || now.getHours() >= 11 || repo.listNights(today, today).some((n) => n.minutes != null)) return
  lookingForNight = true
  try {
    const message = await syncGarmin(settings, repo, now)
    settings.recordSync('garmin', { at: now.toISOString(), ok: true, message })
    host.changed({ results: {} })
    scheduleBridgeWrite()
  } catch (err) {
    log('garmin morning look FAILED', err)
  } finally {
    lookingForNight = false
  }
}
