// Habits: an if-then plan (a cue and a time), a full and a minimum version,
// and a habit-strength score that grows with each repetition and dips, rather
// than resetting, after a miss. Pure functions so they can be tested.
import { addDays, daysBetween, weekStartOf } from './logic.ts'
import type { Activity, ActivityKind, WeeklyPlan } from './types.ts'

export interface Habit {
  id: string
  name: string
  /** Activities of this type complete the habit (from Hevy, Concept2 or check-ins). */
  kind: ActivityKind
  /** Scheduled weekdays, 0 = Monday ... 6 = Sunday. */
  days: number[]
  /** The "if" of the if-then plan, e.g. "After my alarm goes off". */
  cue: string
  /** Planned start time, "HH:MM", or null. */
  time: string | null
  fullMinutes: number
  minimumMinutes: number
  /** First day the habit counts from, YYYY-MM-DD. */
  startDate: string
  active: boolean
  /** Last day the habit is planned (e.g. a program's end), or null. */
  endDate?: string | null
  /** Stretches when the habit was paused: [from, to), to = null while still paused. */
  pauses?: { from: string; to: string | null }[]
  /** Waiting in the "Up next" queue: not started yet. */
  queued?: boolean
  /** Position in the queue, lowest first. */
  queueOrder?: number
  /** Recurring Todoist tasks (labelled @habit) this habit comes from. */
  todoistTaskIds?: string[]
  /** 0.27: restarted after a lapse: through this day only the minimum is asked for. */
  restartUntil?: string | null
  /** 0.27: the day you retired it on purpose (it's paused with its history kept), or null. */
  retiredOn?: string | null
  /** 0.27: its Todoist tasks' repeat rules from before it was retired, by task id, so bringing it back restores them. */
  retiredRules?: Record<string, string> | null
}

export type DoneLevel = 'full' | 'minimum' | 'none'

/**
 * Lally et al. (2010) found habits took 66 days on average to reach their
 * plateau of automaticity. With this rate, 66 repetitions reach 95% strength.
 */
export const REPETITION_RATE = 1 - Math.pow(0.05, 1 / 66)

/** A single miss barely matters; repeated misses add up (also Lally et al.). */
const MISS_PENALTY = [0.03, 0.1, 0.18]

export const MILESTONES = [10, 30, 66, 100, 200]

/** Strength and consistency at which a habit counts as formed. */
export const FORMED_STRENGTH = 0.9
export const FORMED_KEPT_RATE = 0.8
/** A formed habit whose strength falls below this needs attention. */
export const ATTENTION_STRENGTH = 0.75

export type Stage = 'upcoming' | 'queued' | 'starting' | 'building' | 'sticking' | 'formed'

export const STAGE_LABELS: Record<Stage, string> = {
  upcoming: 'Starts soon',
  queued: 'Up next',
  starting: 'Starting',
  building: 'Building',
  sticking: 'Sticking',
  formed: 'Formed'
}

/** Repetitions in a row needed to take strength from `from` to `to`. */
export function repetitionsBetween(from: number, to: number): number {
  if (from >= to) return 0
  return Math.ceil(Math.log((1 - to) / (1 - from)) / Math.log(1 - REPETITION_RATE))
}

export function weekdayIndex(date: string): number {
  return daysBetween(weekStartOf(date), date)
}

function pausedOn(habit: Habit, date: string): boolean {
  return (habit.pauses ?? []).some((p) => date >= p.from && (p.to === null || date < p.to))
}

export function isScheduled(habit: Habit, date: string): boolean {
  if (habit.queued || date < habit.startDate) return false
  if (habit.endDate && date > habit.endDate) return false
  // Paused habits keep their history up to the pause; habits paused before
  // pauses were recorded have none to show.
  if (!habit.active && !(habit.pauses ?? []).some((p) => p.to === null)) return false
  if (pausedOn(habit, date)) return false
  return habit.days.includes(weekdayIndex(date))
}

/** How well the habit was done on a day, from the activities logged that day. */
export function doneLevel(habit: Habit, date: string, activities: Activity[]): DoneLevel {
  const matching = activities.filter((a) => a.date === date && a.kind === habit.kind)
  if (matching.length === 0) return 'none'
  // A check-in with no duration counts in full.
  if (matching.some((a) => a.durationSec == null)) return 'full'
  const minutes = matching.reduce((s, a) => s + (a.durationSec ?? 0), 0) / 60
  return minutes >= habit.fullMinutes - 0.5 ? 'full' : 'minimum'
}

export interface DayRecord {
  date: string
  scheduled: boolean
  level: DoneLevel
}

export interface HabitStatus {
  habit: Habit
  /** 0-1: approximate automaticity, from repetitions and misses. */
  strength: number
  repetitions: number
  /** Scheduled days in the last 28 days (up to yesterday) and how many were kept. */
  scheduled28: number
  kept28: number
  /** Misses in a row up to and including yesterday's scheduled day. */
  missStreak: number
  todayScheduled: boolean
  todayLevel: DoneLevel
  /** Today is scheduled, not done yet, and the last scheduled day was missed. */
  dontMissTwice: boolean
  /** The last 28 days, oldest first. */
  days: DayRecord[]
  /** Milestones reached, with the date of the repetition that reached them. */
  milestones: { repetitions: number; date: string }[]
  nextScheduled: string | null
  stage: Stage
  /** The day the habit first reached formed strength with steady consistency, or null. */
  formedOn: string | null
  /** Formed, but strength has slipped since. */
  needsAttention: boolean
  /** Repetitions in a row still needed to reach formed strength (0 once there). */
  toFormed: number
  /** Scheduled days and kept days in the last 14 days (up to yesterday). */
  scheduled14: number
  kept14: number
  /** 0.27: the planned days missed in a row up to yesterday, oldest first (empty once today's is done). */
  missDates: string[]
  /** 0.27: the last day it was done at all (planned or not), or null. */
  lastDone: string | null
}

export function habitStatus(habit: Habit, activities: Activity[], today: string): HabitStatus {
  const mine = activities.filter((a) => a.kind === habit.kind && a.date >= habit.startDate)
  let strength = 0
  let repetitions = 0
  let missStreak = 0
  let missDates: string[] = []
  const milestones: { repetitions: number; date: string }[] = []
  const last28From = addDays(today, -28)
  let scheduled28 = 0
  let kept28 = 0
  const days: DayRecord[] = []

  let formedOn: string | null = null
  const recent: { date: string; kept: boolean }[] = []
  const last14From = addDays(today, -14)
  let scheduled14 = 0
  let kept14 = 0

  // A habit that starts later has no days to count yet.
  const span = daysBetween(habit.startDate, today)
  for (let i = 0; i <= span; i++) {
    const date = addDays(habit.startDate, i)
    const scheduled = isScheduled(habit, date)
    const level = scheduled || date === today ? doneLevel(habit, date, mine) : 'none'
    if (date >= addDays(today, -27)) days.push({ date, scheduled, level })
    if (!scheduled) continue
    if (date === today && level === 'none') break // today isn't over yet
    if (level !== 'none') {
      strength += (1 - strength) * REPETITION_RATE
      repetitions++
      missStreak = 0
      missDates = []
      if (MILESTONES.includes(repetitions)) milestones.push({ repetitions, date })
    } else {
      missStreak++
      missDates.push(date)
      strength *= 1 - (MISS_PENALTY[Math.min(missStreak, MISS_PENALTY.length) - 1] ?? 0)   // missStreak is at least 1 here
    }
    if (date >= last28From && date < today) {
      scheduled28++
      if (level !== 'none') kept28++
    }
    if (date >= last14From && date < today) {
      scheduled14++
      if (level !== 'none') kept14++
    }
    // Formed: strong, and kept at least 80% of the last four weeks (at least four planned days).
    recent.push({ date, kept: level !== 'none' })
    while (recent[0] && recent[0].date < addDays(date, -27)) recent.shift()
    if (!formedOn && strength >= FORMED_STRENGTH && recent.length >= 4) {
      if (recent.filter((r) => r.kept).length / recent.length >= FORMED_KEPT_RATE) formedOn = date
    }
  }
  // Pad the calendar so it always shows 28 days, even for a new habit.
  for (let i = 27; i >= 0; i--) {
    const date = addDays(today, -i)
    if (!days.some((d) => d.date === date)) days.push({ date, scheduled: false, level: 'none' })
  }
  days.sort((a, b) => a.date.localeCompare(b.date))

  const todayScheduled = isScheduled(habit, today)
  const todayLevel = doneLevel(habit, today, mine)
  let nextScheduled: string | null = null
  for (let i = todayScheduled && todayLevel === 'none' ? 0 : 1; i <= 7; i++) {
    if (isScheduled(habit, addDays(today, i))) {
      nextScheduled = addDays(today, i)
      break
    }
  }
  const stage: Stage = habit.queued
    ? 'queued'
    : formedOn
      ? 'formed'
      : habit.startDate > today
        ? 'upcoming'
        : strength < 0.25
          ? 'starting'
          : strength < 0.6
            ? 'building'
            : 'sticking'
  const doneToday = todayScheduled && todayLevel !== 'none'
  const lastDone = mine.filter((a) => a.date <= today).map((a) => a.date).sort().at(-1) ?? null
  return {
    habit,
    strength,
    repetitions,
    stage,
    formedOn,
    // 0.27: a formed habit is flagged at two misses in a row, long before its strength has visibly dropped.
    needsAttention: !!formedOn && (strength < ATTENTION_STRENGTH || (!doneToday && missStreak >= SLIP_MISSES)),
    missDates: doneToday ? [] : missDates,
    lastDone,
    toFormed: repetitionsBetween(strength, FORMED_STRENGTH),
    scheduled14,
    kept14,
    scheduled28,
    kept28,
    missStreak: todayScheduled && todayLevel !== 'none' ? 0 : missStreak,
    todayScheduled,
    todayLevel,
    dontMissTwice: todayScheduled && todayLevel === 'none' && missStreak >= 1,
    days,
    milestones,
    nextScheduled
  }
}

/**
 * Never miss twice: one notification on the day after a missed habit, with the bar lowered to its minimum version.
 * Missing once is normal; it's the second miss in a row that starts to undo a habit.
 */
export function dontMissTwiceNudges(statuses: HabitStatus[], today: string): { id: string; title: string; body: string }[] {
  return statuses
    .filter((s) => s.habit.active && !s.habit.queued && s.dontMissTwice)
    .map((s) => ({
      id: `dmt:${s.habit.id}:${today}`,
      title: `Don't miss twice: ${s.habit.name}`,
      body: `You missed it last time, and that's fine. Today, even the ${s.habit.minimumMinutes}-minute minimum keeps it alive.`
    }))
}

// ---------- 0.27 keeping habits ----------
// Starting a habit is the easy part; the months after are where they go missing, usually without a decision: a new
// habit takes the attention and an older one quietly stops. Three rules keep that from happening unnoticed:
//   • slipping: missed twice in a row. Flagged at once, formed habits too, with the minimum as the way back.
//   • lapsed: slipping, and nothing done for a week. One question: restart small, or retire it on purpose.
//   • keep before you add: no new habit starts while one is slipping, lapsed, restarting or formed-but-fading.

/** Misses in a row at which a habit counts as slipping. */
export const SLIP_MISSES = 2
/** Days with nothing done at which a slipping habit counts as lapsed. */
export const QUIET_DAYS = 7
/** A restart asks only for the minimum for this many days. */
export const RESTART_DAYS = 7

/** In its restart week: only the minimum is asked for. */
export function restarting(habit: Habit, date: string): boolean {
  return !!habit.restartUntil && date <= habit.restartUntil
}

export interface Keeping {
  status: HabitStatus
  state: 'slipping' | 'lapsed'
  /** The first planned day missed in this run. */
  since: string
  /** Days since it was last done at all (or since it was due to start). */
  quietDays: number
}

/** The habits that need a decision or a way back: slipping or lapsed (not ones already in their restart week). */
export function keeping(statuses: HabitStatus[], today: string): Keeping[] {
  const out: Keeping[] = []
  for (const s of statuses) {
    const h = s.habit
    if (!h.active || h.queued || h.startDate > today || restarting(h, today)) continue
    const since = s.missDates[0]
    if (s.missStreak < SLIP_MISSES || since === undefined) continue
    const quietDays = daysBetween(s.lastDone ?? addDays(h.startDate, -1), today)
    out.push({ status: s, state: quietDays >= QUIET_DAYS ? 'lapsed' : 'slipping', since, quietDays })
  }
  return out
}

/** The next Monday after a day (a fresh start lands better on one). */
export function nextMonday(today: string): string {
  return addDays(weekStartOf(today), 7)
}

/**
 * Restart after a lapse, today or on a later day. The first two misses stand (they happened); the rest of the gap is
 * recorded as a break, so a long lapse costs what two misses cost, not twenty. Then a week of minimums.
 */
export function restartHabit(status: HabitStatus, today: string, from = today): Habit {
  const h = status.habit
  const start = from < today ? today : from
  const pauseFrom = status.missDates[SLIP_MISSES] ?? (start > today ? today : null)
  // A break that's still open (it was retired or paused) ends where the restart begins.
  const pauses = (h.pauses ?? []).map((p) => (p.to === null ? { ...p, to: start } : p)).filter((p) => p.to! > p.from)
  if (pauseFrom && pauseFrom < start && !pauses.some((p) => p.from <= pauseFrom && p.to! >= start)) pauses.push({ from: pauseFrom, to: start })
  return { ...h, active: true, pauses, restartUntil: addDays(start, RESTART_DAYS - 1), retiredOn: null, retiredRules: null }
}

/** Retire a habit on purpose: paused with its history kept, the gap after the first two misses a break, the day noted. */
export function retireHabit(status: HabitStatus, today: string): Habit {
  const h = status.habit
  const from = status.missDates[SLIP_MISSES] ?? today
  return { ...h, active: false, restartUntil: null, retiredOn: today, pauses: [...(h.pauses ?? []).filter((p) => p.to !== null), { from, to: null }] }
}

/**
 * 0.27: the notes that go with keeping habits, once each: a habit that lapsed (one question: restart small or retire),
 * and the morning a restart you set for later begins.
 */
export function keepingNudges(statuses: HabitStatus[], today: string): { id: string; title: string; body: string }[] {
  const out: { id: string; title: string; body: string }[] = []
  for (const k of keeping(statuses, today)) {
    if (k.state !== 'lapsed') continue
    const h = k.status.habit
    out.push({
      id: `lapse:${h.id}:${k.since}`,
      title: `${h.name} has gone quiet`,
      body: `Nothing for ${k.quietDays} days. That happens. Restart it small, or retire it on purpose: one tap in Arete's Habits tab.`
    })
  }
  for (const s of statuses) {
    const h = s.habit
    if (!h.active || !h.restartUntil || addDays(h.restartUntil, -(RESTART_DAYS - 1)) !== today || !s.todayScheduled) continue
    out.push({
      id: `restart:${h.id}:${today}`,
      title: `Fresh start: ${h.name}`,
      body: `It starts again today. Just the ${h.minimumMinutes}-minute version this week; the aim is to show up, not to catch up.`
    })
  }
  return out
}

/** Suggest a recovery week when a habit has slipped twice in a row, or the week is going badly. */
export function recoverySuggestion(statuses: HabitStatus[]): string | null {
  const slipping = statuses.filter((s) => s.habit.active && s.missStreak >= 2)
  const [first, ...others] = slipping
  if (first) {
    const names = slipping.map((s) => s.habit.name).join(' and ')
    return `${names} ${others.length ? 'have' : 'has'} been missed ${others.length ? 'more than once' : `${first.missStreak} times`} in a row.`
  }
  return null
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Days a new habit should hold before the next one in the queue starts. */
export const HOLD_DAYS = 14

export interface QueueAdvice {
  /** True when it's a good time to start the next queued habit. */
  ready: boolean
  /** 0.27: an existing habit needs keeping first, so nothing new starts (not just "better to wait"). */
  blocked?: boolean
  /** The newest active habit, which the advice is about. */
  newest: HabitStatus | null
  /** Plain-language reason. */
  reason: string
}

/**
 * One new habit at a time: the next one in the queue is suggested once the newest
 * active habit has held for two weeks, kept on at least 80% of its planned days.
 */
export function queueAdvice(statuses: HabitStatus[], today: string): QueueAdvice {
  // 0.27 keep before you add: every habit you already have, formed ones too, comes before a new one.
  const list = (names: string[]) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
  const loose = keeping(statuses, today)
  if (loose.length) {
    const one = loose.length === 1
    return {
      ready: false,
      blocked: true,
      newest: null,
      reason: `${list(loose.map((k) => k.status.habit.name))} ${one ? 'is' : 'are'} slipping. Bring ${one ? 'it' : 'them'} back (the minimum counts) or retire ${one ? 'it' : 'them'} on purpose before starting something new.`
    }
  }
  const started = statuses.filter((s) => s.habit.active && !s.habit.queued && s.habit.startDate <= today)
  const again = started.filter((s) => restarting(s.habit, today))
  if (again.length) {
    return {
      ready: false,
      blocked: true,
      newest: null,
      reason: `${list(again.map((s) => s.habit.name))} ${again.length === 1 ? 'is in its restart week' : 'are in their restart weeks'} (until ${shortDate(again.map((s) => s.habit.restartUntil!).sort().at(-1)!)}). Let ${again.length === 1 ? 'it' : 'them'} settle before starting something new.`
    }
  }
  const fading = started.filter((s) => s.needsAttention)
  if (fading.length) {
    return {
      ready: false,
      blocked: true,
      newest: null,
      reason: `${list(fading.map((s) => s.habit.name))} ${fading.length === 1 ? 'was formed but has' : 'were formed but have'} lost strength. Steady ${fading.length === 1 ? 'it' : 'them'} before starting something new.`
    }
  }
  const active = statuses.filter((s) => s.habit.active && !s.habit.queued && s.stage !== 'formed')
  const newest = [...active].sort((a, b) => b.habit.startDate.localeCompare(a.habit.startDate))[0] ?? null
  if (!newest) return { ready: true, newest: null, reason: 'Every active habit is formed, so there is room for a new one.' }
  const name = newest.habit.name
  if (newest.habit.startDate > today) {
    return { ready: false, newest, reason: `${name} starts ${shortDate(newest.habit.startDate)}. Give it two steady weeks first.` }
  }
  const held = daysBetween(newest.habit.startDate, today)
  if (held < HOLD_DAYS) {
    const left = HOLD_DAYS - held
    return { ready: false, newest, reason: `${name} is ${held} day${held === 1 ? '' : 's'} in. Give it ${left} more day${left === 1 ? '' : 's'} before adding the next.` }
  }
  if (newest.scheduled14 < 3 || newest.kept14 / newest.scheduled14 < FORMED_KEPT_RATE) {
    return { ready: false, newest, reason: `${name} was kept ${newest.kept14} of ${newest.scheduled14} times in the last two weeks. Aim for 80% before adding the next.` }
  }
  return { ready: true, newest, reason: `${name} has held for two weeks (${newest.kept14} of ${newest.scheduled14}). Time to add the next one.` }
}

/** Starter habits shaped by the weekly plan in Settings. Everything is editable. */
export function starterHabits(plan: WeeklyPlan, today: string, newId: () => string): Habit[] {
  const daysWith = (kind: ActivityKind, fallback: number[]) => {
    const d = plan.map((kinds, i) => (kinds.includes(kind) ? i : -1)).filter((i) => i >= 0)
    return d.length ? d : fallback
  }
  return [
    {
      id: newId(),
      name: 'Morning row',
      kind: 'row',
      days: daysWith('row', [2, 6]),
      cue: 'After my alarm, before breakfast',
      time: '07:00',
      fullMinutes: 25,
      minimumMinutes: 5,
      startDate: today,
      active: true
    },
    {
      id: newId(),
      name: 'Lifting',
      kind: 'lift',
      days: daysWith('lift', [0, 1, 3, 4]),
      cue: 'After I get home and change',
      time: '18:00',
      fullMinutes: 50,
      minimumMinutes: 15,
      startDate: today,
      active: true
    },
    {
      id: newId(),
      name: 'Daily walk',
      kind: 'walk',
      days: [0, 1, 2, 3, 4, 5, 6],
      cue: 'After my morning coffee',
      time: '06:30',
      fullMinutes: 30,
      minimumMinutes: 10,
      startDate: today,
      active: true
    }
  ]
}

export function validHabit(h: unknown): h is Habit {
  const x = h as Habit
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof x.id === 'string' &&
    x.id.length > 0 &&
    x.id.length <= 40 &&
    typeof x.name === 'string' &&
    x.name.trim().length > 0 &&
    x.name.length <= 60 &&
    typeof x.kind === 'string' &&
    Array.isArray(x.days) &&
    x.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) &&
    typeof x.cue === 'string' &&
    x.cue.length <= 120 &&
    (x.time === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)) &&
    Number.isInteger(x.fullMinutes) &&
    x.fullMinutes >= 1 &&
    x.fullMinutes <= 600 &&
    Number.isInteger(x.minimumMinutes) &&
    x.minimumMinutes >= 1 &&
    x.minimumMinutes <= x.fullMinutes &&
    /^\d{4}-\d{2}-\d{2}$/.test(x.startDate) &&
    typeof x.active === 'boolean' &&
    (x.endDate == null || /^\d{4}-\d{2}-\d{2}$/.test(x.endDate)) &&
    (x.pauses == null ||
      (Array.isArray(x.pauses) &&
        x.pauses.length <= 50 &&
        x.pauses.every(
          (p) => /^\d{4}-\d{2}-\d{2}$/.test(p?.from) && (p.to === null || /^\d{4}-\d{2}-\d{2}$/.test(p.to))
        ))) &&
    (x.queued == null || typeof x.queued === 'boolean') &&
    (x.queueOrder == null || Number.isInteger(x.queueOrder)) &&
    (x.todoistTaskIds == null ||
      (Array.isArray(x.todoistTaskIds) &&
        x.todoistTaskIds.length <= 20 &&
        x.todoistTaskIds.every((t) => typeof t === 'string' && t.length > 0 && t.length <= 40))) &&
    (x.restartUntil == null || /^\d{4}-\d{2}-\d{2}$/.test(x.restartUntil)) &&
    (x.retiredOn == null || /^\d{4}-\d{2}-\d{2}$/.test(x.retiredOn)) &&
    (x.retiredRules == null ||
      (typeof x.retiredRules === 'object' &&
        !Array.isArray(x.retiredRules) &&
        Object.keys(x.retiredRules).length <= 20 &&
        Object.entries(x.retiredRules).every(([k, v]) => k.length <= 40 && typeof v === 'string' && v.length <= 200)))
  )
}

/** Pauses or resumes a habit, keeping its history either side of the pause. */
export function setActive(habit: Habit, active: boolean, today: string): Habit {
  if (habit.active === active) return habit
  if (active && habit.retiredOn) habit = { ...habit, retiredOn: null }   // 0.27: back from retirement
  const pauses = [...(habit.pauses ?? [])]
  if (!active) pauses.push({ from: today, to: null })
  else {
    const open = pauses.findIndex((p) => p.to === null)
    const was = pauses[open]
    if (was) pauses[open] = { ...was, to: today }
  }
  return { ...habit, active, pauses: pauses.filter((p) => p.to === null || p.to > p.from) }
}

/**
 * 0.32: a sick day. Every running habit gets a one-day pause on `date`, so the day isn't scheduled: no miss, no dip
 * in strength, and the miss streak and "don't miss twice" carry on as if the day weren't there. Habits already paused
 * that day, retired or still queued are left as they are.
 */
export function markSickDay(habits: Habit[], date: string): Habit[] {
  const day = { from: date, to: addDays(date, 1) }
  return habits.map((h) =>
    !h.active || h.queued || pausedOn(h, date) ? h : { ...h, pauses: [...(h.pauses ?? []), day] }
  )
}

/** Takes a sick day back: removes the one-day pauses `markSickDay` added for `date` and nothing else. */
export function unmarkSickDay(habits: Habit[], date: string): Habit[] {
  const to = addDays(date, 1)
  return habits.map((h) =>
    (h.pauses ?? []).some((p) => p.from === date && p.to === to)
      ? { ...h, pauses: (h.pauses ?? []).filter((p) => !(p.from === date && p.to === to)) }
      : h
  )
}
