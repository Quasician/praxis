// Keeps habits, Todoist and Arete in step. Todoist is where habits live:
// - every task labelled @habit becomes a habit (recurring ones are active,
//   undated ones wait in the queue); Arete never makes daily copies;
// - ticking a habit's task in Todoist logs it in Arete;
// - 0.29 one owner per habit: Arete is the only app that closes a habit's task. Praxis
//   lists its ticks in the bridge file (done or skip) and Arete logs and closes them
//   (Praxis still closes the task itself when Arete isn't running; step 3 logs that);
// - doing the habit (synced from Hevy, Concept2 or Garmin, or ticked in Arete) closes
//   the task, which moves it to its next date;
// - a habit made in Arete gets one recurring @habit task in the Inbox;
// - on Sundays, the weekly review goes in the Inbox.
import { addDays, toLocalDate, weekStartOf } from '../shared/logic.ts'
import { doneLevel, habitStatus, restartHabit, restarting, retireHabit, type Habit } from '../shared/habits.ts'
import { HABIT_LABEL, dueStringFor, mergeTodoistHabits, ruleStarting, taskDueOn } from '../shared/todoistHabits.ts'
import { reviewText, weeklyReview } from '../shared/review.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'
import type { HostTasks } from './host.ts'
import type { TickSource } from '../shared/bridge.ts'
import { Todoist } from './todoist.ts'
import { minutesForTick, skippedInPraxis, ticksToApply } from '../shared/bridge.ts'
import { log } from './log.ts'
import { isSickDay } from '../shared/sickDay.ts'
import { restsOn } from '../shared/away.ts'

export function inRecovery(settings: Settings, today: string): boolean {
  return !!settings.recoveryUntil && today <= settings.recoveryUntil
}

function linked(h: Habit): boolean {
  return (h.todoistTaskIds ?? []).length > 0
}

let running: Promise<string | null> | null = null

/** Runs one pass. Returns an error message for the UI, or null. Safe to call often. */
export function syncHabitTasks(
  settings: Settings,
  repo: Repo,
  host: HostTasks,
  now = new Date(),
  readPraxis: (now: Date) => TickSource | null = () => null,
  /** Today's ticks: the change that finishes each one's task, and the tasks put back since (TickStore). */
  told: { changeOf: (taskId: string) => string | undefined; putBack: string[] } = { changeOf: () => undefined, putBack: [] }
): Promise<string | null> {
  if (running) return running
  running = (async () => {
    const token = settings.getSecret('todoist')
    if (!token || !settings.habitTasks) return null
    const td = new Todoist(token)
    const today = toLocalDate(now)
    // One name per habit, task and day, so a pass that didn't hear Todoist's answer never finishes a task twice.
    const finish = (h: Habit, taskId: string, how: 'done' | 'skip', change = `habit ${h.id} ${taskId} ${today} ${how}`) =>
      host.finish({ change, taskId, how, by: today })
    try {
      // 1. Habits from @habit tasks. Read and write in one step so edits made in
      //    the window meanwhile aren't overwritten.
      const tasks = await td.habitTasks()
      const merged = mergeTodoistHabits(settings.habits, tasks, today)
      if (merged.added.length || merged.paused.length)
        log('todoist habits merged', `${tasks.length} @habit tasks`, `${merged.added.length} added`, `${merged.paused.length} paused`)
      if (JSON.stringify(merged.habits) !== JSON.stringify(settings.habits)) settings.update({ habits: merged.habits })

      // 2. Tidy away the one-off daily tasks earlier versions made.
      for (const row of repo.openHabitTasks()) {
        await td.deleteTask(row.taskId)
        repo.saveHabitTask(row.habitId, row.date, row.taskId, 'removed')
      }

      // 3. Ticked in Todoist (or by Praxis while Arete wasn't running): log it here.
      const praxis = readPraxis(now)
      const byTask = new Map<string, Habit>()
      for (const h of settings.habits) for (const id of h.todoistTaskIds ?? []) byTask.set(id, h)
      if (byTask.size) {
        const done = await td.completions(new Date(now.getTime() - 3 * 86_400_000))
        const putBack = [...told.putBack]
        for (const c of done.sort((a, b) => a.at.localeCompare(b.at))) {
          const h = byTask.get(c.taskId)
          if (!h) continue
          const date = toLocalDate(new Date(c.at))
          if (date < h.startDate || date > today || repo.habitHandled(h.id, date)) continue
          // Ticked and taken back: Todoist's log keeps that tick. One more today, on your phone say, still counts.
          if (repo.habitTask(h.id, date)) {
            const i = putBack.indexOf(c.taskId)
            if (i >= 0) putBack.splice(i, 1)
            if (i >= 0 || date < today) continue
          }
          if (date === today && skippedInPraxis(c.taskId, praxis)) {
            repo.saveHabitTask(h.id, date, c.taskId, 'skipped')
            continue
          }
          if (doneLevel(h, date, repo.listActivities(date, date)) === 'none') {
            // Its tiny version done in Praxis counts as the minimum, not the full length.
            const minutes = minutesForTick(h, c.taskId, date === today ? praxis : null, inRecovery(settings, date) || restarting(h, date))
            repo.addHabitCheckIn(h.kind, date, h.name, minutes)
          }
          repo.saveHabitTask(h.id, date, c.taskId, 'closed')
          log('todoist tick logged', h.id, date)
        }
      }

      // 3b. Ticked in Praxis, which hands its habit ticks to Arete instead of closing the task itself.
      //     Done: log it (its tiny version counts as the minimum) and close the task. Skip: close it, log nothing.
      for (const t of ticksToApply(settings.habits, praxis?.habitTicks ?? [], (id) => repo.habitHandled(id, today))) {
        const h = t.habit
        if (t.how === 'done' && doneLevel(h, today, repo.listActivities(today, today)) === 'none') {
          const minutes = minutesForTick(h, t.taskId, praxis, inRecovery(settings, today) || restarting(h, today))
          repo.addHabitCheckIn(h.kind, today, h.name, minutes)
        }
        // Close today's occurrence (or the latest one left overdue). One that has already moved on (Praxis closed it
        // itself while Arete was away) is left alone, so a repeating task never jumps two dates.
        const change = told.changeOf(t.taskId)
        const taskId = change ? t.taskId : taskDueOn(tasks, h.todoistTaskIds!, today)?.id
        if (taskId) await finish(h, taskId, t.how, change)
        repo.saveHabitTask(h.id, today, taskId ?? t.taskId, t.how === 'skip' ? 'skipped' : 'closed')
        log('praxis tick applied', h.id, today, t.how)
      }

      // 3c. A sick day. Today's habit tasks are skipped (closed, nothing logged) so they come back on their next
      //     day instead of waiting overdue. Only today's own occurrence, and only once: one already handled is left alone.
      //     The same for each habit resting while you're away.
      const sick = isSickDay(settings.sick, today)
      for (const h of settings.habits.filter((x) => linked(x) && !x.queued && (sick || restsOn(settings.away, x.id, today)))) {
        if (repo.habitHandled(h.id, today)) continue
        const task = taskDueOn(tasks, h.todoistTaskIds!, today)
        if (!task || task.due?.date.slice(0, 10) !== today) continue
        await finish(h, task.id, 'skip')
        repo.saveHabitTask(h.id, today, task.id, 'skipped')
        log(sick ? 'sick day: habit task skipped' : 'away: habit task skipped', h.id, today)
      }

      // 4. Done here (or synced from Hevy, Concept2 or Garmin): tick its task, which moves it on.
      const todays = repo.listActivities(today, today)
      for (const h of settings.habits.filter((x) => x.active && linked(x))) {
        if (repo.habitHandled(h.id, today) || doneLevel(h, today, todays) === 'none') continue
        const task = taskDueOn(tasks, h.todoistTaskIds!, today)
        if (!task) continue
        await finish(h, task.id, 'done')
        repo.saveHabitTask(h.id, today, task.id, 'closed')
        log('todoist task ticked', h.id, today)
      }

      // 5. Habits made in Arete get one recurring task, so Praxis can plan around them.
      for (const h of settings.habits.filter((x) => x.active && !x.queued && !linked(x) && x.days.length)) {
        const task = await td.createTask({
          content: h.name,
          description: `${h.cue}. The ${h.minimumMinutes}-minute minimum still counts. Tracked in Arete.`,
          dueString: dueStringFor(h.days, h.time, h.startDate > today ? h.startDate : undefined),
          durationMinutes: h.fullMinutes,
          labels: [HABIT_LABEL]
        })
        settings.update({ habits: settings.habits.map((x) => (x.id === h.id ? { ...x, todoistTaskIds: [task.id] } : x)) })
      }

      // 6. Sunday: last full week's review, once.
      const habits = settings.habits.filter((h) => h.active)
      const thisWeek = weekStartOf(today)
      // When Praxis is running it shows the habit review inside its own weekly review, so no second task.
      if (addDays(thisWeek, 6) === today && habits.length && settings.lastReviewWeek !== thisWeek && praxis) {
        settings.setLastReviewWeek(thisWeek)
      } else if (addDays(thisWeek, 6) === today && habits.length && settings.lastReviewWeek !== thisWeek) {
        const review = weeklyReview(habits, repo.allActivities(), thisWeek, today)
        await td.createTask({ content: 'Arete weekly review', description: reviewText(review), dueString: 'today' })
        settings.setLastReviewWeek(thisWeek)
      }
      return null
    } catch (err) {
      log('todoist habits FAILED', err)
      return err instanceof Error ? err.message : String(err)
    }
  })().finally(() => {
    running = null
  })
  return running
}

/**
 * Starts a queued habit: gives its Todoist task its days and time (or, for a
 * habit with no task, just starts it here).
 */
export async function startQueuedHabit(
  settings: Settings,
  habitId: string,
  plan: { days: number[]; time: string | null; startDate: string; fullMinutes: number }
): Promise<void> {
  const h = settings.habits.find((x) => x.id === habitId)
  if (!h || !h.queued) throw new Error('That habit is not in the queue.')
  const ids = h.todoistTaskIds ?? []
  const token = settings.getSecret('todoist')
  if (ids.length && token && settings.habitTasks) {
    await new Todoist(token).updateTask(ids[0], {
      dueString: dueStringFor(plan.days, plan.time, plan.startDate),
      durationMinutes: plan.fullMinutes
    })
  }
  settings.update({
    habits: settings.habits.map((x) =>
      x.id === habitId
        ? {
            ...x,
            queued: false,
            active: true,
            days: [...plan.days].sort(),
            time: plan.time,
            startDate: plan.startDate,
            fullMinutes: plan.fullMinutes,
            minimumMinutes: Math.min(x.minimumMinutes, plan.fullMinutes),
            pauses: []
          }
        : x
    )
  })
}

/**
 * 0.27 Keeping habits: restart one after a lapse (today or on a later day: its Todoist tasks start repeating again from
 * that day, so the missed ones don't pile up), retire one on purpose (its tasks lose their date, so Praxis stops
 * planning them, and their repeat rules are kept for later), or bring a retired one back (the rules return).
 */
export async function keepHabit(settings: Settings, repo: Repo, habitId: string, action: 'restart' | 'retire', from?: string): Promise<void> {
  const h = settings.habits.find((x) => x.id === habitId)
  if (!h || h.queued) throw new Error('That habit no longer exists.')
  const today = toLocalDate(new Date())
  const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) && from >= today && from <= addDays(today, 14) ? from : today
  const status = habitStatus(h, repo.allActivities(), today)
  const token = settings.getSecret('todoist')
  const td = token && settings.habitTasks ? new Todoist(token) : null
  const ids = h.todoistTaskIds ?? []
  let next: Habit
  if (action === 'retire') {
    // Rules saved by an earlier attempt that stopped partway are kept: those tasks may already have lost their dates.
    const rules: Record<string, string> = { ...(h.retiredRules ?? {}) }
    if (td) {
      for (const id of ids) {
        const t = await td.task<{ id: string; due?: { string?: string; is_recurring?: boolean } | null }>(id)
        if (t?.due?.is_recurring && t.due.string) rules[id] = t.due.string.slice(0, 200)
      }
      // Save the rules before clearing any date, so a failure partway (the network drops) can't lose them.
      if (Object.keys(rules).length) {
        settings.update({ habits: settings.habits.map((x) => (x.id === habitId ? { ...x, retiredRules: rules } : x)) })
      }
      for (const id of Object.keys(rules)) if (ids.includes(id)) await td.updateTask(id, { dueString: 'no date' })
    }
    next = { ...retireHabit(status, today), retiredRules: Object.keys(rules).length ? rules : null }
    log('habit retired', h.id, Object.keys(rules).length)
  } else {
    if (td) {
      const kept = h.retiredRules ?? {}
      for (const id of ids) {
        const rule = kept[id] ?? (await td.task<{ id: string; due?: { string?: string; is_recurring?: boolean } | null }>(id))?.due?.string
        if (rule) await td.updateTask(id, { dueString: ruleStarting(rule, start) })
      }
    }
    next = restartHabit(status, today, start)
    log('habit restarted', h.id, start)
  }
  settings.update({ habits: settings.habits.map((x) => (x.id === habitId ? next : x)) })
}
