// Every operation the window can ask of the engine, in one table: the name the window calls, and what it does. Arete's
// own window reaches them over IPC (ipc.ts); Praxis's server serves the same table over its local HTTP route. Each
// one's arguments are checked against its schema in src/shared/ipcArgs.ts before it runs (callOp), and each one's
// arguments and result are the ones AreteApi (src/shared/types.ts) promises the window.
// Operations that need the desktop itself (a file picker, the clipboard, the updater, backups) stay in ipc.ts and
// backupIpc.ts: SHELL_CHANNELS names them.
import crypto from 'node:crypto'
import { log } from './log.ts'
import { checkArgs, OP_KINDS, type IpcChannel, type OpName } from '../shared/ipcArgs.ts'
import type { Engine } from './host.ts'
import { habitSyncSoon, runHabitSync, runSync } from './engine.ts'
import { tickStore } from './ticks.ts'
import { connectWithings, disconnectWithings } from './withings.ts'
import { estimateMeal } from './estimate.ts'
import { claudeCodeStatus } from './claudeCode.ts'
import { inRecovery, keepHabit, startQueuedHabit } from './habitSync.ts'
import { doneLevel, habitStatus, restarting } from '../shared/habits.ts'
import { goalProgress } from '../shared/goals.ts'
import { liftHistories } from '../shared/progress.ts'
import { skyGoals, SLEEP_NIGHTS } from '../shared/skyGoals.ts'
import { dailyTargets } from '../shared/intake.ts'
import { balanceAt, loggedDays, WINDOW_DAYS } from '../shared/energy.ts'
import { garminConnected } from './garmin.ts'
import { announceWins } from './announce.ts'
import { applySickDay } from './sickDay.ts'
import { setAway, validAway, type Away } from '../shared/away.ts'
import { buildDayView, buildTrainingHistory, buildWeekReview } from './today.ts'
import { checkVault, ensureBookNote, keepPassage, markFinished } from './vault.ts'
import { obsidianLink } from '../shared/bookNotes.ts'
import { applyProgression, previewProgression, routineExerciseNames } from './progress.ts'
import { morningTrend, toLocalDate } from '../shared/logic.ts'
import type { WeightGoal } from '../shared/targets.ts'
import { addDays, buildWeek } from '../shared/logic.ts'
import type { AreteApi, NewActivity, NewMeal, NewWeight, SecretName, SettingsPatch } from '../shared/types.ts'
import { MEAL_SLOTS, TYPED_SECRETS, type MealSlot } from '../shared/types.ts'
import { Todoist } from './todoist.ts'
import { parseBook, readingPlan, readingSessionTask, READING_PROJECT, type Book, type BookTask, type ReadingView } from '../shared/reading.ts'
import { findDuplicate, planChanges, PlanEditError, type EditOptions, type PlanEdit, type TaskChange } from '../shared/readingEdit.ts'
import { cookbookFrom, type Recipe } from '../shared/cookbook.ts'
import { feedbackLine, mealPlanDays, parseFeedback, parseMenu, type CookTask, reasonLine, REASONS, VERDICTS, type PlannedMeal, type Reason, type Verdict } from '../shared/menu.ts'


export { SHELL_CHANNELS, OP_KINDS, type OpName } from '../shared/ipcArgs.ts'

/** Praxis asking for a sync is honoured at most this often. */
const SYNC_GAP_MS = 3 * 60_000

/** An operation: the arguments the window passes, and its answer (now or later). */
type Op<K extends OpName> = (...args: Parameters<AreteApi[K]>) => ReturnType<AreteApi[K]> | Awaited<ReturnType<AreteApi[K]>>
export type Ops = { [K in OpName]: Op<K> }

/** A call's checked arguments; a call that doesn't fit is refused with the field's name (logged by the caller). */
export function argsFor(channel: IpcChannel, args: unknown[]): unknown[] {
  const c = checkArgs(channel, args)
  if (!c.ok) throw new Error(`Arete couldn't read that request (${c.error}).`)
  return c.args
}

/**
 * Why a call was refused before it ran, with the HTTP status Praxis's server answers it with: no such operation (404),
 * arguments that don't fit (400), or a change asked of a look-only engine (403).
 */
export class OpRefused extends Error {
  readonly status: 400 | 403 | 404
  constructor(message: string, status: 400 | 403 | 404) {
    super(message)
    this.status = status
  }
}

/**
 * Runs one operation by name with unchecked arguments, as a window or a web page sends them. Look-only runs only the
 * operations OP_KINDS calls reads: the one place a change is refused, whichever operation asks for it.
 */
export async function callOp(ops: Ops, name: string, args: unknown[], opts: { lookOnly?: boolean } = {}): Promise<unknown> {
  if (!Object.hasOwn(ops, name)) throw new OpRefused(`Arete has no operation called ${name.slice(0, 40)}.`, 404)
  const op = name as OpName
  if (opts.lookOnly && OP_KINDS[op] !== 'read') throw new OpRefused('Arete is look-only here, so nothing was changed.', 403)
  const c = checkArgs(op, args)
  if (!c.ok) throw new OpRefused(`Arete couldn't read that request (${c.error}).`, 400)
  const fn = ops[op] as (...a: unknown[]) => unknown
  return await fn(...c.args)
}

export function buildOps(e: Engine): Ops {
  const { repo, settings, host } = e
  let menuCache: { at: number; meals: PlannedMeal[] } | null = null
  let cookCache: { at: number; tasks: CookTask[] } | null = null
  let bookCache: { at: number; recipes: Recipe[] } | null = null
  // The reading plan, read from Todoist at most every ten minutes (or when you ask).
  let readingCache: { at: number; view: ReadingView; open: Set<string>; session: { id: string; labels: string[] } | null } | null = null
  const ops: Partial<Ops> = {}
  const op = <K extends OpName>(name: K, fn: Ops[K]): void => {
    ops[name] = fn
  }

  op('appInfo', () => ({ version: host.version, packaged: host.packaged }))
  // When Praxis last wrote its bridge file, so the window can say when it has gone quiet.
  // Habit ticks told directly (the combined app), kept until the habit sync closes their tasks in Todoist.
  const ticks = tickStore(host.dataDir)
  const habitOfTask = (taskId: string) => settings.habits.find((h) => h.active && !h.queued && (h.todoistTaskIds ?? []).includes(taskId))
  /** Ticks whose task is still to be finished: its habit isn't handled today, or Todoist can't be reached. */
  const waiting = (today: string) =>
    ticks
      .list(today)
      .filter((t) => {
        const h = habitOfTask(t.taskId)
        return !!h && (!repo.habitHandled(h.id, today) || (!!t.change && host.tasks.waits(t.change)))
      })
      .map(({ taskId, how, at }) => ({ taskId, how, at }))

  // What Praxis asks of Arete's side, straight from the data (the same builders as the bridge file).
  const source = { repo, settings, appVersion: host.version, waiting }
  op('dayView', () => buildDayView(source))
  op('weekReview', () => buildWeekReview(source))
  op('trainingHistory', () => buildTrainingHistory(source))
  op('getSettings', () => settings.public())
  op('updateSettings', (patch: SettingsPatch) => {
    const { weightGoal, ...rest } = patch
    if (typeof patch.vaultPath === 'string') {
      const bad = checkVault(patch.vaultPath.trim())
      if (bad) throw new Error(bad)
    }
    if (weightGoal !== undefined) settings.setWeightGoal(weightGoal === null ? null : startWeightGoal(weightGoal, repo))
    settings.update(rest)
    if (patch.openAtLogin !== undefined) host.openAtLogin?.(settings.openAtLogin)
    if (patch.habits !== undefined || patch.habitTasks !== undefined || patch.recoveryUntil !== undefined) {
      void runHabitSync(e)
    }
    return settings.public()
  })
  op('setSecret', (name: SecretName, value: string | null) => {
    if (!TYPED_SECRETS.includes(name)) throw new Error('That key is managed by Arete.')
    settings.setSecret(name, value)
    if (name === 'todoist' && value) void runHabitSync(e)
    return settings.public()
  })

  op('connectWithings', async () => {
    await connectWithings(settings, host.openExternal)
    await runSync(e).catch(() => undefined)
    return settings.public()
  })
  op('disconnectWithings', () => {
    disconnectWithings(settings)
    settings.clearSync('withings')
    log('withings', 'disconnected')
    return settings.public()
  })

  op('getWeek', (weekStart: string) =>
    buildWeek(weekStart, settings.plan, repo.listActivities(weekStart, addDays(weekStart, 6)), settings.program)
  )
  op('listActivities', (from: string, to: string) => repo.listActivities(from, to))
  op('addActivity', (input: NewActivity) => repo.addActivity(input))
  op('deleteActivity', (id: number) => repo.deleteActivity(id))

  op('listWeights', (from: string, to: string) => repo.listWeights(from, to))
  op('addWeight', (input: NewWeight) => repo.addWeight(input))
  op('deleteWeight', (id: number) => repo.deleteWeight(id))

  op('listMeals', (date: string) => repo.listMeals(date))
  op('listMealsRange', (from: string, to: string) => repo.listMealsRange(from, to))
  op('estimateMeal', async (id: number) => {
    const meal = repo.getMeal(id)
    if (!meal) throw new Error('That meal no longer exists.')
    const estimate = await estimateMeal(meal, settings.getSecret('anthropic'))
    return repo.saveMealEstimate(id, estimate)
  })
  // How meal estimates reach Claude: Claude Code on this PC (your subscription), else the Anthropic key.
  op('claudeStatus', async (fresh?: boolean) => {
    const cli = await claudeCodeStatus(fresh === true)
    return { claudeCode: cli, apiKey: !!settings.getSecret('anthropic'), via: cli.loggedIn ? 'claude-code' : settings.getSecret('anthropic') ? 'api' : null }
  })
  op('listNights', (from: string, to: string) => repo.listNights(from, to))
  op('addMeal', (input: NewMeal) => repo.addMeal(input))
  // The menu the grocery autopilot put in Todoist, read at most every 10 minutes.
  op('plannedMeals', async (date: string) => {
    const token = settings.getSecret('todoist')
    if (!token) return []
    if (!menuCache || Date.now() - menuCache.at > 10 * 60_000) {
      const td = new Todoist(token)
      const tasks = await td.menuTasks()
      const meals: PlannedMeal[] = []
      for (const t of tasks) {
        // What you already said about each meal lives in the menu task's comments.
        const said = parseFeedback(await td.comments(t.id).catch(() => []))
        for (const m of parseMenu(t.description ?? '')) {
          const f = said.get(`${m.date}|${m.slot}`)
          meals.push({ ...m, taskId: t.id, ...(f ? { feedback: f } : {}) })
        }
      }
      menuCache = { at: Date.now(), meals }
    }
    return menuCache.meals.filter((m) => m.date === date)
  })
  // The whole week's plan from today on, each meal with the cook task that makes it (its instructions).
  op('mealPlan', async (from: string) => {
    const token = settings.getSecret('todoist')
    if (!token) return []
    await (ops.plannedMeals as Ops['plannedMeals'])(from) // fills menuCache (meals and what you've said about them)
    if (!cookCache || Date.now() - cookCache.at > 10 * 60_000) {
      cookCache = { at: Date.now(), tasks: await new Todoist(token).cookTasks() }
    }
    return mealPlanDays(menuCache?.meals ?? [], cookCache.tasks, from)
  })
  // The cookbook, from the @arete-cookbook task's comments (one recipe each). Read again after 10 minutes.
  op('cookbook', async () => {
    const token = settings.getSecret('todoist')
    if (!token) return []
    if (!bookCache || Date.now() - bookCache.at > 10 * 60_000) {
      bookCache = { at: Date.now(), recipes: cookbookFrom(await new Todoist(token).cookbookComments()) }
    }
    return bookCache.recipes
  })
  // Ate, skipped, more of this, not again: one comment on the menu task, for the grocery autopilot.
  op('mealFeedback', async (input: { taskId: string; date: string; slot: string; description: string; verdict: Verdict }) => {
    const token = settings.getSecret('todoist')
    if (!token) throw new Error('Add a Todoist token in Settings first.')
    if (!VERDICTS.includes(input.verdict)) throw new Error('Invalid verdict')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !MEAL_SLOTS.includes(input.slot as MealSlot)) throw new Error('Invalid meal')
    const planned = menuCache?.meals.find((m) => m.taskId === input.taskId && m.date === input.date && m.slot === input.slot)
    if (!planned) throw new Error('That meal is no longer on the menu.')
    await new Todoist(token).addComment(input.taskId, feedbackLine(planned, input.verdict))
    // Keep the cache in step instead of reading every comment again.
    const f = { ...(planned.feedback ?? {}) }
    if (input.verdict === 'ate') { f.ate = true; f.skipped = false }
    else if (input.verdict === 'skipped') { f.skipped = true; f.ate = false }
    else f.score = input.verdict === 'up' ? 1 : -1
    planned.feedback = f
    return planned
  })
  // A reason (too bland, great leftovers…), on or off, the same way.
  op('mealReason', async (input: { taskId: string; date: string; slot: string; reason: Reason; on: boolean }) => {
    const token = settings.getSecret('todoist')
    if (!token) throw new Error('Add a Todoist token in Settings first.')
    if (!(REASONS as readonly string[]).includes(input.reason)) throw new Error('Invalid reason')
    const planned = menuCache?.meals.find((m) => m.taskId === input.taskId && m.date === input.date && m.slot === input.slot)
    if (!planned) throw new Error('That meal is no longer on the menu.')
    await new Todoist(token).addComment(input.taskId, reasonLine(planned, input.reason, !!input.on))
    const set = new Set(planned.feedback?.reasons ?? [])
    if (input.on) set.add(input.reason)
    else set.delete(input.reason)
    planned.feedback = { ...(planned.feedback ?? {}), reasons: [...set] }
    return planned
  })
  op('deleteMeal', (id: number) => repo.deleteMeal(id))

  // Your Obsidian vault. Inside Praxis, Praxis's own setting is the only one.
  const vaultFor = (): string | null => {
    if (host.vaultPath) {
      const hosted = host.vaultPath()
      return hosted && !checkVault(hosted) ? hosted : null
    }
    const own = settings.vaultPath
    return own && !checkVault(own) ? own : null
  }
  /** A book's title, from the plan as last read (open, off the plan or finished). */
  const titleOf = (taskId: string): string | null => {
    const p = readingCache?.view.plan
    if (!p) return null
    return [...p.rounds.flatMap((r) => r.books), ...p.offPlan, ...p.finished].find((b) => b.id === taskId)?.title ?? null
  }

  // The Reading tab.
  op('readingPlan', async (fresh?: boolean): Promise<ReadingView> => {
    const token = settings.getSecret('todoist')
    const vault = vaultFor()
    if (!token) return { connected: false, project: READING_PROJECT, found: false, plan: null, sessionTask: null, vault }
    if (readingCache && !fresh && Date.now() - readingCache.at < 10 * 60_000) return { ...readingCache.view, vault }
    const td = new Todoist(token)
    const pid = await td.projectId(READING_PROJECT)
    type T = BookTask & { due?: { date: string; is_recurring?: boolean } | null }
    const open = pid ? await td.projectTasks<T>(pid) : []
    const done = pid ? await td.completedInProject<T>(pid, new Date(Date.now() - 400 * 86_400_000)) : []
    const local = (iso: string) => toLocalDate(new Date(iso))
    const plan = pid ? readingPlan([...open.map((t) => parseBook(t, local)), ...done.filter((t) => t.completed_at).map((t) => parseBook(t, local))]) : null
    // The reading sessions: a recurring "read…" task outside the plan that isn't a habit yet.
    const tracked = settings.habits.some((h) => h.kind === 'read' && (h.todoistTaskIds ?? []).length)
    const candidates = tracked ? [] : await td.search<{ id: string; content: string; labels?: string[]; due?: { date: string; is_recurring?: boolean } | null }>('read').catch(() => [])
    const s = readingSessionTask(candidates, new Set(open.map((t) => t.id)))
    const view: ReadingView = {
      connected: true,
      project: READING_PROJECT,
      found: !!pid,
      plan,
      sessionTask: s ? { id: s.id, content: s.content, due: s.due?.date ?? null } : null
    }
    readingCache = { at: Date.now(), view, open: new Set(open.map((t) => t.id)), session: s ? { id: s.id, labels: s.labels ?? [] } : null }
    return { ...view, vault }
  })
  // A line worth keeping goes into the book's note in your vault.
  op('keepLine', async (input: { taskId: string; text: string; page?: string }) => {
    const vault = vaultFor()
    if (!vault) throw new Error('Set your Obsidian vault first.')
    const title = titleOf(String(input?.taskId ?? ''))
    if (!title) throw new Error('That book is no longer in your reading list. Refresh and try again.')
    const text = typeof input.text === 'string' ? input.text.trim() : ''
    if (!text || text.length > 4000) throw new Error('Write the passage (up to 4,000 characters).')
    const page = typeof input.page === 'string' ? input.page.trim().slice(0, 40) : ''
    const note = keepPassage(vault, title, { text, date: toLocalDate(new Date()), ...(page ? { page } : {}) })
    log('reading', 'kept a line', note.length)
    return { note }
  })
  op('openBookNote', async (taskId: string) => {
    const vault = vaultFor()
    if (!vault) throw new Error('Set your Obsidian vault first.')
    const title = titleOf(String(taskId ?? ''))
    if (!title) throw new Error('That book is no longer in your reading list. Refresh and try again.')
    await host.openExternal(obsidianLink(vault, ensureBookNote(vault, title, toLocalDate(new Date()))))
  })
  // Adding books and changing the plan. Each edit reads the plan fresh from Todoist, works out what changes, and
  // sends only that (a new book, the descriptions whose round numbers or pairings moved, the dates that moved).
  op('editReading', async (edit: PlanEdit, opts?: EditOptions): Promise<{ changed: number; summary: string }> => {
    const token = settings.getSecret('todoist')
    if (!token) throw new Error('Add a Todoist token in Settings first.')
    const td = new Todoist(token)
    let pid = await td.projectId(READING_PROJECT)
    if (!pid) {
      if (edit.op !== 'add') throw new Error(`There's no “${READING_PROJECT}” project in Todoist.`)
      pid = await td.createProject(READING_PROJECT)
      log('reading', 'made the reading project')
    }
    const open = await td.projectTasks<BookTask>(pid)
    const local = (iso: string) => toLocalDate(new Date(iso))
    const finished: Book[] = (await td.completedInProject<BookTask>(pid, new Date(Date.now() - 400 * 86_400_000)))
      .filter((t) => t.completed_at)
      .map((t) => parseBook(t, local))
    if (edit.op === 'add' && !edit.allowDuplicate) {
      const dup = findDuplicate(edit.book.title, [...open.map((t) => parseBook(t)), ...finished])
      if (dup) throw new Error(`DUPLICATE: “${dup.title}” is already in your reading list.`)
    }
    let result: { changes: TaskChange[]; summary: string }
    try {
      result = planChanges(open, finished, edit, toLocalDate(new Date()), opts)
    } catch (err) {
      if (err instanceof PlanEditError) throw new Error(err.message)
      throw err
    }
    const { changes, summary } = result
    const projectId = pid
    let done = 0
    // A few at a time: a new round at the end rewrites every open book's "of 25".
    const queue = [...changes]
    const worker = async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        if (c.kind === 'create') await td.createBookTask(projectId, c.fields)
        else if (c.kind === 'update') await td.updateBookTask(c.id, c.fields)
        else await td.deleteTask(c.id)
        done++
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(4, changes.length) }, worker))
    } catch (err) {
      readingCache = null
      log('reading', 'edit stopped part way', edit.op, `${done} of ${changes.length}`)
      const why = err instanceof Error ? err.message : String(err)
      throw new Error(`Todoist stopped after ${done} of ${changes.length} changes (${why}). Refresh, then use “Tidy the plan” to finish the round numbers, pairings and dates.`)
    } finally {
      readingCache = null
    }
    log('reading', 'plan edited', edit.op, `${changes.length} changes`)
    return { changed: changes.length, summary }
  })
  // Finishing a book is ticking its task.
  op('finishBook', async (taskId: string) => {
    const token = settings.getSecret('todoist')
    if (!token) throw new Error('Add a Todoist token in Settings first.')
    if (!readingCache?.open.has(taskId)) throw new Error('That book is no longer open in Todoist.')
    const title = titleOf(taskId)
    await host.tasks.finish({ change: `book ${crypto.randomUUID()}`, taskId, how: 'done' })
    // Its note (if it has one) gets the day you finished.
    try {
      const vault = vaultFor()
      if (vault && title) markFinished(vault, title, toLocalDate(new Date()))
    } catch (err) {
      log('reading', 'note not updated', err)
    }
    readingCache = null
    log('reading', 'book finished', taskId)
  })
  // Reading sessions become a habit: the recurring task gets @habit, and the habit sync takes it from there.
  op('trackReading', async (taskId: string) => {
    const token = settings.getSecret('todoist')
    if (!token) throw new Error('Add a Todoist token in Settings first.')
    const s = readingCache?.session
    if (!s || s.id !== taskId) throw new Error('That reading task has changed. Refresh and try again.')
    await new Todoist(token).setLabels(taskId, [...s.labels, 'habit'])
    readingCache = null
    log('reading', 'sessions tracked as a habit', taskId)
    await runHabitSync(e)
    return settings.public()
  })

  op('logHabit', async (habitId: string, version: 'full' | 'minimum') => {
    const h = settings.habits.find((x) => x.id === habitId)
    if (!h) throw new Error('That habit no longer exists.')
    if (version !== 'full' && version !== 'minimum') throw new Error('Invalid version')
    const today = toLocalDate(new Date())
    const minutes = version === 'minimum' || inRecovery(settings, today) || restarting(h, today) ? h.minimumMinutes : h.fullMinutes
    const activity = repo.addHabitCheckIn(h.kind, today, h.name, minutes)
    void runHabitSync(e).then(() => announceWins(e))
    return activity
  })

  // Restart a lapsed habit (today or a later day), or retire it on purpose.
  op('keepHabit', async (habitId: string, action: 'restart' | 'retire', from?: string) => {
    if (action !== 'restart' && action !== 'retire') throw new Error('Invalid action')
    await keepHabit(settings, repo, String(habitId), action, typeof from === 'string' ? from : undefined)
    void runHabitSync(e)
    return settings.public()
  })

  // A sick day, taken or taken back (Praxis's record leads and tells the engine).
  op('setSickDay', (on: boolean) => {
    applySickDay(settings, on === true, toLocalDate(new Date()), new Date().toISOString(), 'arete')
    void runHabitSync(e)
    return settings.public()
  })

  // Time away, told by Praxis (which owns it): the chosen habits rest over the range, the old range's rest goes.
  op('setAway', (away: Away | null) => {
    if (away !== null && !validAway(away)) throw new Error('That time away isn’t a date range Praxis can use.')
    const next = setAway(settings.habits, settings.away, away, toLocalDate(new Date()))
    settings.setAway(next.away, next.habits)
    log('time away', next.away ? `${next.away.from}..${next.away.to}, ${next.away.habits.length} habits` : 'none')
    void runHabitSync(e)
    return settings.public()
  })

  op('startHabit', async (habitId: string, plan: { days: number[]; time: string | null; startDate: string; fullMinutes: number }) => {
    if (
      !plan ||
      !Array.isArray(plan.days) ||
      plan.days.length === 0 ||
      !plan.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ||
      (plan.time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(plan.time)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(plan.startDate) ||
      !Number.isInteger(plan.fullMinutes) ||
      plan.fullMinutes < 1 ||
      plan.fullMinutes > 600
    ) {
      throw new Error('Pick at least one day, and a length between 1 and 600 minutes.')
    }
    await startQueuedHabit(settings, habitId, plan)
    void runHabitSync(e)
    return settings.public()
  })

  op('routineExercises', () => routineExerciseNames(settings))
  op('previewProgression', () => previewProgression(settings, repo))
  op('applyProgression', () => applyProgression(settings, repo, host.dataDir))

  op('syncNow', () => runSync(e))

  // The combined app: what Praxis tells the engine instead of writing a file.
  // A tick: done or its tiny version is logged at once, then its own task is finished in Todoist. Should Todoist refuse,
  // the tick is kept and the habit sync tries again.
  op('tickHabitTask', async (taskId: string, how: 'done' | 'tiny' | 'skip') => {
    const h = habitOfTask(taskId)
    if (!h) throw new Error('That task isn’t one of your habits.')
    const now = new Date()
    const today = toLocalDate(now)
    const list = ticks.list(today)
    if (list.some((t) => t.taskId === taskId)) return
    let checkInId: number | undefined
    if (how !== 'skip' && doneLevel(h, today, repo.listActivities(today, today)) === 'none') {
      const small = how === 'tiny' || inRecovery(settings, today) || restarting(h, today)
      checkInId = repo.addHabitCheckIn(h.kind, today, h.name, small ? h.minimumMinutes : h.fullMinutes).id
    }
    // Its task already closed today (ticked in Todoist, say): the check-in is all there is to do.
    if (repo.habitHandled(h.id, today) && repo.habitTask(h.id, today)?.taskId === taskId) return
    // Kept first, with the change's name: should Praxis stop before Todoist answers, the habit sync asks again, once.
    const change = `tick ${crypto.randomUUID()}`
    ticks.save(today, [...list, { taskId, how, at: now.toISOString(), change, ...(checkInId != null ? { checkInId } : {}) }])
    log('habit tick told', h.id, how)
    if (host.quiet?.() || !settings.getSecret('todoist') || !settings.habitTasks) return
    try {
      await host.tasks.finish({ change, taskId, how: how === 'skip' ? 'skip' : 'done', by: today })
      repo.saveHabitTask(h.id, today, taskId, how === 'skip' ? 'skipped' : 'closed')
    } catch (err) {
      log('habit tick FAILED', h.id, err)
      habitSyncSoon(e)
    }
  })
  op('undoHabitTick', async (taskId: string) => {
    const today = toLocalDate(new Date())
    const list = ticks.list(today)
    const t = list.find((x) => x.taskId === taskId)
    if (!t) return { undone: false, movedOn: false }
    // Only the check-in this tick logged: a workout synced since stays.
    const logged = t.checkInId == null ? undefined : repo.listActivities(today, today).find((a) => a.id === t.checkInId && a.source === 'habit')
    if (logged) repo.deleteActivity(logged.id)
    ticks.save(today, list.filter((x) => x !== t))
    const h = habitOfTask(taskId)
    let movedOn = !!h && repo.habitHandled(h.id, today)
    if (h && movedOn && t.change && !host.quiet?.()) {
      // The mark goes first, so a habit sync meanwhile doesn't take Todoist's log of this tick for a new one.
      const was = repo.habitTask(h.id, today)
      const put = ticks.putBack(today)
      repo.saveHabitTask(h.id, today, taskId, 'putBack')
      ticks.save(today, ticks.list(today), [...put, taskId])
      const r = await host.tasks.putBack(t.change).catch(() => ({ went: true, back: false }))
      movedOn = r.went && !r.back
      if (!r.went) ticks.save(today, ticks.list(today), put)
      // Its task is past today whatever the undo did: as before, only the log is taken back.
      if (movedOn && was) repo.saveHabitTask(h.id, today, was.taskId, was.state as 'closed' | 'skipped')
    }
    log('habit tick taken back', h?.id ?? '-', movedOn ? 'task had moved on' : 'before it closed')
    return { undone: true, movedOn }
  })
  // A sync when Praxis is waiting on a workout, at most every three minutes however often it asks.
  let syncAsked = 0
  op('syncIfStale', () => {
    if (Date.now() - syncAsked < SYNC_GAP_MS) return { started: false }
    syncAsked = Date.now()
    void runSync(e).catch(() => undefined)
    return { started: true }
  })

  // Your goals as constellations in Praxis's Sky. The reading plan comes from its ten-minute cache; a failure there
  // (no Todoist, offline) only leaves it out.
  op('skyGoals', async () => {
    const today = toLocalDate(new Date())
    const activities = repo.allActivities()
    const pub = settings.public()
    const reading = await Promise.resolve().then(() => (ops.readingPlan as Ops['readingPlan'])()).then((v) => v.plan, () => null)
    const weightGoal = pub.weightGoal
    const weights = weightGoal ? repo.listWeights(addDays(weightGoal.startDate, -30), today) : []
    return skyGoals({
      today,
      units: pub.units,
      lifts: settings.liftGoals.map((g) => goalProgress(g, liftHistories(activities), today, pub.units)),
      weightGoal,
      weightTrend: morningTrend(weights, 7).trend,
      reading,
      habits: settings.habits.filter((h) => h.active && !h.queued).map((h) => habitStatus(h, activities, today)),
      nights: garminConnected(settings) ? repo.listNights(addDays(today, -(SLEEP_NIGHTS - 1)), today) : null,
      sleepGoalMinutes: pub.sleepGoalMinutes
    })
  })
  // Calorie and protein targets from the weight goal. The burn is measured over the weeks before today (today
  // isn't eaten yet), from logged meals against the weight trend; without enough of those it is a rough guess.
  op('foodTargets', () => {
    const today = toLocalDate(new Date())
    const goal = settings.public().weightGoal
    const eaten = repo.listMeals(today)
    const todayEaten = {
      kcal: Math.round(eaten.reduce((s, m) => s + (m.kcal ?? 0), 0)),
      proteinG: Math.round(eaten.reduce((s, m) => s + (m.proteinG ?? 0), 0)),
      meals: eaten.length
    }
    if (!goal) return { targets: null, hasGoal: false, today: todayEaten }
    const yesterday = addDays(today, -1)
    const weights = repo.listWeights(addDays(today, -(WINDOW_DAYS + 30)), today)
    const trend = morningTrend(weights, 7).trend
    // The trend, or early on the latest weigh-in (as a new goal's line starts); a weight from weeks ago says too little.
    const w = weights.at(-1)
    const last = trend.at(-1) ?? (w ? { date: w.date, value: w.kg } : undefined)
    const trendKg = last && last.date >= addDays(today, -14) ? last.value : null
    const balance = balanceAt(yesterday, loggedDays(repo.listMealsRange(addDays(yesterday, -(WINDOW_DAYS - 1)), yesterday)), trend)
    return { targets: dailyTargets({ goal, trendKg, balance, today }), hasGoal: true, today: todayEaten }
  })
  op('logWindowError', (message: string) => {
    if (typeof message === 'string') log('window error', message.slice(0, 1000))
  })
  return ops as Ops
}

/** A new weight goal starts from your trend weight today (or your latest weigh-in, early on). */
function startWeightGoal(goal: { targetKg: number; by: string }, repo: Engine['repo']): WeightGoal {
  const today = toLocalDate(new Date())
  const weights = repo.listWeights(addDays(today, -30), today)
  const trend = morningTrend(weights, 7).trend.at(-1)?.value ?? weights.at(-1)?.kg
  if (trend == null) throw new Error('Add a weigh-in first, to start the line from.')
  if (typeof goal?.targetKg !== 'number' || typeof goal?.by !== 'string' || goal.by <= today) throw new Error('Pick a target weight and a date after today')
  return { targetKg: Math.round(goal.targetKg * 1000) / 1000, by: goal.by, startDate: today, startKg: Math.round(trend * 1000) / 1000 }
}
