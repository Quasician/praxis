// The bridge to Praxis: two small files on this PC, one written by each app.
// Arete writes what it knows about today (habits, sessions, meals logged) to
// %APPDATA%\Arete\bridge\arete-today.json; Praxis writes its plan for the day to
// %APPDATA%\Praxis\bridge\praxis-today.json. Each app only ever reads the other's.
// No keys, tokens, weights or meal descriptions go in either file.
// Pure functions here, so the format can be tested. The format itself (both files' fields) is defined once in
// bridgeContract.ts, which Praxis keeps a copy of; the types below are Arete's narrower view of it.
import { addDays, programWeek, KG_PER_LB } from './logic.ts'
import { habitStatus, isScheduled, restarting, type DoneLevel, type Habit, type HabitStatus, type Stage } from './habits.ts'
import { keepingLines, type BodyWeek, type KeepingLine } from './weekSummary.ts'
import { latestPerformance, type Performed, type Routine, type RoutineSet } from './progression.ts'
import type { GoalProgress } from './goals.ts'
import { isHardSession, readiness, type Night, type Readiness } from './readiness.ts'
import { weeklyReview } from './review.ts'
import { weekStartOf } from './logic.ts'
import { isTraining, type Activity, type ActivityKind, type ActivitySource, type Meal, type TrainingProgram, type Units, type WeeklyPlan } from './types.ts'

export { BRIDGE_VERSION, ARETE_FILE, PRAXIS_FILE } from './bridgeContract.ts'
import { BRIDGE_VERSION, type SickMark } from './bridgeContract.ts'
import { sickMark, type SickDay } from './sickDay.ts'

/** The Praxis contexts Arete's activities belong to (Praxis has eight; Arete only ever fills these two). */
export type BridgeContext = 'body' | 'creative'

const CREATIVE: ActivityKind[] = ['art', 'music', 'piano', 'read']
export const contextOfKind = (kind: ActivityKind): BridgeContext => (CREATIVE.includes(kind) ? 'creative' : 'body')

export interface BridgeHabit {
  id: string
  name: string
  kind: ActivityKind
  context: BridgeContext
  /** The recurring Todoist tasks this habit comes from: how Praxis knows a task is this habit. */
  taskIds: string[]
  scheduledToday: boolean
  doneToday: DoneLevel
  fullMinutes: number
  minimumMinutes: number
  /** The minimum version in words. Praxis shows it as the habit's tiny version. */
  minimum: string
  stage: Stage
  /** 0-1, two decimals. */
  strength: number
  /** Today is scheduled, not done yet, and the last scheduled day was missed. */
  dontMissTwice: boolean
  /** The last session of this kind before today, for the start card ("Last row Thu: 31 min at 2:28 /500 m"). */
  last: BridgeLast | null
}

export interface BridgeLast {
  date: string
  minutes: number | null
  title: string | null
  /** Rowing only. */
  paceSecPer500: number | null
}

/** A Hevy routine as the start card shows it, already in your units. */
export interface BridgeRoutine {
  title: string
  exercises: { name: string; target: string; last: string | null }[]
  /** "Goal: DB bench press by Jan 17 · on pace", for the routine's most pressing goal. */
  goal: string | null
}

export interface BridgeProgram {
  name: string
  kind: ActivityKind
  week: number
  weeks: number
}

export interface BridgeSession {
  kind: ActivityKind
  context: BridgeContext
  source: Exclude<ActivitySource, 'habit'>
  /** ISO time it started, when the source knows it. */
  startedAt: string | null
  minutes: number | null
  title: string | null
}

export interface AreteToday {
  version: typeof BRIDGE_VERSION
  app: 'arete'
  appVersion: string
  writtenAt: string
  /** Local date the file describes, YYYY-MM-DD. */
  date: string
  habits: BridgeHabit[]
  /**
   * Today's sessions from Hevy, Concept2, Garmin or logged by hand. Check-ins made by
   * ticking a habit's task are left out: they came from Praxis or Todoist.
   */
  sessions: BridgeSession[]
  /** How many meals are logged today (no descriptions or calories). */
  food: { meals: number }
  units: Units
  /** The training program, while today is inside it. */
  program: BridgeProgram | null
  /** Hevy routines with their next targets and what you did last time. */
  routines: BridgeRoutine[]
  /** How the morning should open (Full or Low) and why, once Garmin is connected. */
  readiness: Readiness | null
  /** 0.15: how each connected service's last sync went (no keys, no data), for Praxis's connections panel. */
  sync?: Partial<Record<'hevy' | 'concept2' | 'todoist' | 'withings' | 'garmin', { ok: boolean; at: string; message: string }>>
  /** 0.15: the habit review for the last full week, shown in Praxis's weekly review (one review, not two). */
  week?: BridgeWeek
  /** 0.30: the last four weeks of training and sleep, the weekly plan and the program, for Praxis's weekly planner. */
  training?: BridgeTraining
  /** 0.32: today is a sick day (or was, and was taken back), with when that last changed. */
  sick?: SickMark
}

/**
 * Arete's side of today, as Praxis asks for it (the combined app): the bridge file's day without the week's review and
 * the training history, which are asked for on their own, and with the habit ticks still waiting to close in Todoist.
 */
export type AreteDay = Omit<AreteToday, 'week' | 'training'> & { ticks: EngineTick[] }

/** A habit's task ticked by telling the engine directly (the combined app): done, its tiny version, or skipped. */
export interface EngineTick {
  taskId: string
  how: 'done' | 'tiny' | 'skip'
  /** ISO time it was ticked. */
  at: string
}

export interface BridgeTraining {
  /** Seven lists of activity kinds, Monday first. */
  plan: ActivityKind[][]
  program: TrainingProgram | null
  /** The last `TRAINING_DAYS` days up to today, oldest first, every day present. */
  days: BridgeTrainingDay[]
}

export interface BridgeTrainingDay {
  date: string
  sleepMinutes: number | null
  /** Kinds of the training habits scheduled that day, one per habit. */
  planned: ActivityKind[]
  sessions: { kind: ActivityKind; minutes: number | null; hard: boolean }[]
}

export interface BridgeWeek {
  weekStart: string
  keptRate: number | null
  slipped: string | null
  habits: { name: string; scheduled: number; kept: number; minimum: number }[]
  suggestions: string[]
  /** 0.28: habits to keep first, as of today (slipping or lapsed). */
  keeping?: KeepingLine[]
  /** 0.28: the body for the same week: active minutes, workouts, sleep, weight trend, food. */
  body?: BodyWeek
}

/** What the start card needs beyond habits and activities. All optional, so older callers still work. */
export interface BridgeExtras {
  units?: Units
  program?: TrainingProgram | null
  routines?: Routine[]
  goals?: GoalProgress[]
  /** Your nights from Garmin, when it's connected (undefined: not connected, so no readiness). */
  nights?: Night[]
  /** 0.30: the weekly plan, for the training history. Without it there's no `training` in the file. */
  plan?: WeeklyPlan
  /** 0.32: the last sick-day change; only today's goes in the file. */
  sick?: SickDay | null
}

/** How many days of training history the file carries. */
export const TRAINING_DAYS = 28

/**
 * 0.30: the training history Praxis plans the week with: for each of the last 28 days, hours asleep, which training
 * habits were scheduled, and what was done (kind, minutes and whether it was hard). Only training kinds (no practices
 * such as meditation or piano), and no titles, weights, heart rates or notes.
 */
export function bridgeTraining(
  habits: Habit[],
  activities: Activity[],
  nights: Night[] | null,
  plan: WeeklyPlan,
  program: TrainingProgram | null,
  today: string
): BridgeTraining {
  const from = addDays(today, -(TRAINING_DAYS - 1))
  const sleep = new Map((nights ?? []).filter((n) => n.minutes != null).map((n) => [n.date, Math.round(n.minutes!)]))
  const body = habits.filter((h) => isTraining(h.kind))
  const byDay = new Map<string, Activity[]>()
  for (const a of activities) if (a.date >= from && a.date <= today && isTraining(a.kind)) byDay.set(a.date, [...(byDay.get(a.date) ?? []), a])
  const days: BridgeTrainingDay[] = []
  for (let i = 0; i < TRAINING_DAYS; i++) {
    const date = addDays(from, i)
    days.push({
      date,
      sleepMinutes: sleep.get(date) ?? null,
      planned: body.filter((h) => isScheduled(h, date)).map((h) => h.kind),
      sessions: (byDay.get(date) ?? [])
        .sort((x, y) => (x.startedAt ?? '').localeCompare(y.startedAt ?? ''))
        .map((a) => ({ kind: a.kind, minutes: a.durationSec == null ? null : Math.round(a.durationSec / 60), hard: isHardSession(a) }))
    })
  }
  return {
    plan: Array.from({ length: 7 }, (_, i) => (plan[i] ?? []).filter(isTraining)),
    program: program ? { name: program.name, kind: program.kind, start: program.start, weeks: program.weeks } : null,
    days
  }
}

export interface PraxisBlock {
  id: string
  title: string
  /** ISO times. */
  start: string
  end: string
  ctx: string
}

export interface PraxisToday {
  version: number
  app: 'praxis'
  appVersion: string
  writtenAt: string
  date: string
  energy: 'full' | 'low' | 'slammed' | null
  blocks: PraxisBlock[]
  /** Task ids whose tiny version (Arete's minimum) was done today. */
  tinyDone: string[]
  /**
   * Set when a block for one of Arete's habits has ended without a matching
   * session yet: Arete syncs (once per new value) so Praxis can see it.
   */
  wantSync: string | null
  /** 5.11: the Obsidian vault Praxis uses, so book notes go to the same place. */
  vault: string | null
  /**
   * 0.29 One owner per habit: today's ticks of habit tasks made in Praxis. Praxis no longer closes a habit's Todoist
   * task itself while Arete is running; it lists the tick here and Arete logs it and closes the task. Missing = none.
   */
  habitTicks: PraxisTick[]
  /** 0.32: Praxis's sick-day mark for today, or null. */
  sick: SickMark | null
}

/** What the habit sync needs of Praxis's side: its habit ticks and the tiny versions it did. */
export type TickSource = Pick<PraxisToday, 'habitTicks' | 'tinyDone'>

/**
 * The ticks from a separate Praxis's file and the ones told to the engine, as one source for the habit sync, so a tick
 * told while Todoist couldn't be reached is applied on the next pass, the same way as one from the file.
 */
export function withEngineTicks(praxis: TickSource | null, own: EngineTick[]): TickSource | null {
  if (!own.length) return praxis
  return {
    habitTicks: [...(praxis?.habitTicks ?? []), ...own.map((t): PraxisTick => ({ taskId: t.taskId, how: t.how === 'skip' ? 'skip' : 'done', at: t.at }))],
    tinyDone: [...(praxis?.tinyDone ?? []), ...own.filter((t) => t.how === 'tiny').map((t) => t.taskId)]
  }
}

/** A habit task ticked in Praxis: done (a tiny version is a done tick whose task is also in tinyDone) or skipped. */
export interface PraxisTick {
  taskId: string
  how: 'done' | 'skip'
  /** ISO time it was ticked. */
  at: string
}

/** "Just 5 minutes: Morning row": the same shape Praxis uses for its own tiny versions. */
export function minimumText(h: Habit): string {
  return `Just ${h.minimumMinutes} minute${h.minimumMinutes === 1 ? '' : 's'}: ${h.name}`
}

function lastSession(kind: ActivityKind, activities: Activity[], today: string): BridgeLast | null {
  const a = activities.filter((x) => x.kind === kind && x.date < today).sort((x, y) => (x.startedAt ?? x.date).localeCompare(y.startedAt ?? y.date)).at(-1)
  if (!a) return null
  return {
    date: a.date,
    minutes: a.durationSec == null ? null : Math.round(a.durationSec / 60),
    title: a.title,
    paceSecPer500: a.detail.paceSecPer500 ?? null
  }
}

export function weightText(kg: number, units: Units): string {
  return units === 'lb' ? `${Math.round(kg / KG_PER_LB)} lb` : `${Math.round(kg * 10) / 10} kg`
}

const isWork = (s: RoutineSet) => s.type !== 'warmup'

/** A routine exercise's next targets: "3 × 9 · 70 lb", "3 × 7", "45 s". */
export function targetText(sets: RoutineSet[], units: Units): string {
  const work = sets.filter(isWork)
  const s = work[0]
  if (!s) return ''
  const times = work.length > 1 ? `${work.length} × ` : ''
  if (s.duration_seconds) return `${times}${s.duration_seconds} s`
  const reps = s.reps ?? s.rep_range?.start ?? null
  const kgs = [...new Set(work.map((w) => w.weight_kg).filter((k): k is number => !!k))]
  const weight = kgs.length ? ` · ${kgs.map((k) => weightText(k, units)).join(' / ')}` : ''
  return reps == null ? `${work.length} sets${weight}` : `${work.length} × ${reps}${weight}`
}

/** What you did last time: "9, 8, 8 · 70 lb", "7, 6, 6", "40 s". */
export function lastText(p: Performed | undefined, units: Units): string | null {
  if (!p?.sets.length) return null
  const secs = p.sets.map((s) => s.sec).filter((x): x is number => x != null && x > 0)
  if (secs.length && p.sets.every((s) => !s.reps)) return secs.map((x) => `${Math.round(x)} s`).join(', ')
  const reps = p.sets.map((s) => s.reps ?? 0).join(', ')
  const kgs = [...new Set(p.sets.map((s) => s.kg).filter((k): k is number => !!k))]
  return kgs.length ? `${reps} · ${kgs.map((k) => weightText(k, units)).join(' / ')}` : reps
}

const STATUS_WORDS: Partial<Record<GoalProgress['status'], string>> = {
  ahead: 'ahead of pace',
  'on-pace': 'on pace',
  behind: 'behind pace',
  reached: 'reached',
  'not-started': 'not started yet'
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** The routine's most pressing goal: the earliest deadline still being worked on (reached ones only if nothing else). */
function routineGoal(r: Routine, goals: GoalProgress[]): string | null {
  const names = new Set(r.exercises.map((e) => e.title))
  const mine = goals.filter((g) => g.goal.exercise && names.has(g.goal.exercise) && STATUS_WORDS[g.status])
  const pick = [...mine].sort((a, b) => Number(a.status === 'reached') - Number(b.status === 'reached') || a.goal.deadline.localeCompare(b.goal.deadline))[0]
  return pick ? `Goal: ${pick.goal.label} by ${shortDate(pick.goal.deadline)} · ${STATUS_WORDS[pick.status]}` : null
}

export function bridgeRoutines(routines: Routine[], activities: Activity[], goals: GoalProgress[], units: Units): BridgeRoutine[] {
  const last = latestPerformance(activities)
  return routines.slice(0, 30).map((r) => ({
    title: r.title,
    exercises: r.exercises
      .filter((e) => e.sets.some(isWork))
      .slice(0, 20)
      .map((e) => ({ name: e.title, target: targetText(e.sets, units), last: lastText(last.get(e.exercise_template_id), units) })),
    goal: routineGoal(r, goals)
  }))
}

function bridgeHabit(s: HabitStatus, activities: Activity[], today: string): BridgeHabit {
  const h = s.habit
  return {
    id: h.id,
    name: h.name,
    kind: h.kind,
    context: contextOfKind(h.kind),
    taskIds: h.todoistTaskIds ?? [],
    scheduledToday: s.todayScheduled,
    doneToday: s.todayLevel,
    // 0.27: in its restart week only the minimum is asked for, so that's the block Praxis plans.
    fullMinutes: restarting(h, today) ? h.minimumMinutes : h.fullMinutes,
    minimumMinutes: h.minimumMinutes,
    minimum: minimumText(h),
    stage: s.stage,
    strength: Math.round(s.strength * 100) / 100,
    dontMissTwice: s.dontMissTwice,
    last: lastSession(h.kind, activities, today)
  }
}

/** Builds Arete's file for `today` from habits, activities and today's meals. */
export function areteToday(
  habits: Habit[],
  activities: Activity[],
  mealsToday: Meal[],
  today: string,
  appVersion: string,
  now = new Date(),
  extras: BridgeExtras = {}
): AreteToday {
  // Habit strength only looks back 28 days and a little more; no need to walk everything.
  const recent = activities.filter((a) => a.date >= addDays(today, -60) && a.date <= today)
  const statuses = habits.filter((h) => h.active || h.queued).map((h) => habitStatus(h, recent, today))
  const units = extras.units ?? 'lb'
  const week = programWeek(extras.program ?? null, today)
  const sick = sickMark(extras.sick, today)
  const sessions: BridgeSession[] = recent
    .filter((a) => a.date === today && a.source !== 'habit')
    .sort((x, y) => (x.startedAt ?? '').localeCompare(y.startedAt ?? ''))
    .map((a) => ({
      kind: a.kind,
      context: contextOfKind(a.kind),
      source: a.source as BridgeSession['source'],
      startedAt: a.startedAt,
      minutes: a.durationSec == null ? null : Math.round(a.durationSec / 60),
      title: a.title
    }))
  return {
    version: BRIDGE_VERSION,
    app: 'arete',
    appVersion,
    writtenAt: now.toISOString(),
    date: today,
    habits: statuses.filter((s) => !s.habit.queued).map((s) => bridgeHabit(s, recent, today)),
    sessions,
    food: { meals: mealsToday.filter((m) => m.date === today).length },
    units,
    program: week != null && extras.program ? { name: extras.program.name, kind: extras.program.kind, week, weeks: extras.program.weeks } : null,
    // Last performance looks at every lift you've logged, not just the last 60 days.
    routines: bridgeRoutines(extras.routines ?? [], activities, extras.goals ?? [], units),
    readiness: extras.nights ? readiness(extras.nights, recent, today) : null,
    ...(extras.plan ? { training: bridgeTraining(habits, recent, extras.nights ?? null, extras.plan, extras.program ?? null, today) } : {}),
    ...(sick ? { sick } : {})
  }
}

const isStr = (v: unknown): v is string => typeof v === 'string'

/** Reads Praxis's file, or null when it's missing, from another day, or not the shape this version knows. */
export function parsePraxisToday(text: string | null, today: string): PraxisToday | null {
  if (!text) return null
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (r['app'] !== 'praxis' || typeof r['version'] !== 'number' || r['version'] < 1 || r['date'] !== today) return null
  const energy = r['energy'] === 'full' || r['energy'] === 'low' || r['energy'] === 'slammed' ? r['energy'] : null
  const blocks = Array.isArray(r['blocks'])
    ? (r['blocks'] as Record<string, unknown>[]).filter(
        (b) => b && isStr(b['id']) && isStr(b['title']) && isStr(b['start']) && isStr(b['end']) && isStr(b['ctx'])
      )
    : []
  return {
    version: r['version'],
    app: 'praxis',
    appVersion: isStr(r['appVersion']) ? r['appVersion'] : '',
    writtenAt: isStr(r['writtenAt']) ? r['writtenAt'] : '',
    date: today,
    energy,
    blocks: blocks as unknown as PraxisBlock[],
    tinyDone: Array.isArray(r['tinyDone']) ? (r['tinyDone'] as unknown[]).filter(isStr) : [],
    wantSync: isStr(r['wantSync']) ? r['wantSync'] : null,
    vault: isStr(r['vault']) && r['vault'].length <= 500 ? r['vault'] : null,
    habitTicks: parseTicks(r['habitTicks']),
    sick: parseSick(r['sick'])
  }
}

function parseSick(v: unknown): SickMark | null {
  const s = v as Record<string, unknown> | null
  if (!s || typeof s !== 'object' || typeof s['on'] !== 'boolean' || !isStr(s['at']) || Number.isNaN(Date.parse(s['at']))) return null
  return { on: s['on'], at: s['at'] }
}

function parseTicks(v: unknown): PraxisTick[] {
  if (!Array.isArray(v)) return []
  return v.slice(0, 100).flatMap((x): PraxisTick[] => {
    const t = x as Record<string, unknown> | null
    if (!t || !isStr(t['taskId']) || !t['taskId'] || (t['how'] !== 'done' && t['how'] !== 'skip')) return []
    return [{ taskId: t['taskId'], how: t['how'], at: isStr(t['at']) ? t['at'] : '' }]
  })
}

/** What one of Praxis's ticks asks Arete to do for a habit today. */
export interface TickToApply {
  habit: Habit
  taskId: string
  how: 'done' | 'skip'
}

/**
 * 0.29 One owner per habit: Praxis's ticks that Arete still has to act on. A tick counts only for an active habit whose
 * tasks include it, once per habit per day (the first tick wins, so a done then a skip can't log and skip the same day),
 * and not when today is already handled for that habit (`handled`: Arete already logged or closed it).
 */
export function ticksToApply(habits: Habit[], ticks: PraxisTick[], handled: (habitId: string) => boolean): TickToApply[] {
  const byTask = new Map<string, Habit>()
  for (const h of habits) if (h.active && !h.queued) for (const id of h.todoistTaskIds ?? []) byTask.set(id, h)
  const seen = new Set<string>()
  const out: TickToApply[] = []
  for (const t of [...ticks].sort((a, b) => a.at.localeCompare(b.at))) {
    const h = byTask.get(t.taskId)
    if (!h || seen.has(h.id)) continue
    seen.add(h.id)
    if (!handled(h.id)) out.push({ habit: h, taskId: t.taskId, how: t.how })
  }
  return out
}

/** A Todoist tick of a task Praxis says was skipped: a skip, not a check-in. */
export function skippedInPraxis(taskId: string, praxis: TickSource | null): boolean {
  return !!praxis?.habitTicks.some((t) => t.taskId === taskId && t.how === 'skip')
}

/**
 * A habit's task ticked in Todoist or Praxis: how many minutes to log. The
 * minimum when you did its tiny version in Praxis (or Arete's in recovery),
 * otherwise the full length.
 */
export function minutesForTick(h: Habit, taskId: string, praxis: TickSource | null, recovering: boolean): number {
  if (recovering) return h.minimumMinutes
  return praxis?.tinyDone.includes(taskId) ? h.minimumMinutes : h.fullMinutes
}

/**
 * 0.15: the habit review Praxis shows in its weekly review. On Sunday it's this week so far (the review happens that
 * day); any other day it's the last full week, Monday to Sunday. Names and counts only.
 */
export function bridgeWeek(habits: Habit[], activities: Activity[], today: string, body?: BodyWeek): BridgeWeek | undefined {
  const active = habits.filter((h) => h.active)
  if (!active.length) return undefined
  const thisWeek = weekStartOf(today)
  const sunday = addDays(thisWeek, 6) === today
  const start = sunday ? thisWeek : addDays(thisWeek, -7)
  const r = weeklyReview(active, activities, start, sunday ? today : addDays(start, 6))
  return {
    weekStart: start,
    keptRate: r.keptRate,
    slipped: r.slipped,
    habits: r.habits.map((w) => ({ name: w.habit.name, scheduled: w.scheduled, kept: w.full + w.minimum, minimum: w.minimum })),
    suggestions: r.suggestions.slice(0, 3),
    keeping: keepingLines(habits, activities, today),
    ...(body ? { body } : {})
  }
}
