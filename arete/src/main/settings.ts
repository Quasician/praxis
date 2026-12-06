// App settings, kept in settings.json in Arete's own data folder (never in the repo).
// API keys are encrypted with Electron's safeStorage (Windows DPAPI) and are
// never sent to the window: it only learns whether each key is saved.
import fs from 'node:fs'
import path from 'node:path'
import type { KeyVault } from './host.ts'
import { emptyPlan } from '../shared/logic.ts'
import { validHabit, type Habit } from '../shared/habits.ts'
import { validSickDay, type SickDay } from '../shared/sickDay.ts'
import { validAway, type Away } from '../shared/away.ts'
import { validGoal, type LiftGoal } from '../shared/goals.ts'
import { DEFAULT_ACTIVE_GOAL, DEFAULT_BEDTIME_GOAL, DEFAULT_SLEEP_GOAL, DEFAULT_WAKE_GOAL, validActiveGoal, validClock, validSleepGoal, validWeightGoal, type WeightGoal } from '../shared/targets.ts'
import { DEFAULT_STEP_KG, type Change, type ProgressionSettings } from '../shared/progression.ts'
import {
  ACTIVITY_KINDS,
  type AgeGroup,
  type RowingTrainingLevel,
  type SunLocation,
  type ThemeMode,
  type TypicalMinutes,
  SECRET_NAMES,
  type PublicSettings,
  type SecretName,
  type SettingsPatch,
  type SyncSource,
  type SyncStatus,
  type TrainingProgram,
  type WeeklyPlan
} from '../shared/types.ts'

interface StoredSettings {
  units: 'lb' | 'kg'
  typicalMinutes: TypicalMinutes
  ageGroup: AgeGroup
  rowingLevel: RowingTrainingLevel
  openAtLogin: boolean
  themeMode: ThemeMode
  sunLocation: SunLocation | null
  habits: Habit[]
  recoveryUntil: string | null
  /** 0.32: the last sick-day change (taken or taken back), from Arete or Praxis. */
  sick: SickDay | null
  /** Praxis 6.4: time away (a date range and the habits that rest), as Praxis last said, or null. */
  away: Away | null
  habitTasks: boolean
  liftGoals: LiftGoal[]
  progression: ProgressionSettings
  /** What the progression changed in Hevy, newest last. */
  progressLog: { at: string; changes: Change[] }[]
  /** Ids of wins already announced with a notification. */
  notifiedWins: string[]
  /** 0.28: this week's summary comment on the weekly review task in Todoist (updated in place), and what it said. */
  weekSummary: { weekStart: string; taskId: string; commentId: string; text: string } | null
  /** Monday of the last week whose review was put in Todoist. */
  lastReviewWeek: string | null
  plan: WeeklyPlan
  program: TrainingProgram | null
  secrets: Partial<Record<SecretName, string>>
  lastSync: Partial<Record<SyncSource, SyncStatus>>
  /** Withings' updatetime from the last sync (0: read everything next time). */
  withingsLastUpdate: number
  /** The day the Garmin key runs out, as you typed it from Garmin Connect (its API doesn't say). */
  garminKeyExpires: string | null
  weightGoal: WeightGoal | null
  sleepGoalMinutes: number
  /** 0.26: your Obsidian vault's folder (book notes go in its Books folder), or null. */
  vaultPath: string | null
  activeMinutesGoal: number
  bedtimeGoal: string
  wakeGoal: string
}

const DEFAULTS: StoredSettings = {
  units: 'lb',
  typicalMinutes: {},
  ageGroup: '20-29',
  rowingLevel: 'low',
  openAtLogin: true,
  themeMode: 'auto',
  sunLocation: null,
  habits: [],
  recoveryUntil: null,
  sick: null,
  away: null,
  habitTasks: true,
  liftGoals: [],
  progression: { enabled: false, stepKg: DEFAULT_STEP_KG, ranges: {} },
  progressLog: [],
  notifiedWins: [],
  weekSummary: null,
  lastReviewWeek: null,
  plan: emptyPlan(),
  program: null,
  secrets: {},
  lastSync: {},
  withingsLastUpdate: 0,
  garminKeyExpires: null,
  weightGoal: null,
  sleepGoalMinutes: DEFAULT_SLEEP_GOAL,
  vaultPath: null,
  activeMinutesGoal: DEFAULT_ACTIVE_GOAL,
  bedtimeGoal: DEFAULT_BEDTIME_GOAL,
  wakeGoal: DEFAULT_WAKE_GOAL
}

function validPlan(plan: unknown): plan is WeeklyPlan {
  return (
    Array.isArray(plan) &&
    plan.length === 7 &&
    plan.every((day) => Array.isArray(day) && day.every((k) => ACTIVITY_KINDS.includes(k)))
  )
}

function validTypicalMinutes(t: unknown): t is TypicalMinutes {
  return (
    typeof t === 'object' &&
    t !== null &&
    Object.entries(t).every(
      ([k, v]) => ACTIVITY_KINDS.includes(k as never) && Number.isInteger(v) && (v as number) > 0 && (v as number) <= 1440
    )
  )
}

function validHabits(h: unknown): h is Habit[] {
  return (
    Array.isArray(h) &&
    h.length <= 30 &&
    h.every((x) => validHabit(x) && ACTIVITY_KINDS.includes((x as Habit).kind)) &&
    new Set(h.map((x) => (x as Habit).id)).size === h.length
  )
}

function validGoals(g: unknown): g is LiftGoal[] {
  return Array.isArray(g) && g.length <= 20 && g.every(validGoal) && new Set(g.map((x) => (x as LiftGoal).id)).size === g.length
}

function validProgression(p: unknown): p is ProgressionSettings {
  const x = p as ProgressionSettings
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof x.enabled === 'boolean' &&
    typeof x.stepKg === 'number' &&
    x.stepKg > 0 &&
    x.stepKg <= 25 &&
    (x.recovery === undefined || typeof x.recovery === 'boolean') &&
    typeof x.ranges === 'object' &&
    x.ranges !== null &&
    Object.keys(x.ranges).length <= 200 &&
    Object.entries(x.ranges).every(
      ([k, r]) =>
        k.length <= 60 &&
        Array.isArray(r) &&
        r.length === 2 &&
        r.every((n) => Number.isInteger(n) && n >= 1 && n <= 50) &&
        r[0] < r[1]
    )
  )
}

function validSummary(v: unknown): v is NonNullable<StoredSettings['weekSummary']> {
  const x = v as Record<string, unknown> | null
  return !!x && typeof x === 'object' && ['weekStart', 'taskId', 'commentId', 'text'].every((k) => typeof x[k] === 'string' && (x[k] as string).length <= 4000)
}

function validDateOrNull(d: unknown): d is string | null {
  return d === null || d === undefined || (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
}

function validLocation(l: unknown): l is SunLocation | null {
  if (l === null) return true
  const loc = l as SunLocation
  return (
    typeof loc === 'object' &&
    typeof loc.lat === 'number' &&
    typeof loc.lon === 'number' &&
    Math.abs(loc.lat) <= 90 &&
    Math.abs(loc.lon) <= 180
  )
}

function validProgram(p: unknown): p is TrainingProgram | null {
  if (p === null) return true
  const prog = p as TrainingProgram
  return (
    typeof prog === 'object' &&
    typeof prog.name === 'string' &&
    prog.name.length <= 80 &&
    /^\d{4}-\d{2}-\d{2}$/.test(prog.start) &&
    Number.isInteger(prog.weeks) &&
    prog.weeks >= 1 &&
    prog.weeks <= 104 &&
    ACTIVITY_KINDS.includes(prog.kind)
  )
}

export class Settings {
  private data: StoredSettings

  /**
   * keys encrypts what setSecret saves: safeStorage in Arete's own window (hostElectron.ts). lent are keys the host
   * owns and hands over when asked (inside Praxis, its Todoist token): they are never stored here, and can't be set here.
   */
  constructor(
    private readonly file: string,
    private readonly keys: KeyVault,
    private readonly lent: Partial<Record<SecretName, () => string | null>> = {}
  ) {
    this.data = this.load()
  }

  private load(): StoredSettings {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<StoredSettings>
      return {
        units: parsed.units === 'kg' ? 'kg' : 'lb',
        typicalMinutes: validTypicalMinutes(parsed.typicalMinutes) ? parsed.typicalMinutes : {},
        ageGroup: parsed.ageGroup === '30-39' ? '30-39' : '20-29',
        rowingLevel: parsed.rowingLevel === 'high' ? 'high' : 'low',
        openAtLogin: parsed.openAtLogin !== false,
        themeMode: parsed.themeMode === 'light' || parsed.themeMode === 'dark' ? parsed.themeMode : 'auto',
        sunLocation: validLocation(parsed.sunLocation) ? (parsed.sunLocation ?? null) : null,
        habits: validHabits(parsed.habits) ? parsed.habits : [],
        recoveryUntil: validDateOrNull(parsed.recoveryUntil) ? (parsed.recoveryUntil ?? null) : null,
        sick: validSickDay(parsed.sick) ? parsed.sick : null,
        away: validAway(parsed.away) ? parsed.away : null,
        habitTasks: parsed.habitTasks !== false,
        liftGoals: validGoals(parsed.liftGoals) ? parsed.liftGoals : [],
        progression: validProgression(parsed.progression) ? parsed.progression : structuredClone(DEFAULTS.progression),
        progressLog: Array.isArray(parsed.progressLog) ? parsed.progressLog.slice(-30) : [],
        notifiedWins: Array.isArray(parsed.notifiedWins) ? parsed.notifiedWins.filter((x) => typeof x === 'string').slice(-300) : [],
        weekSummary: validSummary(parsed.weekSummary) ? parsed.weekSummary : null,
        lastReviewWeek: validDateOrNull(parsed.lastReviewWeek) ? (parsed.lastReviewWeek ?? null) : null,
        plan: validPlan(parsed.plan) ? parsed.plan : emptyPlan(),
        program: validProgram(parsed.program) ? (parsed.program ?? null) : null,
        secrets: parsed.secrets ?? {},
        lastSync: parsed.lastSync ?? {},
        withingsLastUpdate: Number.isFinite(parsed.withingsLastUpdate) && (parsed.withingsLastUpdate as number) >= 0 ? (parsed.withingsLastUpdate as number) : 0,
        garminKeyExpires: validDateOrNull(parsed.garminKeyExpires) ? (parsed.garminKeyExpires ?? null) : null,
        weightGoal: validWeightGoal(parsed.weightGoal) ? parsed.weightGoal : null,
        sleepGoalMinutes: validSleepGoal(parsed.sleepGoalMinutes) ? parsed.sleepGoalMinutes : DEFAULT_SLEEP_GOAL,
        vaultPath: typeof parsed.vaultPath === 'string' && parsed.vaultPath.length <= 500 ? parsed.vaultPath : null,
        activeMinutesGoal: validActiveGoal(parsed.activeMinutesGoal) ? parsed.activeMinutesGoal : DEFAULT_ACTIVE_GOAL,
        bedtimeGoal: validClock(parsed.bedtimeGoal) ? parsed.bedtimeGoal : DEFAULT_BEDTIME_GOAL,
        wakeGoal: validClock(parsed.wakeGoal) ? parsed.wakeGoal : DEFAULT_WAKE_GOAL
      }
    } catch {
      return structuredClone(DEFAULTS)
    }
  }

  /** 0.30: while a backup is restored, nothing is saved (Arete restarts on the restored file). */
  private held = false
  hold(on: boolean): void {
    this.held = on
    if (!on) this.save()
  }

  private save(): void {
    if (this.held) return
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2))
    fs.renameSync(tmp, this.file)
  }

  get units() {
    return this.data.units
  }
  get openAtLogin() {
    return this.data.openAtLogin
  }
  get plan() {
    return this.data.plan
  }
  /** The weight goal with its starting point (worked out from your weigh-ins when you set it), or null to clear it. */
  setWeightGoal(goal: WeightGoal | null): void {
    if (goal !== null && !validWeightGoal(goal)) throw new Error('Pick a target weight and a date after today')
    this.data.weightGoal = goal
    this.save()
  }

  get program() {
    return this.data.program
  }

  public(): PublicSettings {
    const secrets = Object.fromEntries(SECRET_NAMES.map((n) => [n, Object.hasOwn(this.lent, n) ? !!this.getSecret(n) : !!this.data.secrets[n]])) as Record<
      SecretName,
      boolean
    >
    return {
      units: this.data.units,
      typicalMinutes: this.data.typicalMinutes,
      ageGroup: this.data.ageGroup,
      rowingLevel: this.data.rowingLevel,
      openAtLogin: this.data.openAtLogin,
      themeMode: this.data.themeMode,
      sunLocation: this.data.sunLocation,
      habits: this.data.habits,
      recoveryUntil: this.data.recoveryUntil,
      sick: this.data.sick,
      away: this.data.away,
      habitTasks: this.data.habitTasks,
      liftGoals: this.data.liftGoals,
      progression: this.data.progression,
      progressLog: this.data.progressLog,
      plan: this.data.plan,
      program: this.data.program,
      secrets,
      canEncrypt: this.keys.available(),
      lastSync: this.data.lastSync,
      garminKeyExpires: this.data.garminKeyExpires,
      weightGoal: this.data.weightGoal,
      sleepGoalMinutes: this.data.sleepGoalMinutes,
      vaultPath: this.data.vaultPath,
      activeMinutesGoal: this.data.activeMinutesGoal,
      bedtimeGoal: this.data.bedtimeGoal,
      wakeGoal: this.data.wakeGoal
    }
  }

  update(patch: SettingsPatch): void {
    if (patch.units !== undefined) {
      if (patch.units !== 'lb' && patch.units !== 'kg') throw new Error('Invalid units')
      this.data.units = patch.units
    }
    if (patch.typicalMinutes !== undefined) {
      if (!validTypicalMinutes(patch.typicalMinutes)) throw new Error('Invalid session lengths')
      this.data.typicalMinutes = patch.typicalMinutes
    }
    if (patch.ageGroup !== undefined) {
      if (patch.ageGroup !== '20-29' && patch.ageGroup !== '30-39') throw new Error('Invalid age group')
      this.data.ageGroup = patch.ageGroup
    }
    if (patch.rowingLevel !== undefined) {
      if (patch.rowingLevel !== 'low' && patch.rowingLevel !== 'high') throw new Error('Invalid training level')
      this.data.rowingLevel = patch.rowingLevel
    }
    if (patch.openAtLogin !== undefined) {
      if (typeof patch.openAtLogin !== 'boolean') throw new Error('Invalid start-up setting')
      this.data.openAtLogin = patch.openAtLogin
    }
    if (patch.themeMode !== undefined) {
      if (!['auto', 'light', 'dark'].includes(patch.themeMode)) throw new Error('Invalid theme')
      this.data.themeMode = patch.themeMode
    }
    if (patch.sunLocation !== undefined) {
      if (!validLocation(patch.sunLocation)) throw new Error('Invalid location')
      this.data.sunLocation = patch.sunLocation
    }
    if (patch.habits !== undefined) {
      if (!validHabits(patch.habits)) throw new Error('Invalid habits')
      this.data.habits = patch.habits
    }
    if (patch.recoveryUntil !== undefined) {
      if (!validDateOrNull(patch.recoveryUntil)) throw new Error('Invalid recovery date')
      this.data.recoveryUntil = patch.recoveryUntil
    }
    if (patch.habitTasks !== undefined) {
      if (typeof patch.habitTasks !== 'boolean') throw new Error('Invalid Todoist setting')
      this.data.habitTasks = patch.habitTasks
    }
    if (patch.liftGoals !== undefined) {
      if (!validGoals(patch.liftGoals)) throw new Error('Invalid goals')
      this.data.liftGoals = patch.liftGoals
    }
    if (patch.progression !== undefined) {
      if (!validProgression(patch.progression)) throw new Error('Invalid progression settings')
      this.data.progression = patch.progression
    }
    if (patch.plan !== undefined) {
      if (!validPlan(patch.plan)) throw new Error('Invalid weekly plan')
      this.data.plan = patch.plan
    }
    if (patch.program !== undefined) {
      if (!validProgram(patch.program)) throw new Error('Invalid program')
      this.data.program = patch.program
    }
    if (patch.vaultPath !== undefined) {
      if (patch.vaultPath !== null && (typeof patch.vaultPath !== 'string' || !patch.vaultPath.trim() || patch.vaultPath.length > 500)) throw new Error('Invalid vault folder')
      this.data.vaultPath = patch.vaultPath === null ? null : patch.vaultPath.trim()
    }
    if (patch.sleepGoalMinutes !== undefined) {
      if (!validSleepGoal(patch.sleepGoalMinutes)) throw new Error('Pick a sleep goal between 5 and 11 hours')
      this.data.sleepGoalMinutes = patch.sleepGoalMinutes
    }
    if (patch.activeMinutesGoal !== undefined) {
      if (!validActiveGoal(patch.activeMinutesGoal)) throw new Error('Pick an active-minutes goal between 30 and 2,000 a week')
      this.data.activeMinutesGoal = patch.activeMinutesGoal
    }
    if (patch.bedtimeGoal !== undefined) {
      if (!validClock(patch.bedtimeGoal)) throw new Error('Invalid bedtime')
      this.data.bedtimeGoal = patch.bedtimeGoal
    }
    if (patch.wakeGoal !== undefined) {
      if (!validClock(patch.wakeGoal)) throw new Error('Invalid wake-up time')
      this.data.wakeGoal = patch.wakeGoal
    }
    if (patch.garminKeyExpires !== undefined) {
      if (!validDateOrNull(patch.garminKeyExpires)) throw new Error('Invalid date for the Garmin key')
      this.data.garminKeyExpires = patch.garminKeyExpires
    }
    this.save()
  }

  setSecret(name: SecretName, value: string | null): void {
    if (!SECRET_NAMES.includes(name)) throw new Error('Unknown key')
    if (Object.hasOwn(this.lent, name)) throw new Error('That key comes from Praxis: change it there.')
    if (value === null || value.trim() === '') {
      delete this.data.secrets[name]
    } else {
      if (!this.keys.available()) {
        throw new Error('Windows encryption is unavailable, so the key was not saved.')
      }
      this.data.secrets[name] = this.keys.encrypt(value.trim()).toString('base64')
    }
    this.save()
  }

  /** Decrypted key for use in the main process only. */
  getSecret(name: SecretName): string | null {
    const lent = this.lent[name]
    if (lent) {
      try {
        return lent() || null
      } catch {
        return null
      }
    }
    const stored = this.data.secrets[name]
    if (!stored) return null
    try {
      return this.keys.decrypt(Buffer.from(stored, 'base64'))
    } catch {
      return null
    }
  }

  get habits() {
    return this.data.habits
  }
  get vaultPath() {
    return this.data.vaultPath
  }
  get recoveryUntil() {
    return this.data.recoveryUntil
  }
  get sick() {
    return this.data.sick
  }
  /** 0.32: a sick day taken or taken back, with the habits' pauses that go with it, in one save. */
  setSick(sick: SickDay, habits: Habit[]): void {
    if (!validSickDay(sick) || !validHabits(habits)) throw new Error('Invalid sick day')
    this.data.sick = sick
    this.data.habits = habits
    this.save()
  }
  get away() {
    return this.data.away
  }
  /** Praxis 6.4: time away set or changed (null: none), with the habits' pauses that go with it, in one save. */
  setAway(away: Away | null, habits: Habit[]): void {
    if ((away !== null && !validAway(away)) || !validHabits(habits)) throw new Error('Invalid time away')
    this.data.away = away
    this.data.habits = habits
    this.save()
  }
  get habitTasks() {
    return this.data.habitTasks
  }
  get liftGoals() {
    return this.data.liftGoals
  }
  get progression() {
    return this.data.progression
  }
  recordProgression(changes: Change[]): void {
    this.data.progressLog = [...this.data.progressLog, { at: new Date().toISOString(), changes }].slice(-30)
    this.save()
  }
  get weekSummary() {
    return this.data.weekSummary
  }
  setWeekSummary(v: StoredSettings['weekSummary']): void {
    this.data.weekSummary = v
    this.save()
  }
  wasNotified(id: string): boolean {
    return this.data.notifiedWins.includes(id)
  }
  markNotified(ids: string[]): void {
    if (ids.length === 0) return
    this.data.notifiedWins = [...this.data.notifiedWins, ...ids].slice(-300)
    this.save()
  }
  get lastReviewWeek() {
    return this.data.lastReviewWeek
  }
  setLastReviewWeek(week: string): void {
    this.data.lastReviewWeek = week
    this.save()
  }

  get withingsLastUpdate() {
    return this.data.withingsLastUpdate
  }
  setWithingsLastUpdate(t: number): void {
    this.data.withingsLastUpdate = Number.isFinite(t) && t >= 0 ? Math.floor(t) : 0
    this.save()
  }

  /** Forget a source's last sync (after disconnecting it). */
  clearSync(source: SyncSource): void {
    delete this.data.lastSync[source]
    this.save()
  }

  recordSync(source: SyncSource, status: SyncStatus): void {
    this.data.lastSync[source] = status
    this.save()
  }
}
