// Types shared by the main process, the preload bridge and the window.
import type { Night } from './readiness.ts'
import type { WeightGoal } from './targets.ts'
import type { Habit } from './habits.ts'
import type { SickDay } from './sickDay.ts'
import type { Away } from './away.ts'
import type { LiftGoal } from './goals.ts'
import type { Change, ProgressionSettings } from './progression.ts'
import type { Recovery } from './recovery.ts'
import type { AreteDay, BridgeTraining, BridgeWeek } from './bridge.ts'

export const ACTIVITY_KINDS = [
  'lift',
  'row',
  'climb',
  'hike',
  'run',
  'walk',
  'other',
  'stretch',
  'meditate',
  'art',
  'music',
  'piano',
  'read'
] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

/** Physical training: the weekly plan, typical lengths and active minutes use these. */
export const TRAINING_KINDS = ['lift', 'row', 'climb', 'hike', 'run', 'walk', 'other'] as const satisfies readonly ActivityKind[]

/** Practices that count toward habits but not toward active minutes. */
export function isTraining(kind: ActivityKind): boolean {
  return (TRAINING_KINDS as readonly string[]).includes(kind)
}

export const KIND_LABELS: Record<ActivityKind, string> = {
  lift: 'Lift',
  row: 'Row',
  climb: 'Climb',
  hike: 'Hike',
  run: 'Run',
  walk: 'Walk',
  other: 'Other',
  stretch: 'Stretch',
  meditate: 'Meditate',
  art: 'Art',
  music: 'Music',
  piano: 'Piano',
  read: 'Read'
}

/** habit: a check-in from a habit (ticked in Arete, Todoist or Praxis). */
export type ActivitySource = 'manual' | 'habit' | 'hevy' | 'concept2' | 'garmin'

export interface Activity {
  id: number
  kind: ActivityKind
  source: ActivitySource
  externalId: string | null
  /** Local calendar date, YYYY-MM-DD. */
  date: string
  /** ISO timestamp when known. */
  startedAt: string | null
  title: string | null
  durationSec: number | null
  distanceM: number | null
  /** Source-specific numbers, e.g. rowing pace or lifting volume. */
  detail: ActivityDetail
}

/** Best set of one exercise in one Hevy workout. */
export interface LiftSummary {
  name: string
  templateId: string | null
  /** Working sets (warm-ups excluded). */
  sets: number
  /** Best estimated one-rep max in kg (Epley), or null for bodyweight-only work. */
  bestE1rmKg: number | null
  /** Heaviest working weight in kg, or null for bodyweight-only work. */
  topWeightKg: number | null
  /** Most reps in a single working set. */
  bestReps: number
  /** Longest timed set in seconds (holds, hangs, planks), if any. */
  bestSeconds?: number
  /** Each working set, in order: weight in kg, reps, seconds (null where not logged). */
  workSets?: { kg: number | null; reps: number | null; sec: number | null }[]
}

export interface ActivityDetail {
  paceSecPer500?: number
  avgHeartRate?: number
  strokeRate?: number
  workoutType?: string
  calories?: number
  exercises?: number
  sets?: number
  volumeKg?: number
  /** Per-exercise bests, for strength charts. */
  lifts?: LiftSummary[]
  /** Which version of the per-exercise detail this was imported with. */
  liftsVersion?: number
}

export interface NewActivity {
  kind: ActivityKind
  date: string
  title?: string | null
  durationSec?: number | null
  distanceM?: number | null
}

export interface WeightEntry {
  id: number
  date: string
  measuredAt: string
  kg: number
  fatPct: number | null
  source: 'manual' | 'withings'
}

export interface NewWeight {
  date: string
  kg: number
  fatPct?: number | null
}

export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const
export type MealSlot = (typeof MEAL_SLOTS)[number]
export type Portion = 'small' | 'normal' | 'large'

export interface Meal {
  id: number
  date: string
  slot: MealSlot
  description: string
  portion: Portion
  kcal: number | null
  proteinG: number | null
  source: 'plan' | 'manual' | 'estimate'
  /** Range around an estimate, when the calories were estimated. */
  kcalLow: number | null
  kcalHigh: number | null
  /** What the estimate assumed, in a few words. */
  note: string | null
}

export interface NewMeal {
  date: string
  slot: MealSlot
  description: string
  portion: Portion
  kcal?: number | null
  proteinG?: number | null
  /** 0.15: logged with one tap from the grocery plan's menu. */
  fromPlan?: boolean
}

/** Index 0 is Monday, 6 is Sunday. */
export type WeeklyPlan = ActivityKind[][]

export interface TrainingProgram {
  name: string
  /** YYYY-MM-DD of the program's first day. */
  start: string
  weeks: number
  kind: ActivityKind
}

export type Units = 'lb' | 'kg'

/** Age groups with VO2max reference percentiles (FRIEND registry, men). */
export type AgeGroup = '20-29' | '30-39'

/** Concept2's VO2max formula differs for highly trained rowers. */
export type RowingTrainingLevel = 'low' | 'high'

/** auto: colours follow the time of day; light or dark: fixed. */
export type ThemeMode = 'auto' | 'light' | 'dark'

/** Used only to work out sunrise and sunset for the lighting. */
export interface SunLocation {
  lat: number
  lon: number
}

/** Typical minutes for sessions logged without a duration, by activity type. */
export type TypicalMinutes = Partial<Record<ActivityKind, number>>

export const SECRET_NAMES = ['hevy', 'concept2', 'anthropic', 'todoist', 'withingsClientId', 'withingsSecret', 'withingsToken', 'garmin'] as const
/** Keys you type in. The Withings sign-in token is kept by Arete itself and can't be set from the window. */
export const TYPED_SECRETS: SecretName[] = ['hevy', 'concept2', 'anthropic', 'todoist', 'withingsClientId', 'withingsSecret', 'garmin']
export type SecretName = (typeof SECRET_NAMES)[number]

/** How meal estimates reach Claude: Claude Code on this PC first, else an Anthropic API key. */
export interface ClaudeStatus {
  claudeCode: { installed: boolean; loggedIn: boolean; version: string }
  apiKey: boolean
  via: 'claude-code' | 'api' | null
}

export type SyncSource = 'hevy' | 'concept2' | 'todoist' | 'withings' | 'garmin'

/** How each connection is named wherever Arete shows it (every source must have one). */
export const SOURCE_NAMES: Record<SyncSource, string> = {
  hevy: 'Hevy',
  concept2: 'Concept2',
  todoist: 'Todoist',
  withings: 'Withings',
  garmin: 'Garmin'
}

export interface SyncStatus {
  at: string
  ok: boolean
  message: string
}

export interface PublicSettings {
  units: Units
  typicalMinutes: TypicalMinutes
  ageGroup: AgeGroup
  rowingLevel: RowingTrainingLevel
  /** Start Arete when Windows starts. */
  openAtLogin: boolean
  themeMode: ThemeMode
  /** Null means a rough guess from the time zone. */
  sunLocation: SunLocation | null
  habits: Habit[]
  /** While today is on or before this date, habits ask only for their minimum version. */
  recoveryUntil: string | null
  /** 0.32: the last sick-day change; today is a sick day when its date is today and it's on. */
  sick: SickDay | null
  /** Praxis 6.4: time away, as Praxis last said (the range and the habits that rest), or null. */
  away: Away | null
  /** Take habits from @habit tasks in Todoist and keep them in step. Needs a Todoist token. */
  habitTasks: boolean
  /** Strength goals, read from Hevy. */
  liftGoals: LiftGoal[]
  /** Week-to-week progression written into Hevy routines. */
  progression: ProgressionSettings
  progressLog: { at: string; changes: Change[] }[]
  plan: WeeklyPlan
  program: TrainingProgram | null
  /** Which keys are saved. The keys themselves never leave the main process. */
  secrets: Record<SecretName, boolean>
  canEncrypt: boolean
  lastSync: Partial<Record<SyncSource, SyncStatus>>
  /** The day your Garmin Personal API key runs out, as Garmin showed it when you made it (Garmin's API doesn't say). */
  garminKeyExpires: string | null
  /** Where you should be: drawn as dashed guide lines on the charts. */
  weightGoal: WeightGoal | null
  sleepGoalMinutes: number
  /** 0.26: your Obsidian vault's folder, or null. */
  vaultPath: string | null
  activeMinutesGoal: number
  /** When you aim to fall asleep and wake up, "HH:MM". */
  bedtimeGoal: string
  wakeGoal: string
}

export interface SettingsPatch {
  units?: Units
  typicalMinutes?: TypicalMinutes
  ageGroup?: AgeGroup
  rowingLevel?: RowingTrainingLevel
  openAtLogin?: boolean
  themeMode?: ThemeMode
  sunLocation?: SunLocation | null
  habits?: Habit[]
  recoveryUntil?: string | null
  habitTasks?: boolean
  liftGoals?: LiftGoal[]
  progression?: ProgressionSettings
  plan?: WeeklyPlan
  program?: TrainingProgram | null
  garminKeyExpires?: string | null
  /** Target and date; Arete starts the line from your trend weight today. Null clears it. */
  weightGoal?: { targetKg: number; by: string } | null
  sleepGoalMinutes?: number
  activeMinutesGoal?: number
  bedtimeGoal?: string
  wakeGoal?: string
  vaultPath?: string | null
}

export interface DayView {
  date: string
  planned: ActivityKind[]
  /** Planned kinds that have at least one matching activity that day. */
  plannedDone: ActivityKind[]
  activities: Activity[]
}

export interface WeekView {
  weekStart: string
  days: DayView[]
  plannedCount: number
  plannedDoneCount: number
  program: { name: string; week: number; total: number; kind: ActivityKind } | null
}

export interface SyncReport {
  results: Partial<Record<SyncSource, SyncStatus>>
}

export interface ImportResult {
  fileName: string
  /** Weigh-ins found in the file. */
  total: number
  added: number
  updated: number
  /** Date range of the weigh-ins in the file. */
  from: string | null
  to: string | null
}

export interface AppInfo {
  version: string
  /** False when running from source, where updates and start-up launch don't apply. */
  packaged: boolean
}

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  /** 0.33, Mac only: a newer version is out; the Mac copy can't install it itself, so this is where to download it. */
  | { state: 'available'; version: string; url: string }
  | { state: 'latest'; checkedAt: string }
  | { state: 'error'; message: string }
  | { state: 'unavailable' }

/** The API the window can call, exposed by the preload script as window.arete. */
export interface AreteApi {
  appInfo(): Promise<AppInfo>
  /** When Praxis last wrote its bridge file (any day), or null when there's no file. */
  praxisSeen(): Promise<{ writtenAt: string | null }>
  /** Today as Praxis shows it: habits with their task ids, today's sessions, readiness, program week, routine targets. */
  dayView(): Promise<AreteDay>
  /** The habit review (and the body) for the last full week, this week on Sundays; null with no active habits. */
  weekReview(): Promise<BridgeWeek | null>
  /** The last four weeks of training and sleep, the weekly plan and the program, for Praxis's weekly planner. */
  trainingHistory(): Promise<BridgeTraining>
  /**
   * A habit's task ticked in Praxis (the combined app): done or its tiny version is logged at once; the task is closed
   * in Todoist by the habit sync, now or on its next pass. The first tick of a habit each day counts.
   */
  tickHabitTask(taskId: string, how: 'done' | 'tiny' | 'skip'): Promise<void>
  /** Takes a tick back: its check-in goes; `movedOn` says the task had already been closed in Todoist. */
  undoHabitTick(taskId: string): Promise<{ undone: boolean; movedOn: boolean }>
  /** Syncs now unless a sync was asked for in the last three minutes. */
  syncIfStale(): Promise<{ started: boolean }>
  getSettings(): Promise<PublicSettings>
  updateSettings(patch: SettingsPatch): Promise<PublicSettings>
  setSecret(name: SecretName, value: string | null): Promise<PublicSettings>
  /** Opens Withings' sign-in in the browser; resolves once you've signed in (and the first sync has run). */
  connectWithings(): Promise<PublicSettings>
  disconnectWithings(): Promise<PublicSettings>

  getWeek(weekStart: string): Promise<WeekView>
  listActivities(from: string, to: string): Promise<Activity[]>
  addActivity(input: NewActivity): Promise<Activity>
  deleteActivity(id: number): Promise<void>

  listWeights(from: string, to: string): Promise<WeightEntry[]>
  addWeight(input: NewWeight): Promise<WeightEntry>
  deleteWeight(id: number): Promise<void>
  /** Opens a file picker for a Withings export. Resolves to null if cancelled. */
  importWithings(): Promise<ImportResult | null>

  listMeals(date: string): Promise<Meal[]>
  listMealsRange(from: string, to: string): Promise<Meal[]>
  /** Estimates calories and protein from the meal's description. Needs an Anthropic key. */
  estimateMeal(id: number): Promise<Meal>
  claudeStatus(fresh?: boolean): Promise<ClaudeStatus>
  listNights(from: string, to: string): Promise<Night[]>
  addMeal(input: NewMeal): Promise<Meal>
  deleteMeal(id: number): Promise<void>
  /** 0.15: the grocery plan's meals for a day (from the @arete-menu Todoist task). Empty without a Todoist token. */
  plannedMeals(date: string): Promise<import('./menu.ts').PlannedMeal[]>
  /** 0.36: the week's meal plan from a day on, each meal with its cooking instructions (the @cook-day task that makes it). */
  mealPlan(from: string): Promise<import('./menu.ts').PlanDay[]>
  /** 0.19: ate, skipped, more of this or not again, as a comment on the menu task for the grocery autopilot. */
  mealFeedback(input: { taskId: string; date: string; slot: string; description: string; verdict: import('./menu.ts').Verdict }): Promise<import('./menu.ts').PlannedMeal>
  /** 0.20: a one-tap reason for a planned meal, on or off. */
  mealReason(input: { taskId: string; date: string; slot: string; reason: import('./menu.ts').Reason; on: boolean }): Promise<import('./menu.ts').PlannedMeal>

  getUpdateStatus(): Promise<UpdateStatus>
  checkForUpdates(): Promise<UpdateStatus>
  /** Quits, installs the downloaded update and reopens Arete. On a Mac, opens the new version's download instead. */
  installUpdate(): Promise<void>
  onUpdateStatus(callback: (status: UpdateStatus) => void): () => void

  /** 0.24: the reading plan from Todoist (cached ten minutes unless fresh). */
  readingPlan(fresh?: boolean): Promise<import('./reading.ts').ReadingView>
  /** 0.26: keeps a passage in the book's note in your Obsidian vault (made from your template the first time). */
  keepLine(input: { taskId: string; text: string; page?: string }): Promise<{ note: string }>
  /** 0.26: opens the book's note in Obsidian (making it first if needed). */
  openBookNote(taskId: string): Promise<void>
  /** 0.24: ticks a book's task in Todoist. */
  finishBook(taskId: string): Promise<void>
  /**
   * 0.25: adds a book or changes the plan (move, remove, reorder rounds, move dates) in Todoist. An add whose title is
   * already in the list fails with a message starting "DUPLICATE:" unless allowDuplicate is set.
   */
  editReading(edit: import('./readingEdit.ts').PlanEdit, opts?: import('./readingEdit.ts').EditOptions): Promise<{ changed: number; summary: string }>
  /** 0.24: labels the recurring reading task @habit, so Arete tracks the sessions as a habit. */
  trackReading(taskId: string): Promise<PublicSettings>

  /** Logs a habit as done today (full or minimum version) and ticks its Todoist task. */
  logHabit(habitId: string, version: 'full' | 'minimum'): Promise<Activity>
  /** 0.27: restart a lapsed habit (today, or from a later day such as next Monday), or retire it on purpose. */
  keepHabit(habitId: string, action: 'restart' | 'retire', from?: string): Promise<PublicSettings>
  /** 0.32: take today as a sick day (habits set aside, Praxis clears the day), or take it back. */
  setSickDay(on: boolean): Promise<PublicSettings>
  /** Praxis 6.4: time away from Praxis: these habits rest from `from` to `to` (no misses), or null for none. */
  setAway(away: Away | null): Promise<PublicSettings>
  /** Starts a habit from the "Up next" queue, giving its Todoist task these days and time. */
  startHabit(
    habitId: string,
    plan: { days: number[]; time: string | null; startDate: string; fullMinutes: number }
  ): Promise<PublicSettings>

  /** Names of every exercise in your Hevy routines, logged or not. */
  routineExercises(): Promise<string[]>
  /** Next targets for every routine exercise, worked out from Hevy, without changing anything. */
  previewProgression(): Promise<{ changes: Change[]; routines: number; held: Change[]; recovery: Recovery | null }>
  /** Writes the next targets into the Hevy routines now. */
  applyProgression(): Promise<Change[]>

  /** Puts the version, settings (nothing private) and recent log on the clipboard, for help with problems. */
  copyDiagnostics(): Promise<boolean>

  /** 0.30: the backup folder, the last copy and the copies there are. */
  getBackups(): Promise<import('./backup.ts').BackupState>
  /** Sets the backup folder (and makes a copy at once), or turns backups off with null. */
  setBackupFolder(folder: string | null): Promise<import('./backup.ts').BackupState>
  /** Picks the backup folder in Windows' folder picker (and makes a copy at once). */
  chooseBackupFolder(): Promise<import('./backup.ts').BackupState>
  backUpNow(): Promise<import('./backup.ts').BackupState>
  /** 0.33: keep this computer's data over the newer copy your other computer made (it stops being offered). */
  keepThisData(): Promise<import('./backup.ts').BackupState>
  /** Replaces the database and settings with a copy's (confirm must be "restore"), then restarts Arete. */
  restoreBackup(name: string, confirm: string): Promise<{ restarting: true }>
  /** 0.34: whether Arete has moved into Praxis (quiet: it changes nothing), and since when. */
  ownerState(): Promise<{ quiet: boolean; since: string | null }>
  /** 0.34: takes the outside writes back from Praxis ("Use Arete again"). */
  useAreteAgain(): Promise<{ quiet: boolean; since: string | null }>
  /** Records an error from the window in Arete's log. */
  logWindowError(message: string): Promise<void>

  syncNow(): Promise<SyncReport>
  onSynced(callback: (report: SyncReport) => void): () => void
}
