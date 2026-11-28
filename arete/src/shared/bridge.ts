// The bridge to Praxis: two small files on this PC, one written by each app.
// Arete writes what it knows about today (habits, sessions, meals logged) to
// %APPDATA%\Arete\bridge\arete-today.json; Praxis writes its plan for the day to
// %APPDATA%\Praxis\bridge\praxis-today.json. Each app only ever reads the other's.
// No keys, tokens, weights or meal descriptions go in either file.
// Pure functions here, so the format can be tested.
import { addDays } from './logic.ts'
import { habitStatus, type DoneLevel, type Habit, type HabitStatus, type Stage } from './habits.ts'
import type { Activity, ActivityKind, ActivitySource, Meal } from './types.ts'

export const BRIDGE_VERSION = 1
export const ARETE_FILE = 'arete-today.json'
export const PRAXIS_FILE = 'praxis-today.json'

/** The Praxis contexts Arete's activities belong to (Praxis has eight; Arete only ever fills these two). */
export type BridgeContext = 'body' | 'creative'

const CREATIVE: ActivityKind[] = ['art', 'music', 'piano']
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
   * Today's sessions from Hevy, Concept2 or logged by hand. Check-ins made by
   * ticking a habit's task are left out: they came from Praxis or Todoist.
   */
  sessions: BridgeSession[]
  /** How many meals are logged today (no descriptions or calories). */
  food: { meals: number }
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
}

/** "Just 5 minutes: Morning row": the same shape Praxis uses for its own tiny versions. */
export function minimumText(h: Habit): string {
  return `Just ${h.minimumMinutes} minute${h.minimumMinutes === 1 ? '' : 's'}: ${h.name}`
}

function bridgeHabit(s: HabitStatus): BridgeHabit {
  const h = s.habit
  return {
    id: h.id,
    name: h.name,
    kind: h.kind,
    context: contextOfKind(h.kind),
    taskIds: h.todoistTaskIds ?? [],
    scheduledToday: s.todayScheduled,
    doneToday: s.todayLevel,
    fullMinutes: h.fullMinutes,
    minimumMinutes: h.minimumMinutes,
    minimum: minimumText(h),
    stage: s.stage,
    strength: Math.round(s.strength * 100) / 100,
    dontMissTwice: s.dontMissTwice
  }
}

/** Builds Arete's file for `today` from habits, activities and today's meals. */
export function areteToday(
  habits: Habit[],
  activities: Activity[],
  mealsToday: Meal[],
  today: string,
  appVersion: string,
  now = new Date()
): AreteToday {
  // Habit strength only looks back 28 days and a little more; no need to walk everything.
  const recent = activities.filter((a) => a.date >= addDays(today, -60) && a.date <= today)
  const statuses = habits.filter((h) => h.active || h.queued).map((h) => habitStatus(h, recent, today))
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
    habits: statuses.filter((s) => !s.habit.queued).map(bridgeHabit),
    sessions,
    food: { meals: mealsToday.filter((m) => m.date === today).length }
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
    wantSync: isStr(r['wantSync']) ? r['wantSync'] : null
  }
}

/**
 * A habit's task ticked in Todoist or Praxis: how many minutes to log. The
 * minimum when you did its tiny version in Praxis (or Arete's in recovery),
 * otherwise the full length.
 */
export function minutesForTick(h: Habit, taskId: string, praxis: PraxisToday | null, recovering: boolean): number {
  if (recovering) return h.minimumMinutes
  return praxis?.tinyDone.includes(taskId) ? h.minimumMinutes : h.fullMinutes
}
