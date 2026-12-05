import fs from 'node:fs'
import path from 'node:path'
import { app, clipboard, dialog, ipcMain, shell, type BrowserWindow } from 'electron'
import { log } from './log.ts'
import { assertAppSender } from './ipcGuard.ts'
import { checkArgs, type IpcChannel } from '../shared/ipcArgs.ts'
import { diagnostics } from './diagnostics.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'
import { syncAll } from './sync/index.ts'
import { readWithingsExport } from './importers/withings.ts'
import { connectWithings, disconnectWithings } from './withings.ts'
import { checkForUpdates, getUpdateStatus, installUpdate } from './updater.ts'
import { applyOpenAtLogin } from './startup.ts'
import { estimateMeal } from './estimate.ts'
import { claudeCodeStatus } from './claudeCode.ts'
import { inRecovery, keepHabit, startQueuedHabit, syncHabitTasks } from './habitSync.ts'
import { restarting } from '../shared/habits.ts'
import { announceWins } from './announce.ts'
import { applySickDay } from './sickDay.ts'
import { readPraxisToday, readPraxisWrittenAt, refreshBridgeRoutines, scheduleBridgeWrite } from './bridge.ts'
import { checkVault, ensureBookNote, keepPassage, markFinished } from './vault.ts'
import { syncWeekSummary } from './weekSummary.ts'
import { obsidianLink } from '../shared/bookNotes.ts'
import { applyProgression, applyProgressionPlan, previewProgression, routineExerciseNames } from './progress.ts'
import { morningTrend, toLocalDate } from '../shared/logic.ts'
import type { WeightGoal } from '../shared/targets.ts'
import { addDays, buildWeek } from '../shared/logic.ts'
import type {
  ImportResult,
  NewActivity,
  NewMeal,
  NewWeight,
  SecretName,
  SettingsPatch,
  SyncReport
} from '../shared/types.ts'
import { MEAL_SLOTS, TYPED_SECRETS, type MealSlot } from '../shared/types.ts'
import { Todoist } from './todoist.ts'
import { parseBook, readingPlan, readingSessionTask, READING_PROJECT, type Book, type BookTask, type ReadingView } from '../shared/reading.ts'
import { findDuplicate, planChanges, PlanEditError, type EditOptions, type PlanEdit, type TaskChange } from '../shared/readingEdit.ts'
import { feedbackLine, parseFeedback, parseMenu, reasonLine, REASONS, VERDICTS, type PlannedMeal, type Reason, type Verdict } from '../shared/menu.ts'

let menuCache: { at: number; meals: PlannedMeal[] } | null = null
// 0.24: the reading plan, read from Todoist at most every ten minutes (or when you ask).
let readingCache: { at: number; view: ReadingView; open: Set<string>; session: { id: string; labels: string[] } | null } | null = null

export const SYNCED_EVENT = 'arete:synced'

/** A call's checked arguments; a call that doesn't fit is refused with the field's name (logged by the caller). */
export function argsFor(channel: IpcChannel, args: unknown[]): unknown[] {
  const c = checkArgs(channel, args)
  if (!c.ok) throw new Error(`Arete couldn't read that request (${c.error}).`)
  return c.args
}

export function registerIpc(repo: Repo, settings: Settings, getWindow: () => BrowserWindow | null): void {
  currentRepo = repo
  // Every failure the window sees also goes in the log, with which action it was.
  // Every call's arguments are checked against its schema (src/shared/ipcArgs.ts) before the handler runs.
  const handle = <A extends unknown[], R>(channel: IpcChannel, fn: (...args: A) => R) =>
    ipcMain.handle(`arete:${channel}`, async (event, ...args) => {
      assertAppSender(event, channel)
      try {
        return await fn(...(argsFor(channel, args) as A))
      } catch (err) {
        log('action', channel, 'FAILED', err)
        throw err
      } finally {
        // Anything the window changed (a check-in, a meal, a habit) reaches Praxis within seconds.
        scheduleBridgeWrite()
      }
    })

  handle('appInfo', () => ({ version: app.getVersion(), packaged: app.isPackaged }))
  // When Praxis last wrote its bridge file, so the window can say when it has gone quiet.
  handle('praxisSeen', () => ({ writtenAt: readPraxisWrittenAt() }))
  handle('getUpdateStatus', () => getUpdateStatus())
  handle('checkForUpdates', () => checkForUpdates())
  handle('installUpdate', () => installUpdate())
  handle('getSettings', () => settings.public())
  handle('updateSettings', (patch: SettingsPatch) => {
    const { weightGoal, ...rest } = patch
    if (typeof patch.vaultPath === 'string') {
      const bad = checkVault(patch.vaultPath.trim())
      if (bad) throw new Error(bad)
    }
    if (weightGoal !== undefined) settings.setWeightGoal(weightGoal === null ? null : startWeightGoal(weightGoal))
    settings.update(rest)
    if (patch.openAtLogin !== undefined) applyOpenAtLogin(settings.openAtLogin)
    if (patch.habits !== undefined || patch.habitTasks !== undefined || patch.recoveryUntil !== undefined) {
      void runHabitSync(repo, settings, getWindow)
    }
    return settings.public()
  })
  handle('setSecret', (name: SecretName, value: string | null) => {
    if (!TYPED_SECRETS.includes(name)) throw new Error('That key is managed by Arete.')
    settings.setSecret(name, value)
    if (name === 'todoist' && value) void runHabitSync(repo, settings, getWindow)
    return settings.public()
  })

  handle('connectWithings', async () => {
    await connectWithings(settings)
    await runSync(repo, settings, getWindow).catch(() => undefined)
    return settings.public()
  })
  handle('disconnectWithings', () => {
    disconnectWithings(settings)
    settings.clearSync('withings')
    log('withings', 'disconnected')
    return settings.public()
  })

  handle('getWeek', (weekStart: string) =>
    buildWeek(weekStart, settings.plan, repo.listActivities(weekStart, addDays(weekStart, 6)), settings.program)
  )
  handle('listActivities', (from: string, to: string) => repo.listActivities(from, to))
  handle('addActivity', (input: NewActivity) => repo.addActivity(input))
  handle('deleteActivity', (id: number) => repo.deleteActivity(id))

  handle('listWeights', (from: string, to: string) => repo.listWeights(from, to))
  handle('addWeight', (input: NewWeight) => repo.addWeight(input))
  handle('deleteWeight', (id: number) => repo.deleteWeight(id))
  handle('importWithings', async (): Promise<ImportResult | null> => {
    const win = getWindow()
    const options = {
      title: 'Import a Withings export',
      buttonLabel: 'Import',
      properties: ['openFile' as const],
      filters: [
        { name: 'Withings export (ZIP or CSV)', extensions: ['zip', 'csv'] },
        { name: 'All files', extensions: ['*'] }
      ]
    }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) return null
    const file = picked.filePaths[0]
    const stat = fs.statSync(file)
    if (stat.size > 200 * 1024 * 1024) throw new Error('That file is too large to be a Withings export.')
    const fileName = path.basename(file)
    const rows = readWithingsExport(fileName, new Uint8Array(fs.readFileSync(file)))
    const { added, updated } = repo.importWithingsWeights(rows)
    log('withings import', `${rows.length} readings`, `${added} added`, `${updated} updated`)
    const dates = rows.map((r) => r.date).sort()
    return { fileName, total: rows.length, added, updated, from: dates[0] ?? null, to: dates.at(-1) ?? null }
  })

  handle('listMeals', (date: string) => repo.listMeals(date))
  handle('listMealsRange', (from: string, to: string) => repo.listMealsRange(from, to))
  handle('estimateMeal', async (id: number) => {
    const meal = repo.getMeal(id)
    if (!meal) throw new Error('That meal no longer exists.')
    const estimate = await estimateMeal(meal, settings.getSecret('anthropic'))
    return repo.saveMealEstimate(id, estimate)
  })
  // How meal estimates reach Claude: Claude Code on this PC (your subscription), else the Anthropic key.
  handle('claudeStatus', async (fresh?: boolean) => {
    const cli = await claudeCodeStatus(fresh === true)
    return { claudeCode: cli, apiKey: !!settings.getSecret('anthropic'), via: cli.loggedIn ? 'claude-code' : settings.getSecret('anthropic') ? 'api' : null }
  })
  handle('listNights', (from: string, to: string) => repo.listNights(from, to))
  handle('addMeal', (input: NewMeal) => repo.addMeal(input))
  // 0.15: the menu the grocery autopilot put in Todoist, read at most every 10 minutes.
  handle('plannedMeals', async (date: string) => {
    const token = settings.getSecret('todoist')
    if (!token) return []
    if (!menuCache || Date.now() - menuCache.at > 10 * 60_000) {
      const td = new Todoist(token)
      const tasks = await td.menuTasks()
      const meals: PlannedMeal[] = []
      for (const t of tasks) {
        // 0.19: what you already said about each meal lives in the menu task's comments.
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
  // 0.19: ate, skipped, more of this, not again: one comment on the menu task, for the grocery autopilot.
  handle('mealFeedback', async (input: { taskId: string; date: string; slot: string; description: string; verdict: Verdict }) => {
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
  // 0.20: a reason (too bland, great leftovers…), on or off, the same way.
  handle('mealReason', async (input: { taskId: string; date: string; slot: string; reason: Reason; on: boolean }) => {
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
  handle('deleteMeal', (id: number) => repo.deleteMeal(id))

  // 0.26: your Obsidian vault: the one set here, else the one Praxis uses (kept once seen, so it works with Praxis closed).
  const vaultFor = (): string | null => {
    const own = settings.vaultPath
    if (own) return checkVault(own) ? null : own
    const fromPraxis = readPraxisToday()?.vault
    if (fromPraxis && !checkVault(fromPraxis)) {
      settings.update({ vaultPath: fromPraxis })
      log('reading', 'using the vault Praxis uses')
      return fromPraxis
    }
    return null
  }
  /** A book's title, from the plan as last read (open, off the plan or finished). */
  const titleOf = (taskId: string): string | null => {
    const p = readingCache?.view.plan
    if (!p) return null
    return [...p.rounds.flatMap((r) => r.books), ...p.offPlan, ...p.finished].find((b) => b.id === taskId)?.title ?? null
  }

  // 0.24: the Reading tab.
  handle('readingPlan', async (fresh?: boolean): Promise<ReadingView> => {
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
  // 0.26: a line worth keeping goes into the book's note in your vault.
  handle('keepLine', async (input: { taskId: string; text: string; page?: string }) => {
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
  handle('openBookNote', async (taskId: string) => {
    const vault = vaultFor()
    if (!vault) throw new Error('Set your Obsidian vault first.')
    const title = titleOf(String(taskId ?? ''))
    if (!title) throw new Error('That book is no longer in your reading list. Refresh and try again.')
    await shell.openExternal(obsidianLink(vault, ensureBookNote(vault, title, toLocalDate(new Date()))))
  })
  // 0.25: adding books and changing the plan. Each edit reads the plan fresh from Todoist, works out what changes, and
  // sends only that (a new book, the descriptions whose round numbers or pairings moved, the dates that moved).
  handle('editReading', async (edit: PlanEdit, opts?: EditOptions): Promise<{ changed: number; summary: string }> => {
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
  handle('finishBook', async (taskId: string) => {
    const token = settings.getSecret('todoist')
    if (!token) throw new Error('Add a Todoist token in Settings first.')
    if (!readingCache?.open.has(taskId)) throw new Error('That book is no longer open in Todoist.')
    const title = titleOf(taskId)
    await new Todoist(token).closeTask(taskId)
    // 0.26: its note (if it has one) gets the day you finished.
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
  handle('trackReading', async (taskId: string) => {
    const token = settings.getSecret('todoist')
    if (!token) throw new Error('Add a Todoist token in Settings first.')
    const s = readingCache?.session
    if (!s || s.id !== taskId) throw new Error('That reading task has changed. Refresh and try again.')
    await new Todoist(token).setLabels(taskId, [...s.labels, 'habit'])
    readingCache = null
    log('reading', 'sessions tracked as a habit', taskId)
    await runHabitSync(repo, settings, getWindow)
    return settings.public()
  })

  handle('logHabit', async (habitId: string, version: 'full' | 'minimum') => {
    const h = settings.habits.find((x) => x.id === habitId)
    if (!h) throw new Error('That habit no longer exists.')
    if (version !== 'full' && version !== 'minimum') throw new Error('Invalid version')
    const today = toLocalDate(new Date())
    const minutes = version === 'minimum' || inRecovery(settings, today) || restarting(h, today) ? h.minimumMinutes : h.fullMinutes
    const activity = repo.addHabitCheckIn(h.kind, today, h.name, minutes)
    void runHabitSync(repo, settings, getWindow).then(() => announceWins(settings, repo))
    return activity
  })

  // 0.27: restart a lapsed habit (today or a later day), or retire it on purpose.
  handle('keepHabit', async (habitId: string, action: 'restart' | 'retire', from?: string) => {
    if (action !== 'restart' && action !== 'retire') throw new Error('Invalid action')
    await keepHabit(settings, repo, String(habitId), action, typeof from === 'string' ? from : undefined)
    void runHabitSync(repo, settings, getWindow)
    return settings.public()
  })

  // 0.32: a sick day, taken or taken back here. Praxis follows through the bridge file.
  handle('setSickDay', (on: boolean) => {
    applySickDay(settings, on === true, toLocalDate(new Date()), new Date().toISOString(), 'arete')
    scheduleBridgeWrite()
    void runHabitSync(repo, settings, getWindow)
    return settings.public()
  })

  handle('startHabit', async (habitId: string, plan: { days: number[]; time: string | null; startDate: string; fullMinutes: number }) => {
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
    void runHabitSync(repo, settings, getWindow)
    return settings.public()
  })

  handle('routineExercises', () => routineExerciseNames(settings))
  handle('previewProgression', () => previewProgression(settings, repo))
  handle('applyProgression', () => applyProgression(settings, repo, app.getPath('userData')))

  handle('syncNow', () => runSync(repo, settings, getWindow))

  handle('copyDiagnostics', async () => {
    // Electron's clipboard.writeText is async: say it was copied only once it was.
    await clipboard.writeText(diagnostics(settings, repo))
    log('diagnostics copied')
    return true
  })
  handle('logWindowError', (message: string) => {
    if (typeof message === 'string') log('window error', message.slice(0, 1000))
  })
}

/** A new weight goal starts from your trend weight today (or your latest weigh-in, early on). */
function startWeightGoal(goal: { targetKg: number; by: string }, repo: Repo = currentRepo!): WeightGoal {
  const today = toLocalDate(new Date())
  const weights = repo.listWeights(addDays(today, -30), today)
  const trend = morningTrend(weights, 7).trend.at(-1)?.value ?? weights.at(-1)?.kg
  if (trend == null) throw new Error('Arete needs a weigh-in first, to start the line from.')
  if (typeof goal?.targetKg !== 'number' || typeof goal?.by !== 'string' || goal.by <= today) throw new Error('Pick a target weight and a date after today')
  return { targetKg: Math.round(goal.targetKg * 1000) / 1000, by: goal.by, startDate: today, startKg: Math.round(trend * 1000) / 1000 }
}
let currentRepo: Repo | null = null

export async function runSync(
  repo: Repo,
  settings: Settings,
  getWindow: () => BrowserWindow | null
): Promise<SyncReport> {
  const report = await syncAll(settings, repo)
  for (const [source, st] of Object.entries(report.results)) log('sync', source, st.ok ? 'ok' : 'FAILED', st.message)
  // After new workouts arrive, move the Hevy routines on to their next targets.
  if (settings.progression.enabled && report.results.hevy?.ok) {
    try {
      const { changes, held } = await applyProgressionPlan(settings, repo, app.getPath('userData'))
      log('progression after sync', `${changes.length} change(s)`, `${held.length} held`)
      if (changes.length || held.length) {
        const moved = changes.length ? `; ${changes.length} routine target${changes.length === 1 ? '' : 's'} moved on` : ''
        const waiting = held.length ? `; ${held.length} held for recovery` : ''
        report.results.hevy = { ...report.results.hevy, message: `${report.results.hevy.message}${moved}${waiting}` }
        settings.recordSync('hevy', report.results.hevy)
      }
    } catch (err) {
      log('progression after sync FAILED', err)
      report.results.hevy = { at: new Date().toISOString(), ok: false, message: err instanceof Error ? err.message : String(err) }
      settings.recordSync('hevy', report.results.hevy)
    }
  }
  // The start card in Praxis shows each routine's next targets: read them after the progression may have moved them.
  if (report.results.hevy?.ok) await refreshBridgeRoutines()
  const habitError = await runHabitSync(repo, settings, getWindow, false)
  if (settings.getSecret('todoist') && settings.habitTasks) {
    report.results.todoist = {
      at: new Date().toISOString(),
      ok: !habitError,
      message: habitError ?? 'Habits are in step with Todoist'
    }
  }
  try {
    announceWins(settings, repo)
  } catch {
    // Announcing is a bonus; never let it break syncing.
  }
  // 0.28: the week so far, on the weekly review task in Todoist, for the Sunday recap on your phone.
  await syncWeekSummary(settings, repo).catch((err) => log('week summary failed', err))
  getWindow()?.webContents.send(SYNCED_EVENT, report)
  scheduleBridgeWrite()
  return report
}

/** Syncs habit tasks with Todoist, records the outcome and refreshes the window. */
export async function runHabitSync(
  repo: Repo,
  settings: Settings,
  getWindow: () => BrowserWindow | null,
  notifyWindow = true
): Promise<string | null> {
  if (!settings.getSecret('todoist') || !settings.habitTasks) return null
  const error = await syncHabitTasks(settings, repo)
  log('todoist habits', error ? `FAILED ${error}` : 'ok')
  settings.recordSync('todoist', {
    at: new Date().toISOString(),
    ok: !error,
    message: error ?? 'Habits are in step with Todoist'
  })
  if (notifyWindow) getWindow()?.webContents.send(SYNCED_EVENT, { results: {} })
  scheduleBridgeWrite()
  return error
}
