// Arete's side of the day, built from its data: what Praxis asks for (the dayView, weekReview and trainingHistory
// operations in ops.ts) and what the bridge file to a separate Praxis carries (bridge.ts). One set of builders for both,
// all from the pure ones in shared/bridge.ts.
import { toLocalDate, addDays } from '../shared/logic.ts'
import { areteToday, bridgeTraining, bridgeWeek, type AreteToday, type BridgeTraining, type BridgeWeek, type AreteDay, type EngineTick } from '../shared/bridge.ts'
import { bodyWeek, reviewWeekStart } from '../shared/weekSummary.ts'
import { goalProgress } from '../shared/goals.ts'
import { liftHistories } from '../shared/progress.ts'
import { garminConnected } from './garmin.ts'
import { currentRoutines } from './routines.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'
import { log } from './log.ts'

/** What the builders read. */
export interface DaySource {
  repo: Repo
  settings: Settings
  appVersion: string
  /** Habit ticks told to the engine that the habit sync hasn't closed in Todoist yet (none for the bridge file). */
  waiting?: (today: string) => EngineTick[]
}

/** Your nights from Garmin for the last 30 days, or null when it isn't connected (then there's no readiness). */
function recentNights(s: DaySource, today: string) {
  return garminConnected(s.settings) ? s.repo.listNights(addDays(today, -29), today) : null
}

/** Today: habits (with their task ids), today's sessions, food count, program week, routine targets, readiness, sync, sick. */
export function buildDayView(s: DaySource, now = new Date()): AreteDay {
  const today = toLocalDate(now)
  const { repo, settings, appVersion } = s
  const activities = repo.allActivities()
  const units = settings.public().units
  const goals = settings.liftGoals.map((g) => goalProgress(g, liftHistories(activities), today, units))
  const nights = recentNights(s, today)
  // No plan here, so no training history: trainingHistory answers that on its own.
  const file = areteToday(settings.habits, activities, repo.listMeals(today), today, appVersion, now, {
    units,
    program: settings.program,
    routines: currentRoutines(),
    goals,
    sick: settings.sick,
    ...(nights ? { nights } : {})
  })
  const day: AreteDay = { ...file, ticks: s.waiting?.(today) ?? [] }
  // 0.15: each service's last sync, for Praxis's connections panel (just whether it worked, when, and its short message).
  const ls = settings.public().lastSync ?? {}
  day.sync = Object.fromEntries(
    Object.entries(ls).map(([k, v]) => [k, { ok: !!v?.ok, at: String(v?.at ?? ''), message: String(v?.message ?? '').slice(0, 160) }])
  )
  return day
}

/**
 * 0.15: the habit review for the last full week (this week on Sundays), for Praxis's weekly review; null with no active
 * habits. 0.28: with the body for the same week. A failure there only leaves the body out.
 */
export function buildWeekReview(s: DaySource, now = new Date()): BridgeWeek | null {
  const today = toLocalDate(now)
  const { repo, settings } = s
  const activities = repo.allActivities()
  let body: ReturnType<typeof bodyWeek> | undefined
  try {
    const rw = reviewWeekStart(today)
    const pub = settings.public()
    body = bodyWeek({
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
      units: pub.units
    })
  } catch (err) {
    log('bridge: no body summary', err)
  }
  return bridgeWeek(settings.habits, activities, today, body) ?? null
}

/** 0.30: the last four weeks of training and sleep, the weekly plan and the program, for Praxis's weekly planner. */
export function buildTrainingHistory(s: DaySource, now = new Date()): BridgeTraining {
  const today = toLocalDate(now)
  const { repo, settings } = s
  return bridgeTraining(settings.habits, repo.allActivities(), recentNights(s, today), settings.plan, settings.program, today)
}

/** Arete's bridge file for today: the day, the training history and the week's review together. */
export function buildAreteToday(s: DaySource, now = new Date()): AreteToday {
  // The file never carries the engine's own ticks: a separate Praxis hands over its ticks in its own file.
  const { ticks: _ticks, ...day } = buildDayView(s, now)
  const week = buildWeekReview(s, now)
  // Settings always have a plan; the guard keeps a file going out from a partial one, as before.
  const training = s.settings.plan ? buildTrainingHistory(s, now) : undefined
  return { ...day, ...(training ? { training } : {}), ...(week ? { week } : {}) }
}
