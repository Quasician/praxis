// Writes Arete's side of the bridge to Praxis and reads Praxis's side (see
// shared/bridge.ts for what's in each file). Everything stays on this PC.
// Two ways to connect: Arete's own window writes and reads the two files (startBridge); inside Praxis (the combined app)
// there are no files, and Praxis asks for Arete's side and hands over its own in-process (connectInProcess).
import fs from 'node:fs'
import path from 'node:path'
import { toLocalDate } from '../shared/logic.ts'
import { ARETE_FILE, PRAXIS_FILE, areteToday, bridgeWeek, parsePraxisToday, type AreteToday, type PraxisToday } from '../shared/bridge.ts'
import { bodyWeek, reviewWeekStart } from '../shared/weekSummary.ts'
import { goalProgress } from '../shared/goals.ts'
import { liftHistories } from '../shared/progress.ts'
import type { Routine } from '../shared/progression.ts'
import { listRoutines } from './sync/hevyRoutines.ts'
import { addDays } from '../shared/logic.ts'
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

/** What the bridge needs, whichever way it connects. */
interface BridgeCore {
  repo: Repo
  settings: Settings
  appVersion: string
  /** Runs a full sync (Hevy, Concept2, Withings, Todoist habits). */
  sync: () => Promise<unknown>
  /** 0.29: runs just the Todoist habit pass, when Praxis hands over a tick. */
  habitSync?: () => Promise<unknown>
  /** 0.32: settings changed from the bridge (a sick day from Praxis): tell the window. */
  onSettingsChanged?: () => void
}

interface BridgeOptions extends BridgeCore {
  /** Arete's own data folder (its bridge folder goes inside it). */
  dataDir: string
  /** The folder that holds every app's data folder (%APPDATA% on Windows). */
  appDataDir: string
}

let opts: BridgeCore | null = null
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
/** Hevy routines as of the last sync, for the start card's targets (kept in memory; refreshed after each sync). */
let routines: Routine[] = []

/** Where Praxis writes its file. Overridable for testing on a machine with a different layout. */
export function praxisFilePath(appDataDir: string): string {
  return process.env['ARETE_PRAXIS_BRIDGE'] || path.join(appDataDir, 'Praxis', 'bridge', PRAXIS_FILE)
}

/** Praxis's file as text, from disk; null when there is none. */
function praxisFileText(): string | null {
  if (!praxisFile) return null
  try {
    return fs.readFileSync(praxisFile, 'utf8')
  } catch {
    return null
  }
}
/** Where Praxis's side comes from: its file, or (inside Praxis) what Praxis last handed over. */
let praxisText: () => string | null = praxisFileText

/** Praxis's file for today, or null when Praxis isn't running or hasn't written today. */
export function readPraxisToday(now = new Date()): PraxisToday | null {
  const text = praxisText()
  return text === null ? null : parsePraxisToday(text, toLocalDate(now))
}

/** When Praxis last wrote its file, whatever day that was: null when there's no file (Praxis isn't installed here). */
export function readPraxisWrittenAt(): string | null {
  const text = praxisText()
  return text === null ? null : writtenAtOf(text, 'praxis')
}

/** Arete's side of the bridge for today, built from the data: what goes in its file, or (inside Praxis) to Praxis directly. */
export function buildAreteToday(o: BridgeCore, now = new Date()): AreteToday {
  const today = toLocalDate(now)
  const { repo, settings, appVersion } = o
  const activities = repo.allActivities()
  const units = settings.public().units
  const goals = settings.liftGoals.map((g) => goalProgress(g, liftHistories(activities), today, units))
  const data = areteToday(settings.habits, activities, repo.listMeals(today), today, appVersion, now, {
    units,
    program: settings.program,
    routines,
    goals,
    plan: settings.plan,
    sick: settings.sick,
    ...(garminConnected(settings) ? { nights: repo.listNights(addDays(today, -29), today) } : {})
  })
  // 0.15: each service's last sync, for Praxis's connections panel (just whether it worked, when, and its short message).
  const ls = settings.public().lastSync ?? {}
  data.sync = Object.fromEntries(
    Object.entries(ls).map(([k, v]) => [k, { ok: !!v?.ok, at: String(v?.at ?? ''), message: String(v?.message ?? '').slice(0, 160) }])
  )
  // 0.15: last week's habit review, so Praxis's weekly review covers habits too.
  // 0.28: with the body for the same week, so Praxis's review covers Arete's side in one look. A failure here only
  // leaves the body out; the rest of the file still goes out.
  let bodyOfWeek: ReturnType<typeof bodyWeek> | undefined
  try {
    const rw = reviewWeekStart(today)
    const pub = settings.public()
    bodyOfWeek = bodyWeek({
      today,
      activities,
      typical: pub.typicalMinutes,
      activeGoal: pub.activeMinutesGoal,
      plan: settings.plan,
      program: settings.program,
      nights: garminConnected(settings) ? repo.listNights(addDays(rw.start, -1), rw.end) : null,
      sleepGoal: pub.sleepGoalMinutes,
      weights: repo.listWeights(addDays(rw.start, -21), rw.end),
      meals: repo.listMealsRange(rw.start, rw.end),
      units
    })
  } catch (err) {
    log('bridge: no body summary', err)
  }
  data.week = bridgeWeek(settings.habits, activities, today, bodyOfWeek)
  return data
}

function writeNow(): void {
  timer = null
  if (!opts || !ownFile) return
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
  if (!opts || !ownFile || timer) return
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
  followPraxis()
}

/** Praxis's side changed: follow a sick day, take over habit ticks, and sync when Praxis is waiting on a workout. */
function followPraxis(): void {
  if (!opts) return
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

/** The bridge inside Praxis: no files; Praxis asks for Arete's side and hands over its own. */
export interface InProcessBridge {
  /** Arete's side for now, as plain JSON (what its file would hold). */
  areteToday(now?: Date): unknown
  /** Praxis's side, as the text of its file. Followed only when it changed (writtenAt aside); says whether it had. */
  fromPraxis(text: string): boolean
}

/**
 * Connects the bridge in-process, for the engine inside Praxis. Starts no timers: Praxis asks when it wants Arete's
 * side, and what Praxis hands over is followed then (a sick day, habit ticks, a sync it is waiting on).
 */
export function connectInProcess(o: BridgeCore): InProcessBridge {
  opts = o
  ownFile = ''
  praxisFile = ''
  let handed: string | null = null
  let handedKey = ''
  praxisText = () => handed
  lastWant = null
  lastTicks = ''
  return {
    areteToday: (now = new Date()) => JSON.parse(JSON.stringify(buildAreteToday(o, now))) as unknown,
    fromPraxis: (text) => {
      let key = text
      try {
        key = JSON.stringify({ ...(JSON.parse(text) as object), writtenAt: '' })
      } catch {
        // Not JSON: kept as it came, and read as no file.
      }
      if (key === handedKey) return false
      handedKey = key
      handed = text
      followPraxis()
      return true
    }
  }
}

export function startBridge(o: BridgeOptions): void {
  opts = o
  ownFile = process.env['ARETE_BRIDGE_FILE'] || path.join(o.dataDir, 'bridge', ARETE_FILE)
  praxisFile = praxisFilePath(o.appDataDir)
  praxisText = praxisFileText
  log('bridge', 'writing', ownFile)
  scheduleBridgeWrite()
  setInterval(scheduleBridgeWrite, REFRESH_MS).unref?.()
  setInterval(poll, POLL_MS).unref?.()
  setInterval(() => void morningLook(), MORNING_EVERY_MS).unref?.()
}
