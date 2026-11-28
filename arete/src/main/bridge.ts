// Writes Arete's side of the bridge to Praxis and reads Praxis's side (see
// shared/bridge.ts for what's in each file). Everything stays on this PC.
import fs from 'node:fs'
import path from 'node:path'
import { toLocalDate } from '../shared/logic.ts'
import { ARETE_FILE, PRAXIS_FILE, areteToday, parsePraxisToday, type PraxisToday } from '../shared/bridge.ts'
import { goalProgress } from '../shared/goals.ts'
import { liftHistories } from '../shared/progress.ts'
import type { Routine } from '../shared/progression.ts'
import { listRoutines } from './sync/hevyRoutines.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'
import { log } from './log.ts'

const WRITE_DELAY_MS = 2_000
/** Rewrite at least this often, so the date and "don't miss twice" stay current. */
const REFRESH_MS = 5 * 60_000
const POLL_MS = 30_000
/** Praxis asking for a sync is honoured at most this often. */
const SYNC_GAP_MS = 3 * 60_000

interface BridgeOptions {
  repo: Repo
  settings: Settings
  appVersion: string
  /** Arete's own data folder (its bridge folder goes inside it). */
  dataDir: string
  /** The folder that holds every app's data folder (%APPDATA% on Windows). */
  appDataDir: string
  /** Runs a full sync (Hevy, Concept2, Withings, Todoist habits). */
  sync: () => Promise<unknown>
}

let opts: BridgeOptions | null = null
let ownFile = ''
let praxisFile = ''
let lastBody = ''
let lastWrite = 0
let timer: ReturnType<typeof setTimeout> | null = null
let lastPraxisMtime = 0
let lastWant: string | null = null
let lastBridgeSync = 0
let syncing = false
/** Hevy routines as of the last sync, for the start card's targets (kept in memory; refreshed after each sync). */
let routines: Routine[] = []

/** Where Praxis writes its file. Overridable for testing on a machine with a different layout. */
export function praxisFilePath(appDataDir: string): string {
  return process.env['ARETE_PRAXIS_BRIDGE'] || path.join(appDataDir, 'Praxis', 'bridge', PRAXIS_FILE)
}

/** Praxis's file for today, or null when Praxis isn't running or hasn't written today. */
export function readPraxisToday(now = new Date()): PraxisToday | null {
  if (!praxisFile) return null
  let text: string | null = null
  try {
    text = fs.readFileSync(praxisFile, 'utf8')
  } catch {
    return null
  }
  return parsePraxisToday(text, toLocalDate(now))
}

function writeNow(): void {
  timer = null
  if (!opts) return
  try {
    const now = new Date()
    const today = toLocalDate(now)
    const { repo, settings, appVersion } = opts
    const activities = repo.allActivities()
    const units = settings.public().units
    const goals = settings.liftGoals.map((g) => goalProgress(g, liftHistories(activities), today, units))
    const data = areteToday(settings.habits, activities, repo.listMeals(today), today, appVersion, now, {
      units,
      program: settings.program,
      routines,
      goals
    })
    // Only write when something changed (or it's been a while), so Praxis isn't woken for nothing.
    const body = JSON.stringify({ ...data, writtenAt: '' })
    if (body === lastBody && now.getTime() - lastWrite < REFRESH_MS - POLL_MS) return
    fs.mkdirSync(path.dirname(ownFile), { recursive: true })
    const tmp = `${ownFile}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1))
    try {
      fs.renameSync(tmp, ownFile)
    } catch {
      // Windows refuses the swap while Praxis has the file open for a moment: write it in place instead.
      fs.writeFileSync(ownFile, JSON.stringify(data, null, 1))
      fs.rmSync(tmp, { force: true })
    }
    lastBody = body
    lastWrite = now.getTime()
  } catch (err) {
    log('bridge write FAILED', err)
  }
}

/** Rewrites Arete's file shortly (several changes in a row become one write). */
export function scheduleBridgeWrite(): void {
  if (!opts || timer) return
  timer = setTimeout(writeNow, WRITE_DELAY_MS)
}

/** When Praxis's file changes and it's waiting on a workout, sync so Praxis can see it. */
function poll(): void {
  if (!opts) return
  let mtime = 0
  try {
    mtime = fs.statSync(praxisFile).mtimeMs
  } catch {
    return
  }
  if (mtime === lastPraxisMtime) return
  lastPraxisMtime = mtime
  const praxis = readPraxisToday()
  if (!praxis?.wantSync || praxis.wantSync === lastWant) return
  lastWant = praxis.wantSync
  if (syncing || Date.now() - lastBridgeSync < SYNC_GAP_MS) return
  syncing = true
  lastBridgeSync = Date.now()
  log('bridge', 'Praxis is waiting on a workout: syncing')
  void opts
    .sync()
    .catch(() => undefined)
    .finally(() => {
      syncing = false
      scheduleBridgeWrite()
    })
}

/** Reads the Hevy routines again (after a sync, when targets may have moved on) for the start card. */
export async function refreshBridgeRoutines(): Promise<void> {
  const key = opts?.settings.getSecret('hevy')
  if (!key) return
  try {
    routines = (await listRoutines(key)).routines
    scheduleBridgeWrite()
  } catch (err) {
    log('bridge routines FAILED', err)
  }
}

export function startBridge(o: BridgeOptions): void {
  opts = o
  ownFile = process.env['ARETE_BRIDGE_FILE'] || path.join(o.dataDir, 'bridge', ARETE_FILE)
  praxisFile = praxisFilePath(o.appDataDir)
  log('bridge', 'writing', ownFile)
  scheduleBridgeWrite()
  setInterval(scheduleBridgeWrite, REFRESH_MS).unref?.()
  setInterval(poll, POLL_MS).unref?.()
}
