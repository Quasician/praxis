// Writes Arete's side of the bridge to Praxis and reads Praxis's side (see
// shared/bridge.ts for what's in each file). Everything stays on this PC.
import fs from 'node:fs'
import path from 'node:path'
import { toLocalDate } from '../shared/logic.ts'
import { ARETE_FILE, PRAXIS_FILE, parsePraxisToday, type PraxisToday } from '../shared/bridge.ts'
import { buildAreteToday } from './today.ts'
import { garminConnected, syncGarmin } from './garmin.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'
import { log } from './log.ts'
import { checkAreteToday } from '../shared/bridgeContract.ts'
import { writtenAtOf } from '../shared/bridgeQuiet.ts'
import { sickFromPraxis } from '../shared/sickDay.ts'
import { applySickDay } from './sickDay.ts'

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
  /** 0.29: runs just the Todoist habit pass, when Praxis hands over a tick. */
  habitSync?: () => Promise<unknown>
  /** 0.32: settings changed from the bridge (a sick day from Praxis): tell the window. */
  onSettingsChanged?: () => void
}

let opts: BridgeOptions | null = null
let ownFile = ''
let praxisFile = ''
let lastBody = ''
let lastOff = ''
let lastWrite = 0
let timer: ReturnType<typeof setTimeout> | null = null
let lastPraxisMtime = 0
let lastWant: string | null = null
let lastTicks = ''
let lastBridgeSync = 0
let syncing = false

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

/** When Praxis last wrote its file, whatever day that was: null when there's no file (Praxis isn't installed here). */
export function readPraxisWrittenAt(): string | null {
  if (!praxisFile) return null
  try {
    return writtenAtOf(fs.readFileSync(praxisFile, 'utf8'), 'praxis')
  } catch {
    return null
  }
}

function writeNow(): void {
  timer = null
  if (!opts) return
  try {
    const now = new Date()
    const data = buildAreteToday(opts, now)
    // The file still goes out when it's off the contract (Praxis reads tolerantly), but the log says which fields,
    // once per change. Field paths only, never values.
    const off = checkAreteToday(JSON.parse(JSON.stringify(data))).map((p) => p.split(':')[0])
    if (off.join() !== lastOff) {
      lastOff = off.join()
      if (off.length) log('bridge: file is off the contract at', off.slice(0, 8).join(', '))
    }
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
  // 0.32: a sick day taken (or taken back) in Praxis since Arete last changed it: follow it, and skip today's habit tasks.
  const sick = sickFromPraxis(opts.settings.sick, praxis?.sick, praxis?.date ?? '')
  if (sick && praxis) {
    try {
      applySickDay(opts.settings, sick.on, praxis.date, sick.at, 'praxis')
      opts.onSettingsChanged?.()
      scheduleBridgeWrite()
      if (opts.habitSync) void opts.habitSync().catch(() => undefined)
    } catch (err) {
      log('bridge: sick day FAILED', err)
    }
  }
  // 0.29: Praxis ticked a habit and left it to Arete: log it and close its task now, not at the next hourly sync.
  const ticks = JSON.stringify(praxis?.habitTicks ?? [])
  if (ticks !== lastTicks) {
    lastTicks = ticks
    if (praxis?.habitTicks.length && opts.habitSync) void opts.habitSync().catch(() => undefined)
  }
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

/**
 * Mornings: last night only reaches Garmin once your watch syncs to your phone after you wake. Until it's in, look every
 * 15 minutes between 5 and 11, so the morning commit has it soon after.
 */
const MORNING_EVERY_MS = 15 * 60_000
let lookingForNight = false
async function morningLook(): Promise<void> {
  if (!opts || lookingForNight || !garminConnected(opts.settings)) return
  const now = new Date(), today = toLocalDate(now)
  if (now.getHours() < 5 || now.getHours() >= 11 || opts.repo.listNights(today, today).some((n) => n.minutes != null)) return
  lookingForNight = true
  try {
    const message = await syncGarmin(opts.settings, opts.repo, now)
    opts.settings.recordSync('garmin', { at: now.toISOString(), ok: true, message })
    scheduleBridgeWrite()
  } catch (err) {
    log('garmin morning look FAILED', err)
  } finally {
    lookingForNight = false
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
  setInterval(() => void morningLook(), MORNING_EVERY_MS).unref?.()
}
