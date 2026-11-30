// 0.28 The week so far, as a comment on your weekly review task in Todoist, so the Sunday recap on your phone has
// Arete's side (sleep, weight, active minutes, food, habits to keep) without Arete having to be on at 6:16pm. One
// comment a week, rewritten in place whenever its numbers change; it says when it was last brought up to date.
import { addDays, toLocalDate, weekStartOf } from '../shared/logic.ts'
import { bodyWeek, habitWeekCounts, keepingLines, reviewTaskOf, summaryComment } from '../shared/weekSummary.ts'
import { garminConnected } from './garmin.ts'
import { Todoist } from './todoist.ts'
import { log } from './log.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'

const STAMP = new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })

/** Builds this week's summary (Monday to today). */
export function weekSummaryText(settings: Settings, repo: Repo, now = new Date()): { weekStart: string; text: string } {
  const today = toLocalDate(now)
  const start = weekStartOf(today)
  const range = { start, end: today, partial: addDays(start, 6) !== today || now.getHours() < 21 }
  const activities = repo.allActivities()
  const pub = settings.public()
  const body = bodyWeek({
    today,
    range,
    activities,
    typical: pub.typicalMinutes,
    activeGoal: pub.activeMinutesGoal,
    plan: settings.plan,
    program: settings.program,
    nights: garminConnected(settings) ? repo.listNights(addDays(start, -1), today) : null,
    sleepGoal: pub.sleepGoalMinutes,
    weights: repo.listWeights(addDays(start, -21), today),
    meals: repo.listMealsRange(start, today),
    units: pub.units
  })
  const habits = settings.habits
  return { weekStart: start, text: summaryComment(body, keepingLines(habits, activities, today), habitWeekCounts(habits, activities, start, today)) }
}

/** Puts this week's summary on the weekly review task, or brings its comment up to date. Quiet when nothing changed. */
export async function syncWeekSummary(settings: Settings, repo: Repo, now = new Date()): Promise<void> {
  const token = settings.getSecret('todoist')
  if (!token) return
  const { weekStart, text } = weekSummaryText(settings, repo, now)
  const prev = settings.weekSummary
  if (prev && prev.weekStart === weekStart && prev.text === text) return
  const td = new Todoist(token)
  const task = reviewTaskOf(await td.search<{ id: string; content: string; due?: { date: string; is_recurring?: boolean } | null }>('weekly review'))
  if (!task) return
  const full = `${text}\nAs of ${STAMP.format(now)}. Arete updates this while your PC is on; it can't be fresher than the last time it was.`
  let commentId = prev && prev.weekStart === weekStart && prev.taskId === task.id ? prev.commentId : null
  if (commentId && !(await td.updateComment(commentId, full))) commentId = null
  if (!commentId) commentId = await td.addCommentId(task.id, full)
  settings.setWeekSummary({ weekStart, taskId: task.id, commentId, text })
  log('week summary', prev?.weekStart === weekStart ? 'updated' : 'posted', weekStart)
}
