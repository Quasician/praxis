// Everything that changes Todoist or your settings. Changes show up instantly
// (optimistic) and are rolled back if Todoist rejects them.
import { api, closeTask, itemUpdate, reopenTask, syncOrThrow } from "../lib/api";
import { todoistDown } from "../lib/api";
import { parseDue, sameDay, startOfToday, ymd } from "../lib/dates";
import { DROPPED_LABEL, MILESTONE_LABEL, SOMEDAY_LABEL, dueFor, floatingDate, isPinned, timedDue } from "../lib/tasks";
import { plain } from "../lib/text";
import type { Config, Due, Duration, Task } from "../lib/types";
import { queryClient, qk } from "./queries";
import { toast } from "../state/ui";
import { adoptProjects, seedAreas } from "../domain/areas";
import { diffConfig, emptyPatch, type ConfigPatch } from "../lib/configPatch";
import { fetchAll } from "../lib/api";
import type { Project } from "../lib/types";
import { areteOwner, engineTickOf, withTick, type AreteToday, type HabitTick } from "../domain/arete";
import { areteOp, engineOn } from "./areteEngine";

const TASK_KEYS = [qk.today, qk.inbox, qk.active];

// ---------- local cache edits ----------
type Snapshot = [readonly unknown[], Task[] | undefined][];
const snapshot = (): Snapshot => TASK_KEYS.map((k) => [k, queryClient.getQueryData<Task[]>(k)]);
const restore = (s: Snapshot) => { for (const [k, v] of s) queryClient.setQueryData(k, v); };

/** Patch a task everywhere it's cached. Returns an undo. */
export function patchTask(id: string, patch: (t: Task) => Partial<Task>) {
  const snap = snapshot();
  for (const k of TASK_KEYS) queryClient.setQueryData<Task[]>(k, (ts) => ts?.map((t) => (t.id === id ? { ...t, ...patch(t) } : t)));
  // A task now due today belongs in the Today list even if it came from elsewhere.
  const today = queryClient.getQueryData<Task[]>(qk.today) || [];
  const src = [...(queryClient.getQueryData<Task[]>(qk.inbox) || []), ...(queryClient.getQueryData<Task[]>(qk.active) || [])].find((t) => t.id === id);
  const d = src && parseDue(src.due);
  if (src && d && (sameDay(d.d, new Date()) || d.d < startOfToday()) && !today.some((t) => t.id === id)) {
    queryClient.setQueryData<Task[]>(qk.today, [...today, src]);
  }
  return () => restore(snap);
}
export function removeTask(id: string) {
  const snap = snapshot();
  for (const k of TASK_KEYS) queryClient.setQueryData<Task[]>(k, (ts) => ts?.filter((t) => t.id !== id));
  return () => restore(snap);
}

let reconcileTimer: ReturnType<typeof setTimeout> | undefined;
/** After a change, re-read from Todoist a little later to pick up anything it adjusted. */
export function reconcileSoon(ms = 3500) {
  clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(() => {
    for (const k of [...TASK_KEYS, qk.completed]) queryClient.invalidateQueries({ queryKey: k });
  }, ms);
}

const short = (t: Task, n = 50) => plain(t.content).slice(0, n);
export const errMsg = (e: unknown) => (todoistDown(e) ? "Todoist is having trouble right now (not Praxis), so it wasn't saved. Try again in a few minutes." : e instanceof Error ? e.message : String(e));

// ---------- settings ----------
let saveChain: Promise<unknown> = Promise.resolve();
/** Parts of the settings with a save still on its way (they keep the window's value when the server's copy comes back). */
const inFlight = new Map<string, number>();
const hold = (patch: ConfigPatch, d: 1 | -1) => {
  for (const k of [...Object.keys(patch.set), ...patch.unset]) { const n = (inFlight.get(k) || 0) + d; if (n > 0) inFlight.set(k, n); else inFlight.delete(k); }
};
/**
 * 5.6: send only what changed, and take the server's copy back for everything else, so a change made elsewhere (the
 * wallpaper's weather, playlists set by Claude, a second window) is never rolled back by a save from this one.
 */
async function sendPatch(patch: ConfigPatch): Promise<Config> {
  if (emptyPatch(patch)) return queryClient.getQueryData<Config>(qk.config) || {};
  try {
    const server = await api<Config>("/api/config/patch", { method: "POST", body: patch });
    hold(patch, -1);
    const mine = queryClient.getQueryData<Config>(qk.config) || {};
    const merged: Config = { ...server };
    for (const k of inFlight.keys()) { const v = (mine as Record<string, unknown>)[k]; if (v === undefined) delete (merged as Record<string, unknown>)[k]; else (merged as Record<string, unknown>)[k] = v; }
    queryClient.setQueryData(qk.config, merged);
    return merged;
  } catch (e) { hold(patch, -1); throw e; }
}

/**
 * Change settings. The change shows up immediately; saves are serialized so overlapping changes can't clobber each other,
 * and each save sends only the parts it changed (5.6).
 */
export function updateConfig(fn: (c: Config) => Config): Promise<Config> {
  const cached = queryClient.getQueryData<Config>(qk.config);
  let patch: ConfigPatch | null = null;
  if (cached) {
    const next = fn(cached);
    queryClient.setQueryData(qk.config, next);
    patch = diffConfig(cached as Record<string, unknown>, next as Record<string, unknown>);
    hold(patch, 1);
  }
  const run = async () => {
    if (!patch) {
      const cur = await api<Config>("/api/config"), next = fn(cur);
      queryClient.setQueryData(qk.config, next);
      patch = diffConfig(cur as Record<string, unknown>, next as Record<string, unknown>);
      hold(patch, 1);
    }
    return sendPatch(patch);
  };
  const p = saveChain.then(run, run);
  saveChain = p.catch(() => undefined);
  return p;
}

/** Make sure settings exist; on first run guess areas from project names. New projects since then join an area by name. */
export async function ensureConfig(): Promise<Config> {
  const cfg: Config = queryClient.getQueryData<Config>(qk.config) ?? (await queryClient.fetchQuery({ queryKey: qk.config, queryFn: () => api<Config>("/api/config") })) ?? {};
  const projects = queryClient.getQueryData<Project[]>(qk.projects) || (await fetchAll<Project>("/projects"));
  if (!Array.isArray(cfg.areas)) {
    return updateConfig((c) => (Array.isArray(c.areas) ? c : { ...c, areas: seedAreas(projects), areasSeen: projects.map((p) => p.id) }));
  }
  const peek = adoptProjects(cfg.areas, projects, cfg.areasSeen);
  if (!peek.placed.length && cfg.areasSeen && peek.seen.length === cfg.areasSeen.length) return cfg;
  let placed: { project: string; area: string }[] = [];
  const out = await updateConfig((c) => {
    const r = adoptProjects(c.areas || [], projects, c.areasSeen);
    placed = r.placed;
    return { ...c, areas: r.areas, areasSeen: r.seen };
  });
  if (placed.length) toast(`Put ${placed.map((x) => `${x.project} in ${x.area}`).join(", ")}. Change it in Edit areas.`);
  return out;
}

// ---------- tasks ----------
/** Ticks a task off. Resolves true once Todoist has it (or it's queued while Todoist is down), false if it failed. */
export async function completeTask(task: Task): Promise<boolean> {
  if (areteTakes(task)) return handToArete(task, "done");
  const undo = removeTask(task.id);
  try {
    await closeTask(task.id);
    toast(`Completed “${short(task, 60)}”`, {
      label: "Undo",
      run: async () => {
        try { await reopenTask(task.id); } catch { toast("Couldn't undo. Reopen it in Todoist."); }
        reconcileSoon(0);
      },
    });
    if (task.due && task.due.is_recurring) reconcileSoon(500); // moves to its next date
    else reconcileSoon();
    import("./habits").then((h) => h.celebrateIfEarned(task.id)).catch(() => undefined);
    import("../lib/chime").then((m) => m.chime(queryClient.getQueryData<Config>(qk.config)?.planner?.chime)).catch(() => undefined);
    setTimeout(() => queryClient.invalidateQueries({ queryKey: qk.completed }), 800); // streak + progress update promptly
    return true;
  } catch {
    undo();
    toast("Couldn't complete that task. Try again.");
    return false;
  }
}

// ---------- 5.13 one owner per habit ----------
/**
 * While Arete is running, it alone logs a habit and ticks off its Todoist task. A tick of one of its habit tasks (due today
 * or overdue) goes to Arete through the bridge file instead of straight to Todoist, so the two apps never both close it.
 */
export function areteTakes(task: Task, now = new Date()): boolean {
  const d = parseDue(task.due);
  if (!d || !(sameDay(d.d, now) || d.d < startOfToday())) return false;
  const arete = queryClient.getQueryData<{ arete: AreteToday | null }>(["arete"])?.arete;
  // The combined app: the engine is part of Praxis, so it's always there to take its own habits' ticks.
  if (engineOn()) return !!arete?.habits.some((h) => h.taskIds.includes(task.id));
  return !!areteOwner(task.id, arete, now.getTime());
}

const withDayTicks = (c: Config, day: string, fn: (ticks: HabitTick[] | undefined) => HabitTick[]): Config => {
  const h = c.history || {}, rec = h[day] || { planned: [] };
  return { ...c, history: { ...h, [day]: { ...rec, habitTicks: fn(rec.habitTicks) } } };
};

/** Hands a habit's tick to Arete: noted in today's record (and so in the bridge file); the task leaves Praxis's lists until Arete closes it. */
export async function handToArete(task: Task, how: HabitTick["how"]): Promise<boolean> {
  if (engineOn()) return tellArete(task, how);
  const undo = removeTask(task.id);
  const day = ymd(new Date());
  try {
    await updateConfig((c) => withDayTicks(c, day, (ts) => withTick(ts, { taskId: task.id, how, at: new Date().toISOString() })));
  } catch {
    undo();
    toast("Couldn't complete that task. Try again.");
    return false;
  }
  const name = short(task, 50);
  toast(how === "skip" ? `Skipped “${name}”. Arete moves it on.` : `Completed “${name}”. Arete logs it and ticks it off.`, {
    label: "Undo",
    run: async () => {
      // Arete may already have acted (the task moved on): then the log is Arete's to undo.
      const now = await api<Task>(`/api/todoist/tasks/${encodeURIComponent(task.id)}`).catch(() => null);
      const d = now && parseDue(now.due);
      await updateConfig((c) => withDayTicks(c, day, (ts) => (ts || []).filter((t) => t.taskId !== task.id))).catch(() => undefined);
      if (d && !(sameDay(d.d, new Date()) || d.d < startOfToday())) toast("Arete already logged it. Undo it in Arete.");
      reconcileSoon(0);
    },
  });
  if (how === "done") {
    import("./habits").then((h) => h.celebrateIfEarned(task.id)).catch(() => undefined);
    import("../lib/chime").then((m) => m.chime(queryClient.getQueryData<Config>(qk.config)?.planner?.chime)).catch(() => undefined);
  }
  return true;
}

/**
 * The combined app: a habit's tick is told to Arete's engine, which logs it at once and closes its task in Todoist (now,
 * or on its next pass if Todoist can't be reached). The task stays out of the lists until then (queries.ts).
 */
async function tellArete(task: Task, how: HabitTick["how"]): Promise<boolean> {
  const undo = removeTask(task.id);
  const day = ymd(new Date());
  const tiny = queryClient.getQueryData<Config>(qk.config)?.history?.[day]?.tinyDone;
  try {
    await areteOp("tickHabitTask", task.id, engineTickOf(task.id, how, tiny));
    await queryClient.invalidateQueries({ queryKey: ["arete"] });
  } catch (e) {
    undo();
    toast(`Couldn't complete that task: ${errMsg(e)}`);
    return false;
  }
  const name = short(task, 50);
  toast(how === "skip" ? `Skipped “${name}”.` : `Completed “${name}”. Logged.`, {
    label: "Undo",
    run: () => { void undoTell(task.id); },
  });
  if (how === "done") {
    import("./habits").then((h) => h.celebrateIfEarned(task.id)).catch(() => undefined);
    import("../lib/chime").then((m) => m.chime(queryClient.getQueryData<Config>(qk.config)?.planner?.chime)).catch(() => undefined);
  }
  reconcileSoon();
  return true;
}

/** Takes back a tick told to Arete's engine: its log goes; its task may already have moved on in Todoist. */
async function undoTell(taskId: string) {
  const r = await areteOp("undoHabitTick", taskId).catch(() => null);
  await queryClient.invalidateQueries({ queryKey: ["arete"] });
  if (!r) toast("Couldn't undo that. Try again.");
  else if (r.movedOn) toast("Taken back. Its task had already moved on in Todoist.");
  reconcileSoon(0);
}

export async function quickAdd(text: string, forToday: boolean) {
  let task: Task;
  try {
    task = await api<Task>("/api/todoist/tasks/quick", { method: "POST", body: { text } }); // Todoist's natural-language parser
  } catch (e) {
    // Todoist is down: keep it and add it when Todoist is back.
    if (todoistDown(e)) {
      const { queueQuickAdd } = await import("./pending");
      if (queueQuickAdd(forToday && !/\b(today|tomorrow|tonight|every|next)\b/i.test(text) ? `${text} today` : text)) { toast("Todoist is down right now, so it's saved here and will be added when it's back."); return; }
    }
    const status = (e as { status?: number }).status;
    if (status !== 404 && status !== 405) throw e;
    task = await api<Task>("/api/todoist/tasks", { method: "POST", body: { content: text, ...(forToday ? { due_string: "today" } : {}) } });
  }
  if (forToday && task && task.id && !task.due) {
    await api(`/api/todoist/tasks/${encodeURIComponent(task.id)}`, { method: "POST", body: { due_string: "today" } });
  }
  // "…6pm" comes back pinned to a time zone (stored in UTC); store it as local time so it stays on the right day.
  if (task && task.id && isPinned(task) && !task.due!.is_recurring) {
    await syncOrThrow([itemUpdate({ id: task.id, due: { date: floatingDate(new Date(task.due!.date)) } })]).catch(() => undefined);
  }
  toast("Added");
  reconcileSoon(0);
}

/** Give a task a time block today. */
export async function scheduleTask(task: Task, startMin: number, dur: number) {
  const due = timedDue(task, new Date(), startMin);
  const duration: Duration = { amount: dur, unit: "minute" };
  const undo = patchTask(task.id, (t) => ({ due: { ...(t.due || {}), ...due, datetime: undefined } as Due, duration }));
  try {
    await syncOrThrow([itemUpdate({ id: task.id, due, duration })]);
    reconcileSoon(4000);
  } catch (e) {
    undo();
    toast(`Couldn't schedule that: ${errMsg(e)}`);
  }
}

export async function unscheduleTask(task: Task) {
  if (task.due && task.due.is_recurring) { toast("Repeating tasks keep a time. Drag the block to move it instead."); return; }
  const date = ymd(new Date());
  const undo = patchTask(task.id, (t) => ({ due: { ...(t.due || {}), date, datetime: undefined } as Due, duration: null }));
  try {
    await syncOrThrow([itemUpdate({ id: task.id, due: { date }, duration: null })]);
    toast(`Unscheduled “${short(task)}”. Still due today.`);
    reconcileSoon(4000);
  } catch (e) {
    undo();
    toast(`Couldn't unschedule that: ${errMsg(e)}`);
  }
}

/** Set a (date-only, or keep-the-time) due date. Used by triage, Do today and the weekly planner. */
export async function setTaskDate(task: Task, date: string, label: string) {
  const oldDue = task.due;
  const due = dueFor(task, date);
  const undo = patchTask(task.id, (t) => ({ due: { ...(t.due || {}), ...due, datetime: undefined } as Due }));
  try {
    await syncOrThrow([itemUpdate({ id: task.id, due })]);
    toast(`“${short(task, 40)}” → ${label}`, {
      label: "Undo",
      run: async () => {
        try { await syncOrThrow([itemUpdate({ id: task.id, due: oldDue ? { date: oldDue.date, ...(oldDue.is_recurring ? { string: oldDue.string, is_recurring: true } : {}) } : null })]); }
        catch (e) { toast(`Couldn't undo: ${errMsg(e)}`); }
        reconcileSoon(0);
      },
    });
    reconcileSoon();
  } catch (e) { undo(); toast(errMsg(e)); }
}

export async function moveToSomeday(task: Task) {
  const labels = [...new Set([...(task.labels || []), SOMEDAY_LABEL])];
  const old = { due: task.due, labels: task.labels || [] };
  const undo = removeTask(task.id);
  try { await syncOrThrow([itemUpdate({ id: task.id, due: null, labels })]); } catch (e) { undo(); toast(errMsg(e)); return; }
  toast(`“${short(task, 40)}” parked in Someday`, {
    label: "Undo",
    run: async () => { await syncOrThrow([itemUpdate({ id: task.id, due: old.due ? { date: old.due.date } : null, labels: old.labels })]).catch((e) => toast(errMsg(e))); reconcileSoon(0); },
  });
  reconcileSoon();
}

export async function bulkSomeday(tasks: Task[]) {
  const olds = tasks.map((t) => ({ id: t.id, date: t.due?.date, labels: t.labels || [] }));
  const cmds = tasks.map((t) => itemUpdate({ id: t.id, due: null, labels: [...new Set([...(t.labels || []), SOMEDAY_LABEL])] }));
  try {
    await syncOrThrow(cmds);
    for (const t of tasks) removeTask(t.id);
    toast(`Moved ${tasks.length} tasks to Someday`, {
      label: "Undo",
      run: async () => { await syncOrThrow(olds.map((o) => itemUpdate({ id: o.id, due: o.date ? { date: o.date } : null, labels: o.labels }))).catch((e) => toast(errMsg(e))); reconcileSoon(0); },
    });
    reconcileSoon();
  } catch (e) { toast(`Couldn't move them: ${errMsg(e)}`); reconcileSoon(0); }
}

/** Done, Skip (repeating: close this occurrence) or Drop (complete tagged @dropped, recoverable). */
export async function finishTask(task: Task, how: "done" | "skip" | "drop") {
  // 5.17: skipping a routine of a split (Upper A) moves it to the weekend instead of closing it.
  if (how === "skip" && (await import("./routineMoves").then((m) => m.skipToWeekend(task)).catch(() => false))) return;
  if (how !== "drop" && areteTakes(task)) { await handToArete(task, how); return; }   // 5.13
  const undo = removeTask(task.id);
  try {
    if (how === "drop") await syncOrThrow([itemUpdate({ id: task.id, labels: [...new Set([...(task.labels || []), DROPPED_LABEL])] })]);
    await closeTask(task.id);
  } catch (e) { undo(); toast(`Couldn't do that: ${errMsg(e)}`); return; }
  const name = short(task, 40);
  const msg = how === "skip" ? `Skipped to the next “${name}”` : how === "drop" ? `Dropped “${name}” (still in Todoist's completed list)` : `Done: “${name}”`;
  toast(msg, how === "skip" ? undefined : { label: "Undo", run: async () => { await reopenTask(task.id).catch(() => toast("Couldn't undo.")); reconcileSoon(0); } });
  reconcileSoon();
}

/** Turn a task into a milestone with one small first step due today. */
export async function breakDown(task: Task, step: string) {
  const labels = [...new Set([...(task.labels || []), MILESTONE_LABEL])];
  const undo = removeTask(task.id);
  try {
    await syncOrThrow([itemUpdate({ id: task.id, due: null, labels })]);
    await api("/api/todoist/tasks", { method: "POST", body: { content: step, parent_id: task.id, due_string: "today" } });
  } catch (e) { undo(); toast(`Couldn't break it down: ${errMsg(e)}`); return; }
  toast(`“${short(task, 36)}” is now a milestone. First step is on today.`);
  reconcileSoon(500);
}

// ---------- milestones & areas ----------
export async function addStep(parentId: string, text: string) {
  await api("/api/todoist/tasks", { method: "POST", body: { content: text, parent_id: parentId } });
  reconcileSoon(0);
}

export async function addMilestone(projectId: string, title: string, target: string) {
  const body = { content: title, project_id: projectId, labels: [MILESTONE_LABEL] };
  try {
    await api("/api/todoist/tasks", { method: "POST", body: target ? { ...body, deadline_date: target } : body });
  } catch (e) {
    if (!target) throw e;
    await api("/api/todoist/tasks", { method: "POST", body: { ...body, due_date: target } }); // accounts without deadlines
    toast("Saved the target as a due date (deadlines weren't available).");
  }
  reconcileSoon(0);
}

export async function doToday(task: Task) {
  if (task.due && task.due.is_recurring) { toast("That one repeats, so it already has its own schedule."); return; }
  const undo = patchTask(task.id, () => ({ due: { date: ymd(new Date()) } }));
  try {
    await api(`/api/todoist/tasks/${encodeURIComponent(task.id)}`, { method: "POST", body: { due_string: "today" } });
    toast(`Added to today: “${short(task)}”`);
    reconcileSoon(0);
  } catch (e) { undo(); toast(`Couldn't add it to today: ${errMsg(e)}`); }
}

/** Move several tasks to one date in a single batch (repeating ones keep their repeat). */
export const bulkMove = (tasks: Task[], date: string, label: string) => bulkPlace(tasks.map((t) => [t, date]), `to ${label}`);

/** Give each task its own date, all in one batch. */
export async function bulkPlace(pairs: [Task, string][], label: string, lead = "") {
  const tasks = pairs.map(([t]) => t);
  const olds = tasks.map((t) => ({ id: t.id, due: t.due }));
  const undos = pairs.map(([t, date]) => patchTask(t.id, () => ({ due: { ...dueFor(t, date) } as Due })));
  try {
    await syncOrThrow(pairs.map(([t, date]) => itemUpdate({ id: t.id, due: dueFor(t, date) })));
    toast(`${lead}Moved ${tasks.length} task${tasks.length === 1 ? "" : "s"} ${label}`, {
      label: "Undo",
      run: async () => {
        await syncOrThrow(olds.map((o) => itemUpdate({ id: o.id, due: o.due ? { date: o.due.date, ...(o.due.is_recurring ? { string: o.due.string, is_recurring: true } : {}) } : null }))).catch((e) => toast(errMsg(e)));
        reconcileSoon(0);
      },
    });
    reconcileSoon();
  } catch (e) { undos.forEach((u) => u()); toast(`Couldn't move them: ${errMsg(e)}`); }
}

/** 5.9: the same as bulkPlace without its toast (the caller says what happened). Throws when Todoist says no. */
export async function placeQuiet(pairs: [Task, string][]) {
  if (!pairs.length) return;
  const undos = pairs.map(([t, date]) => patchTask(t.id, () => ({ due: { ...dueFor(t, date) } as Due })));
  try { await syncOrThrow(pairs.map(([t, date]) => itemUpdate({ id: t.id, due: dueFor(t, date) }))); reconcileSoon(); }
  catch (e) { undos.forEach((u) => u()); throw new Error(errMsg(e)); }
}
/** 5.9: change a repeating task's rule (Todoist works out the next date from it). */
export async function setRepeat(task: Task, str: string) {
  await syncOrThrow([itemUpdate({ id: task.id, due: { string: str, ...(task.due?.lang ? { lang: task.due.lang } : {}) } })]);
  reconcileSoon(0);
}
/** 5.9: put tasks back on the dates they had. */
export async function restoreDues(olds: { id: string; due: Due | null }[]) {
  await syncOrThrow(olds.map((o) => itemUpdate({ id: o.id, due: o.due ? { date: o.due.date, ...(o.due.is_recurring ? { string: o.due.string, is_recurring: true } : {}) } : null })));
  reconcileSoon(0);
}

/** Like updateConfig, but starts from what's on disk right now: the Now pop-out and the main window both write. */
// 5.0: one fresh write at a time, so two changes made together (a gate choice and its skip) never overwrite each other.
export function updateConfigFresh(fn: (c: Config) => Config): Promise<Config> {
  const run = async () => {
    const cur = await api<Config>("/api/config");
    const next = fn(cur);
    queryClient.setQueryData(qk.config, next);
    const patch = diffConfig(cur as Record<string, unknown>, next as Record<string, unknown>);   // 5.6: only what changed
    hold(patch, 1);
    return sendPatch(patch);
  };
  const p = saveChain.then(run, run);   // the same line as updateConfig: one save at a time, in order
  saveChain = p.catch(() => undefined);
  return p;
}
