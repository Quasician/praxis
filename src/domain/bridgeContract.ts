// The bridge contract: the one definition of the two files Arete and Praxis swap each day.
//
//   arete-today.json   written by Arete, read by Praxis
//   praxis-today.json  written by Praxis, read by Arete
//
// THE CANONICAL COPY IS Quasician/arete src/shared/bridgeContract.ts. Praxis keeps a byte-identical copy at
// src/domain/bridgeContract.ts, and its CI fails when that copy differs from Arete's main branch. To change the
// format, change it here in Arete first, then run `npm run bridge:sync` in Praxis.
//
// Rules for changing it: add fields rather than renaming or removing them, make a new field optional unless every
// writer already sends it, and keep readers tolerant of missing fields. Each app's contract test checks that what it
// writes passes this schema with no unknown fields, and that its reader keeps (or knowingly ignores) every field
// of the other app's example file below. So a field one side adds without changing this file fails in CI.
//
// This file has no imports and uses only plain TypeScript, so both apps can build and run it as it is.

/* ----------------------------------------------------------------------------------------------------------------
 * A very small schema kit: each schema checks a JSON value and lists the field paths it knows. Types come from the
 * schemas, so the TypeScript shapes and the runtime checks can't drift apart.
 * -------------------------------------------------------------------------------------------------------------- */

export interface Schema<T> {
  /** Adds a line to `problems` for each way `value` breaks the schema (unknown fields included). */
  check(value: unknown, path: string, problems: string[]): void
  /** Every field path the schema describes, like `habits[].last.minutes`. */
  paths(path: string): string[]
  /** Only on optional object fields. */
  readonly optional?: boolean
  /** Never set: carries the type for `Infer`. */
  readonly _type?: T
}
interface Optional<T> extends Schema<T> {
  readonly optional: true
}
export type Infer<S> = S extends Schema<infer T> ? T : never

type Shape = Record<string, Schema<unknown>>
type OptionalKeys<S extends Shape> = { [K in keyof S]: S[K] extends { optional: true } ? K : never }[keyof S]
type Flat<T> = { [K in keyof T]: T[K] }
type ObjectOf<S extends Shape> = Flat<
  { [K in Exclude<keyof S, OptionalKeys<S>>]: Infer<S[K]> } & { [K in OptionalKeys<S>]?: Infer<S[K]> }
>

const at = (path: string) => path || '(file)'
const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)

function leaf<T>(test: (v: unknown) => boolean, want: string): Schema<T> {
  return {
    check(v, path, problems) {
      if (!test(v)) problems.push(`${at(path)}: expected ${want}, got ${typeOf(v)}${typeof v === 'string' ? ` "${v.slice(0, 40)}"` : ''}`)
    },
    paths: (path) => [path]
  }
}

export const str = leaf<string>((v) => typeof v === 'string', 'a string')
export const num = leaf<number>((v) => typeof v === 'number' && Number.isFinite(v), 'a finite number')
export const bool = leaf<boolean>((v) => typeof v === 'boolean', 'true or false')

/** One of a fixed set of strings. */
export function oneOf<const T extends readonly string[]>(...values: T): Schema<T[number]> {
  return leaf<T[number]>((v) => typeof v === 'string' && values.includes(v as T[number]), values.map((x) => `"${x}"`).join(' or '))
}

export function nullable<T>(s: Schema<T>): Schema<T | null> {
  return {
    check: (v, path, problems) => (v === null ? undefined : s.check(v, path, problems)),
    paths: (path) => s.paths(path)
  }
}

/** A field that may be left out of its object. */
export function optional<T>(s: Schema<T>): Optional<T> {
  return { check: s.check, paths: s.paths, optional: true }
}

export function list<T>(s: Schema<T>): Schema<T[]> {
  return {
    check(v, path, problems) {
      if (!Array.isArray(v)) return void problems.push(`${at(path)}: expected an array, got ${typeOf(v)}`)
      v.forEach((x, i) => s.check(x, `${path}[${i}]`, problems))
    },
    paths: (path) => s.paths(`${path}[]`)
  }
}

/** An object with exactly these fields: a field the schema doesn't know is a problem. */
export function object<S extends Shape>(shape: S): Schema<ObjectOf<S>> {
  const join = (path: string, k: string) => (path ? `${path}.${k}` : k)
  return {
    check(v, path, problems) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return void problems.push(`${at(path)}: expected an object, got ${typeOf(v)}`)
      const o = v as Record<string, unknown>
      for (const [k, s] of Object.entries(shape)) {
        if (o[k] === undefined) {
          if (!s.optional) problems.push(`${join(path, k)}: missing`)
        } else s.check(o[k], join(path, k), problems)
      }
      for (const k of Object.keys(o)) if (!(k in shape)) problems.push(`${join(path, k)}: not in the bridge contract`)
    },
    paths: (path) => Object.entries(shape).flatMap(([k, s]) => s.paths(join(path, k)))
  }
}

/** The problems with `value` as this schema sees them; empty when it fits exactly. */
export function problemsWith(schema: Schema<unknown>, value: unknown): string[] {
  const problems: string[] = []
  schema.check(value, '', problems)
  return problems
}

/** Every leaf field path in a JSON value, with array indexes written `[]`: `habits[].last.minutes`. */
export function pathsIn(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return [...new Set(value.flatMap((x) => pathsIn(x, `${path}[]`)))]
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([k, v]) => (v === undefined ? [] : pathsIn(v, path ? `${path}.${k}` : k)))
  return [path]
}

/**
 * The fields of `sent` that a reader's result `read` doesn't hold with the same value at the same place, leaving out
 * the paths (or path prefixes) in `ignored`. A reader test passes the other app's example as `sent`, so a field
 * added to the contract shows up here until the reader keeps it or the test names it as ignored.
 */
export function readerGaps(sent: unknown, read: unknown, ignored: readonly string[] = []): string[] {
  const gaps: string[] = []
  const walk = (a: unknown, b: unknown, path: string) => {
    if (ignored.some((p) => path === p || path.startsWith(`${p}.`) || path.startsWith(`${p}[]`))) return
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || b.length !== a.length) return void gaps.push(path || '(file)')
      a.forEach((x, i) => walk(x, b[i], `${path}[]`))
    } else if (a && typeof a === 'object') {
      const o = b && typeof b === 'object' ? (b as Record<string, unknown>) : {}
      for (const [k, v] of Object.entries(a)) if (v !== undefined) walk(v, o[k], path ? `${path}.${k}` : k)
    } else if (a !== b) gaps.push(path)
  }
  walk(sent, read, '')
  return [...new Set(gaps)]
}

/* ----------------------------------------------------------------------------------------------------------------
 * The two files.
 * -------------------------------------------------------------------------------------------------------------- */

export const BRIDGE_VERSION = 1
export const ARETE_FILE = 'arete-today.json'
export const PRAXIS_FILE = 'praxis-today.json'

const context = oneOf('body', 'creative')

const syncResult = object({ ok: bool, at: str, message: str })

/**
 * A sick day for the file's `date`, taken in either app: `on` false means it was taken back. `at` (ISO) is when it last
 * changed, so each app goes with whichever side changed it last (`latestSick`) and the two never fight.
 */
const sickDay = object({ on: bool, at: str })

const bodyWeek = object({
  weekStart: str,
  /** The week isn't over (Sunday's look at the week so far). */
  partial: bool,
  activeMinutes: num,
  activeGoal: num,
  workoutsDone: num,
  workoutsPlanned: num,
  sleep: nullable(object({ nights: num, avgMinutes: num, atGoal: num, goal: num })),
  /** The morning weight trend and its change over the week, in `units`. */
  weight: nullable(object({ trend: num, change: nullable(num), units: oneOf('lb', 'kg') })),
  food: nullable(object({ days: num, kcal: nullable(num), proteinG: nullable(num) }))
})

/** One day of training history. Kinds, minutes and hours asleep only: no titles, weights, heart rates or notes. */
const trainingDay = object({
  date: str,
  /** Time asleep the night that ended that morning, from Garmin; null without it. */
  sleepMinutes: nullable(num),
  /** The training kinds Arete's body habits had scheduled that day (row, lift...), one per habit. */
  planned: list(str),
  /** What was done that day, from any source. `hard`: a lower-body lift, intervals, a hike, or two hours or more. */
  sessions: list(object({ kind: str, minutes: nullable(num), hard: bool }))
})

/** arete-today.json: what Arete knows about today. No keys, tokens, weights of meals or meal descriptions. */
export const areteTodaySchema = object({
  version: num,
  app: oneOf('arete'),
  appVersion: str,
  /** ISO time. */
  writtenAt: str,
  /** Local date the file describes, YYYY-MM-DD. */
  date: str,
  habits: list(
    object({
      id: str,
      name: str,
      /** Arete's activity kind: row, lift, walk, piano... Readers treat it as open-ended. */
      kind: str,
      context,
      /** The recurring Todoist tasks this habit comes from: how Praxis knows a task is this habit. */
      taskIds: list(str),
      scheduledToday: bool,
      doneToday: oneOf('full', 'minimum', 'none'),
      fullMinutes: num,
      minimumMinutes: num,
      /** The minimum version in words ("Just 5 minutes: Morning row"); Praxis shows it as the tiny version. */
      minimum: str,
      /** upcoming, queued, starting, building, sticking or formed. Readers treat it as open-ended. */
      stage: str,
      /** 0-1, two decimals. */
      strength: num,
      /** Today is scheduled, not done yet, and the last scheduled day was missed. */
      dontMissTwice: bool,
      /** The last session of this kind before today. */
      last: nullable(object({ date: str, minutes: nullable(num), title: nullable(str), paceSecPer500: nullable(num) }))
    })
  ),
  /** Today's sessions from Hevy, Concept2, Garmin or logged by hand (not habit check-ins). */
  sessions: list(
    object({ kind: str, context, source: str, startedAt: nullable(str), minutes: nullable(num), title: nullable(str) })
  ),
  /** How many meals are logged today: a count only. */
  food: object({ meals: num }),
  units: oneOf('lb', 'kg'),
  /** The training program, while today is inside it. */
  program: nullable(object({ name: str, kind: str, week: num, weeks: num })),
  /** Hevy routines with their next targets and last time, already in `units`. */
  routines: list(
    object({
      title: str,
      exercises: list(object({ name: str, target: str, last: nullable(str) })),
      goal: nullable(str)
    })
  ),
  /** How the morning should open, from Garmin's sleep and yesterday's training. Null until Garmin is connected. */
  readiness: nullable(
    object({
      date: str,
      suggest: oneOf('full', 'low'),
      why: str,
      sleepMinutes: nullable(num),
      usualMinutes: nullable(num),
      hrvStatus: nullable(str),
      hardYesterday: nullable(str),
      hasSleep: bool
    })
  ),
  /** How each connected service's last sync went (no keys, no data). */
  sync: optional(
    object({
      hevy: optional(syncResult),
      concept2: optional(syncResult),
      todoist: optional(syncResult),
      withings: optional(syncResult),
      garmin: optional(syncResult)
    })
  ),
  /** The habit review for the week Arete last reviewed, shown in Praxis's weekly review. */
  week: optional(
    object({
      weekStart: str,
      keptRate: nullable(num),
      slipped: nullable(str),
      habits: list(object({ name: str, scheduled: num, kept: num, minimum: num })),
      suggestions: list(str),
      /** Habits to keep first, as of today. */
      keeping: optional(list(object({ name: str, state: oneOf('slipping', 'lapsed'), quietDays: num }))),
      body: optional(bodyWeek)
    })
  ),
  /**
   * Training history and plan, for Praxis's weekly planner. Unlike the rest of the file it stays useful on later days,
   * so a reader may use it from a file a day or two old.
   */
  training: optional(
    object({
      /** The weekly plan: seven lists of activity kinds, Monday first. */
      plan: list(list(str)),
      /** The training program with its first day (YYYY-MM-DD), so its week can be worked out for any date. */
      program: nullable(object({ name: str, kind: str, start: str, weeks: num })),
      /** The last 28 days up to and including `date`, oldest first, one entry for every day. */
      days: list(trainingDay)
    })
  ),
  /** Today is a sick day: habits are set aside (no misses), and Praxis clears the day. */
  sick: optional(sickDay)
})
export type AreteTodayFile = Infer<typeof areteTodaySchema>

/** praxis-today.json: Praxis's plan for the day. */
export const praxisTodaySchema = object({
  version: num,
  app: oneOf('praxis'),
  appVersion: str,
  writtenAt: str,
  date: str,
  energy: nullable(oneOf('full', 'low', 'slammed')),
  /** Today's blocks; start and end are ISO times, ctx is the Praxis context. */
  blocks: list(object({ id: str, title: str, start: str, end: str, ctx: str })),
  /** Task ids whose tiny version (Arete's minimum) was done today: Arete logs those as the minimum. */
  tinyDone: list(str),
  /** A block for one of Arete's habits ended with no workout to match yet: Arete syncs once per new value. */
  wantSync: nullable(str),
  /** The Obsidian vault Praxis uses, so book notes go to the same place. */
  vault: optional(str),
  /**
   * Today's ticks of Arete habit tasks made in Praxis, which Arete closes in Todoist (Arete owns habit tasks).
   * "done" is logged (as the minimum when the task is also in tinyDone); "skip" closes the task without logging.
   */
  habitTicks: optional(list(object({ taskId: str, how: oneOf('done', 'skip'), at: str }))),
  /** Today is a sick day: Praxis cleared the day, and Arete sets today's habits aside (no misses). */
  sick: optional(sickDay)
})
export type PraxisTodayFile = Infer<typeof praxisTodaySchema>

export type SickMark = Infer<typeof sickDay>

/**
 * Of this app's sick-day mark and the other app's, for the same day, the one that changed last (this app's on a tie);
 * null when neither has one. Both apps take the result as today's state, so taking it back in either app sticks.
 */
export function latestSick(mine: SickMark | null | undefined, theirs: SickMark | null | undefined): SickMark | null {
  if (!mine) return theirs ?? null
  if (!theirs) return mine
  return Date.parse(theirs.at) > Date.parse(mine.at) ? theirs : mine
}

export const checkAreteToday = (value: unknown) => problemsWith(areteTodaySchema, value)
export const checkPraxisToday = (value: unknown) => problemsWith(praxisTodaySchema, value)

/* ----------------------------------------------------------------------------------------------------------------
 * One full example of each file, every optional field filled in. Each app's reader is tested against the other
 * app's example. Made-up values only.
 * -------------------------------------------------------------------------------------------------------------- */

export function exampleAreteToday(date = '2026-11-28'): AreteTodayFile {
  return {
    version: BRIDGE_VERSION,
    app: 'arete',
    appVersion: '0.28.1',
    writtenAt: `${date}T15:04:05.000Z`,
    date,
    habits: [
      {
        id: 'h-row',
        name: 'Morning row',
        kind: 'row',
        context: 'body',
        taskIds: ['t-row'],
        scheduledToday: true,
        doneToday: 'minimum',
        fullMinutes: 25,
        minimumMinutes: 5,
        minimum: 'Just 5 minutes: Morning row',
        stage: 'building',
        strength: 0.41,
        dontMissTwice: true,
        last: { date: '2026-11-26', minutes: 31, title: 'Zone 2', paceSecPer500: 148 }
      }
    ],
    sessions: [{ kind: 'lift', context: 'body', source: 'hevy', startedAt: `${date}T14:00:00.000Z`, minutes: 52, title: 'Push A' }],
    food: { meals: 2 },
    units: 'lb',
    program: { name: 'Base block', kind: 'row', week: 3, weeks: 8 },
    routines: [
      { title: 'Push A', exercises: [{ name: 'Bench press', target: '3 × 8 · 135 lb', last: '8, 8, 7 · 135 lb' }], goal: 'Goal: Bench 155 by Jan 17 · on pace' }
    ],
    readiness: {
      date,
      suggest: 'low',
      why: 'Short night and a hard lift yesterday.',
      sleepMinutes: 371,
      usualMinutes: 445,
      hrvStatus: 'UNBALANCED',
      hardYesterday: 'lift',
      hasSleep: true
    },
    sync: {
      hevy: { ok: true, at: `${date}T14:58:00.000Z`, message: '1 workout' },
      concept2: { ok: true, at: `${date}T14:58:00.000Z`, message: '' },
      todoist: { ok: true, at: `${date}T14:58:00.000Z`, message: '' },
      withings: { ok: false, at: `${date}T14:58:00.000Z`, message: 'Sign in again' },
      garmin: { ok: true, at: `${date}T14:58:00.000Z`, message: '' }
    },
    week: {
      weekStart: '2026-11-16',
      keptRate: 0.75,
      slipped: 'Morning row',
      habits: [{ name: 'Morning row', scheduled: 4, kept: 3, minimum: 1 }],
      suggestions: ['Move Morning row to after coffee.'],
      keeping: [{ name: 'Morning row', state: 'slipping', quietDays: 3 }],
      body: {
        weekStart: '2026-11-16',
        partial: false,
        activeMinutes: 140,
        activeGoal: 150,
        workoutsDone: 3,
        workoutsPlanned: 4,
        sleep: { nights: 6, avgMinutes: 431, atGoal: 2, goal: 450 },
        weight: { trend: 181.4, change: -0.6, units: 'lb' },
        food: { days: 5, kcal: 2310, proteinG: 142 }
      }
    },
    training: {
      plan: [['row'], ['lift'], [], ['lift', 'row'], [], ['lift'], []],
      program: { name: 'Base block', kind: 'row', start: '2026-11-09', weeks: 8 },
      days: [
        { date: '2026-11-27', sleepMinutes: 402, planned: ['row'], sessions: [{ kind: 'row', minutes: 30, hard: false }] },
        { date, sleepMinutes: 371, planned: ['lift'], sessions: [{ kind: 'lift', minutes: 52, hard: true }] }
      ]
    },
    sick: { on: true, at: `${date}T13:10:00.000Z` }
  }
}

export function examplePraxisToday(date = '2026-11-28'): PraxisTodayFile {
  return {
    version: BRIDGE_VERSION,
    app: 'praxis',
    appVersion: '5.12.1',
    writtenAt: `${date}T15:04:05.000Z`,
    date,
    energy: 'low',
    blocks: [{ id: 't-row', title: 'Morning row', start: `${date}T14:30:00.000Z`, end: `${date}T14:55:00.000Z`, ctx: 'body' }],
    tinyDone: ['t-row'],
    wantSync: 't-row',
    vault: 'C:\\Users\\you\\Notes',
    habitTicks: [{ taskId: 't-row', how: 'done', at: `${date}T15:00:00.000Z` }],
    sick: { on: false, at: `${date}T15:02:00.000Z` }
  }
}
