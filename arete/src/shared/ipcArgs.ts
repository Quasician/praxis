// The arguments of every call the window makes to the main process (window.arete.*), checked before the handler runs.
// The window is Arete's own page, but a schema per channel is the standard Electron hardening, and it also catches an
// agent's mistake when an API signature changes on one side only. What you type (a meal, a title, a passage) is only
// checked for its type here: its length and range stay the repo's to judge, with its own plain messages. Every channel in ipc.ts and backupIpc.ts must have
// an entry here (tests/ipcArgs.test.ts checks), and a call whose arguments don't fit is refused with the field's name.
import * as v from 'valibot'
import { ACTIVITY_KINDS, MEAL_SLOTS, SECRET_NAMES } from './types.ts'
import { REASONS, VERDICTS } from './menu.ts'
import { finite, plainObject } from './validate.ts'

const none = v.tuple([])
const ymd = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/, 'a YYYY-MM-DD date'))
const rowId = v.pipe(v.number(), v.integer(), v.minValue(1))
const taskId = v.pipe(v.string(), v.minLength(1), v.maxLength(100))
const text = (max: number) => v.pipe(v.string(), v.maxLength(max))
const maybe = <S extends v.GenericSchema>(s: S) => v.nullish(s)
const range = v.tuple([ymd, ymd])
const flag = v.tuple([v.optional(v.boolean())])
/** A number typed into a form. It may be NaN (an empty or odd field): the repo says which value is wrong, in plain words. */
const typed = v.custom<number>((x) => typeof x === 'number', 'a number')

/** Settings the window can change: each key's own type (the nested habits, plan and program are checked as lists and objects). */
const SettingsPatch = v.pipe(plainObject, v.looseObject({
  units: v.optional(v.picklist(['lb', 'kg'])),
  typicalMinutes: v.optional(v.record(v.string(), finite)),
  ageGroup: v.optional(v.picklist(['20-29', '30-39'])),
  rowingLevel: v.optional(v.picklist(['low', 'high'])),
  openAtLogin: v.optional(v.boolean()),
  themeMode: v.optional(v.picklist(['auto', 'light', 'dark'])),
  sunLocation: v.optional(v.nullable(v.object({ lat: v.pipe(finite, v.minValue(-90), v.maxValue(90)), lon: v.pipe(finite, v.minValue(-180), v.maxValue(180)) }))),
  habits: v.optional(v.array(plainObject)),
  recoveryUntil: v.optional(v.nullable(ymd)),
  habitTasks: v.optional(v.boolean()),
  liftGoals: v.optional(v.array(plainObject)),
  progression: v.optional(plainObject),
  plan: v.optional(plainObject),
  program: v.optional(v.nullable(plainObject)),
  garminKeyExpires: v.optional(v.nullable(ymd)),
  weightGoal: v.optional(v.nullable(v.object({ targetKg: v.pipe(finite, v.minValue(20), v.maxValue(400)), by: ymd }))),
  sleepGoalMinutes: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(24 * 60))),
  activeMinutesGoal: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(24 * 60))),
  bedtimeGoal: v.optional(text(10)),
  wakeGoal: v.optional(text(10)),
  vaultPath: v.optional(v.nullable(text(1000)))
}))

const NewActivity = v.looseObject({
  kind: v.picklist(ACTIVITY_KINDS),
  date: ymd,
  title: maybe(v.string()),
  durationSec: maybe(typed),
  distanceM: maybe(typed)
})
const NewWeight = v.looseObject({ date: ymd, kg: typed, fatPct: maybe(typed) })
const NewMeal = v.looseObject({
  date: ymd,
  slot: v.picklist(MEAL_SLOTS),
  description: v.string(),
  portion: v.picklist(['small', 'normal', 'large']),
  kcal: maybe(typed),
  proteinG: maybe(typed),
  fromPlan: v.optional(v.boolean())
})

const BookFields = v.looseObject({
  title: v.string(),
  type: v.picklist(['fiction', 'nonfiction', 'other']),
  note: v.nullable(v.string()),
  start: v.optional(v.nullable(ymd)),
  finishBy: v.optional(v.nullable(ymd))
})
const BookPlace = v.variant('kind', [
  v.object({ kind: v.literal('round'), n: v.pipe(v.number(), v.integer()) }),
  v.object({ kind: v.literal('new'), after: v.pipe(v.number(), v.integer()) }),
  v.object({ kind: v.literal('off') })
])
const PlanEdit = v.variant('op', [
  v.object({ op: v.literal('add'), book: BookFields, place: BookPlace, allowDuplicate: v.optional(v.boolean()) }),
  v.object({ op: v.literal('update'), id: taskId, book: v.partial(BookFields), place: v.optional(BookPlace) }),
  v.object({ op: v.literal('remove'), id: taskId }),
  v.object({ op: v.literal('moveRound'), n: v.pipe(v.number(), v.integer()), dir: v.picklist([-1, 1]) }),
  v.object({ op: v.literal('startRound'), n: v.pipe(v.number(), v.integer()), date: ymd }),
  v.object({ op: v.literal('tidy') })
])

/** Every channel's arguments, as a tuple. */
export const IPC_ARGS = {
  appInfo: none,
  praxisSeen: none,
  dayView: none,
  weekReview: none,
  trainingHistory: none,
  tickHabitTask: v.tuple([taskId, v.picklist(['done', 'tiny', 'skip'])]),
  undoHabitTick: v.tuple([taskId]),
  syncIfStale: none,
  getUpdateStatus: none,
  checkForUpdates: none,
  installUpdate: none,
  getSettings: none,
  updateSettings: v.tuple([SettingsPatch]),
  setSecret: v.tuple([v.picklist(SECRET_NAMES), v.nullable(text(5000))]),
  connectWithings: none,
  disconnectWithings: none,
  getWeek: v.tuple([ymd]),
  listActivities: range,
  addActivity: v.tuple([NewActivity]),
  deleteActivity: v.tuple([rowId]),
  listWeights: range,
  addWeight: v.tuple([NewWeight]),
  deleteWeight: v.tuple([rowId]),
  importWithings: none,
  listMeals: v.tuple([ymd]),
  listMealsRange: range,
  estimateMeal: v.tuple([rowId]),
  claudeStatus: flag,
  listNights: range,
  addMeal: v.tuple([NewMeal]),
  plannedMeals: v.tuple([ymd]),
  mealPlan: v.tuple([ymd]),
  mealFeedback: v.tuple([v.looseObject({ taskId, date: ymd, slot: text(40), description: v.string(), verdict: v.picklist(VERDICTS) })]),
  mealReason: v.tuple([v.looseObject({ taskId, date: ymd, slot: text(40), reason: v.picklist(REASONS), on: v.boolean() })]),
  deleteMeal: v.tuple([rowId]),
  readingPlan: flag,
  keepLine: v.tuple([v.looseObject({ taskId, text: v.string(), page: v.optional(v.string()) })]),
  openBookNote: v.tuple([taskId]),
  editReading: v.tuple([PlanEdit, v.optional(v.object({ chain: v.optional(v.boolean()) }))]),
  finishBook: v.tuple([taskId]),
  trackReading: v.tuple([taskId]),
  logHabit: v.tuple([taskId, v.picklist(['full', 'minimum'])]),
  keepHabit: v.tuple([taskId, v.picklist(['restart', 'retire']), v.optional(ymd)]),
  setSickDay: v.tuple([v.boolean()]),
  setAway: v.tuple([v.nullable(v.object({ from: ymd, to: ymd, habits: v.pipe(v.array(taskId), v.maxLength(100)) }))]),
  startHabit: v.tuple([
    taskId,
    v.object({
      days: v.array(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(6))),
      time: v.nullable(v.pipe(v.string(), v.regex(/^\d{1,2}:\d{2}$/))),
      startDate: ymd,
      fullMinutes: v.pipe(finite, v.minValue(0), v.maxValue(24 * 60))
    })
  ]),
  routineExercises: none,
  previewProgression: none,
  applyProgression: none,
  syncNow: none,
  copyDiagnostics: none,
  logWindowError: v.tuple([v.pipe(v.unknown(), v.transform((m) => String(m).slice(0, 2000)))]),
  // backupIpc.ts
  getBackups: none,
  setBackupFolder: v.tuple([v.nullable(text(1000))]),
  chooseBackupFolder: none,
  backUpNow: none,
  keepThisData: none,
  ownerState: none,
  useAreteAgain: none,
  restoreBackup: v.tuple([text(300), text(40)])
} as const satisfies Record<string, v.GenericSchema>

export type IpcChannel = keyof typeof IPC_ARGS

/** Channels the desktop shell answers itself (ipc.ts, backupIpc.ts), not the engine: they need Arete's own window. */
export const SHELL_CHANNELS = [
  'getUpdateStatus', 'checkForUpdates', 'installUpdate', 'importWithings', 'copyDiagnostics',
  'getBackups', 'setBackupFolder', 'chooseBackupFolder', 'backUpNow', 'keepThisData', 'restoreBackup',
  'ownerState', 'useAreteAgain'
] as const satisfies readonly IpcChannel[]

/** The engine's operations (src/main/ops.ts): every channel but the shell's. */
export type OpName = Exclude<IpcChannel, (typeof SHELL_CHANNELS)[number]>

/**
 * What each operation does: 'read' only looks (at Arete's data, or at Todoist and Hevy), 'write' changes something,
 * here or outside (your data, Todoist, Hevy, your vault, a Claude estimate, a sync). Praxis's look-only mode runs only
 * the reads. A new operation must be given one here, or the type check fails.
 */
export const OP_KINDS = {
  appInfo: 'read',
  praxisSeen: 'read',
  dayView: 'read',
  weekReview: 'read',
  trainingHistory: 'read',
  tickHabitTask: 'write',
  undoHabitTick: 'write',
  syncIfStale: 'write',
  getSettings: 'read',
  updateSettings: 'write',
  setSecret: 'write',
  connectWithings: 'write',
  disconnectWithings: 'write',
  getWeek: 'read',
  listActivities: 'read',
  addActivity: 'write',
  deleteActivity: 'write',
  listWeights: 'read',
  addWeight: 'write',
  deleteWeight: 'write',
  listMeals: 'read',
  listMealsRange: 'read',
  estimateMeal: 'write',
  claudeStatus: 'read',
  listNights: 'read',
  addMeal: 'write',
  plannedMeals: 'read',
  mealPlan: 'read',
  mealFeedback: 'write',
  mealReason: 'write',
  deleteMeal: 'write',
  readingPlan: 'read',
  keepLine: 'write',
  // It makes the book's note in your vault when there isn't one yet.
  openBookNote: 'write',
  editReading: 'write',
  finishBook: 'write',
  trackReading: 'write',
  logHabit: 'write',
  keepHabit: 'write',
  setSickDay: 'write',
  setAway: 'write',
  startHabit: 'write',
  routineExercises: 'read',
  previewProgression: 'read',
  applyProgression: 'write',
  syncNow: 'write',
  // Only a line in the log.
  logWindowError: 'read'
} as const satisfies Record<OpName, 'read' | 'write'>

/** Checks a call's arguments: the arguments to use, or a one-line reason naming the field (never its value). */
export function checkArgs(channel: string, args: unknown[]): { ok: true; args: unknown[] } | { ok: false; error: string } {
  const schema = (IPC_ARGS as Record<string, v.GenericSchema>)[channel]
  if (!schema) return { ok: false, error: `no argument schema for ${channel}` }
  const r = v.safeParse(schema, args)
  if (r.success) return { ok: true, args: r.output as unknown[] }
  const why = r.issues
    .slice(0, 3)
    .map((i) => `${(i.path || []).map((p) => String(p.key)).join('.') || 'arguments'}: expected ${i.expected ?? i.type}`)
    .join('; ')
  return { ok: false, error: why }
}
