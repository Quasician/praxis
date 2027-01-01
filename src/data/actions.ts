// Everything that changes Todoist or your settings. Changes show up instantly
// (optimistic) and are rolled back if Todoist rejects them.
import { api, changeOrThrow, sendChange, sendUndo, setVersions, uuid } from "../lib/api";
import { joinUndos, undoNote, type ChangeKind, type UndoResult } from "../domain/changes";
import { todoistDown } from "../lib/api";
import { fmtMin, parseDue, sameDay, startOfToday, ymd } from "../lib/dates";
import { DROPPED_LABEL, MILESTONE_LABEL, SOMEDAY_LABEL, dueBack, dueFor, timedDue } from "../lib/tasks";
import { plain } from "../lib/text";
import type { Config, Due, Duration, Task } from "../lib/types";
import { queryClient, qk } from "./queries";
import { toast } from "../state/ui";
import { adoptProjects, seedAreas } from "../domain/areas";
import { diffConfig, emptyPatch, type ConfigPatch } from "../lib/configPatch";
import { fetchAll } from "../lib/api";
import type { Project } from "../lib/types";
import { engineTickOf, type AreteToday, type HabitTick } from "../domain/arete";
import { areteOp, engineOn } from "./areteEngine";

const TASK_KEYS = [qk.today, qk.inbox, qk.active];

// ---------- local cache edits ----------
type Snapshot = [readonly unknown[], Task[] | undefined][];
const snapshot = (): Snapshot => TASK_KEYS.map((k) => [k, queryClient.getQueryData<Task[]>(k)]);
const restore = (s: Snapshot) => { for (const [k, v] of s) queryClient.setQueryData(k, v); };

setVersions((id) => (TASK_KEYS.flatMap((k) => queryClient.getQueryData<Task[]>(k) || []).find((t) => t.id === id) as (Task & { updated_at?: string }) | undefined)?.updated_at);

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

// ---------- taking a change back ----------
/** Takes changes back (the last first). One still waiting for Todoist is dropped instead. */
export async function takeBack(...ids: string[]): Promise<UndoResult> {
  const done: UndoResult[] = [];
  for (const id of [...ids].reverse()) done.push(await sendUndo(id));
  return joinUndos(done);
}
/** The Undo on a toast: takes the changes back, and says so when something stays as it is. */
export const undoAction = (...ids: string[]) => ({
  label: "Undo",
  run: () => void takeBack(...ids).then((r) => { const note = undoNote(r); if (note) toast(note); }, (e: unknown) => toast(`Couldn't undo: ${errMsg(e)}`)).finally(() => reconcileSoon(0)),
});

// ---------- settings ----------
let saveChain: Promise<unknown> = Promise.resolve();
/** Parts of the settings with a save still on its way (they keep the window's value when the server's copy comes back). */
const inFlight = new Map<string, number>();
const hold = (patch: ConfigPatch, d: 1 | -1) => {
  for (const k of [...Object.keys(patch.set), ...patch.unset]) { const n = (inFlight.get(k) || 0) + d; if (n > 0) inFlight.set(k, n); else inFlight.delete(k); }
};
/** `next`, with this window's own value for every part whose save is still on its way: the server doesn't have it yet. */
function keepInFlight(next: Config, mine: Config): Config {
  const out = { ...next } as Record<string, unknown>;
  for (const k of inFlight.keys()) { const v = (mine as Record<string, unknown>)[k]; if (v === undefined) delete out[k]; else out[k] = v; }
  return out as Config;
}
/**
 * Send only what changed, and take the server's copy back for everything else, so a change made elsewhere (the
 * wallpaper's weather, playlists set by Claude, a second window) is never rolled back by a save from this one.
 */
async function sendPatch(patch: ConfigPatch): Promise<Config> {
  if (emptyPatch(patch)) return queryClient.getQueryData<Config>(qk.config) || {};
  try {
    const server = await api<Config>("/api/config/patch", { method: "POST", body: patch });
    hold(patch, -1);
    const mine = queryClient.getQueryData<Config>(qk.config) || {};
    const merged = keepInFlight(server, mine);
    queryClient.setQueryData(qk.config, merged);
    return merged;
  } catch (e) { hold(patch, -1); throw e; }
}

/**
 * Change settings. The change shows up immediately; saves are serialized so overlapping changes can't clobber each other,
 * and each save sends only the parts it changed.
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
    } else {
      // The window's copy may have moved on while this waited its turn: send it as it is now, not as it was then.
      const mine = (queryClient.getQueryData<Config>(qk.config) || {}) as Record<string, unknown>;
      patch = { ...patch, set: Object.fromEntries(Object.entries(patch.set).map(([k, v]) => [k, mine[k] ?? v])) };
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
    const change = await changeOrThrow("done", [{ id: task.id, close: true }]);
    toast(`Completed “${short(task, 60)}”`, undoAction(change));
    if (task.due && task.due.is_recurring) reconcileSoon(500); // moves to its next date
    else reconcileSoon();
    import("./habits").then((h) => h.celebrateIfEarned(task.id)).catch(() => undefined);
    import("./atlas").then((m) => m.askForProof(task.id)).catch(() => undefined);   // today's place in the atlas: its proof is asked for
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
 * Arete alone logs a habit and ticks off its Todoist task. A tick of one of its habit tasks (due today or overdue) is told
 * to its engine instead of going straight to Todoist, so the two never both close it.
 */
export function areteTakes(task: Task, now = new Date()): boolean {
  const d = parseDue(task.due);
  if (!d || !(sameDay(d.d, now) || d.d < startOfToday())) return false;
  if (!engineOn()) return false;
  const arete = queryClient.getQueryData<{ arete: AreteToday | null }>(["arete"])?.arete;
  return !!arete?.habits.some((h) => h.taskIds.includes(task.id));
}

/** Hands a habit's tick to Arete's engine. */
export const handToArete = (task: Task, how: HabitTick["how"]): Promise<boolean> => tellArete(task, how);

/**
 * A habit's tick is told to Arete's engine, which logs it at once and closes its task in Todoist on the one path for
 * changes, so it waits there while Todoist can't be reached. The task stays out of the lists until then (queries.ts).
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

/** Takes back a tick told to Arete's engine: its log goes and its task is put back, unless it has changed in Todoist since. */
export async function undoTell(taskId: string, say: (msg: string) => void = toast) {
  const r = await areteOp("undoHabitTick", taskId).catch(() => null);
  await queryClient.invalidateQueries({ queryKey: ["arete"] });
  if (!r) say("Couldn't undo that. Try again.");
  else if (r.movedOn) say("Taken back. Its task had already moved on in Todoist.");
  reconcileSoon(0);
}

export async function quickAdd(text: string, forToday: boolean) {
  const r = await sendChange("add", { quick: { text, ...(forToday ? { today: ymd(new Date()) } : {}) } });
  toast(r.waiting ? "Todoist is down right now, so it's saved here and will be added when it's back." : "Added", undoAction(r.id));
  reconcileSoon(0);
}

/** Give a task a time block today. */
export async function scheduleTask(task: Task, startMin: number, dur: number) {
  const due = timedDue(task, new Date(), startMin);
  const duration: Duration = { amount: dur, unit: "minute" };
  const undo = patchTask(task.id, (t) => ({ due: { ...(t.due || {}), ...due, datetime: undefined } as Due, duration }));
  try {
    const change = await changeOrThrow("time", [{ id: task.id, due, duration }]);
    toast(`“${short(task, 40)}” at ${fmtMin(startMin)}`, undoAction(change));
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
    const change = await changeOrThrow("time", [{ id: task.id, due: { date }, duration: null }]);
    toast(`Unscheduled “${short(task)}”. Still due today.`, undoAction(change));
    reconcileSoon(4000);
  } catch (e) {
    undo();
    toast(`Couldn't unschedule that: ${errMsg(e)}`);
  }
}

/** Set a (date-only, or keep-the-time) due date. Used by triage, Do today and the weekly planner. */
export async function setTaskDate(task: Task, date: string, label: string) {
  const due = dueFor(task, date);
  const undo = patchTask(task.id, (t) => ({ due: { ...(t.due || {}), ...due, datetime: undefined } as Due }));
  try {
    const change = await changeOrThrow("move", [{ id: task.id, due }]);
    toast(`“${short(task, 40)}” → ${label}`, undoAction(change));
    reconcileSoon();
  } catch (e) { undo(); toast(errMsg(e)); }
}

export async function moveToSomeday(task: Task) {
  const labels = [...new Set([...(task.labels || []), SOMEDAY_LABEL])];
  const undo = removeTask(task.id);
  let change: string;
  try { change = await changeOrThrow("someday", [{ id: task.id, due: null, labels }]); } catch (e) { undo(); toast(errMsg(e)); return; }
  toast(`“${short(task, 40)}” parked in Someday`, undoAction(change));
  reconcileSoon();
}

export async function bulkSomeday(tasks: Task[]) {
  try {
    const change = await changeOrThrow("someday", tasks.map((t) => ({ id: t.id, due: null, labels: [...new Set([...(t.labels || []), SOMEDAY_LABEL])] })));
    for (const t of tasks) removeTask(t.id);
    toast(`Moved ${tasks.length} tasks to Someday`, undoAction(change));
    reconcileSoon();
  } catch (e) { toast(`Couldn't move them: ${errMsg(e)}`); reconcileSoon(0); }
}

/** Done, Skip (repeating: close this occurrence) or Drop (complete tagged @dropped, recoverable). */
export async function finishTask(task: Task, how: "done" | "skip" | "drop") {
  // Skipping a routine of a split (Upper A) moves it to the weekend instead of closing it.
  if (how === "skip" && (await import("./routineMoves").then((m) => m.skipToWeekend(task)).catch(() => false))) return;
  if (how !== "drop" && areteTakes(task)) { await handToArete(task, how); return; }   // 5.13
  const undo = removeTask(task.id);
  let change: string;
  try {
    change = await changeOrThrow(how, [{ id: task.id, close: true, ...(how === "drop" ? { labels: [...new Set([...(task.labels || []), DROPPED_LABEL])] } : {}) }]);
  } catch (e) { undo(); toast(`Couldn't do that: ${errMsg(e)}`); return; }
  const name = short(task, 40);
  const msg = how === "skip" ? `Skipped to the next “${name}”` : how === "drop" ? `Dropped “${name}” (still in Todoist's completed list)` : `Done: “${name}”`;
  toast(msg, undoAction(change));
  if (how === "done") import("./atlas").then((m) => m.askForProof(task.id)).catch(() => undefined);
  reconcileSoon();
}

/** Turn a task into a milestone with one small first step due today. */
export async function breakDown(task: Task, step: string) {
  const labels = [...new Set([...(task.labels || []), MILESTONE_LABEL])];
  const undo = removeTask(task.id);
  let change: string;
  try {
    change = await changeOrThrow("breakdown", {
      moves: [{ id: task.id, due: null, labels }],
      adds: [{ key: uuid(), content: step, project_id: task.project_id, parent_id: task.id, due: { date: ymd(new Date()) } }],
    });
  } catch (e) { undo(); toast(`Couldn't break it down: ${errMsg(e)}`); return; }
  toast(`“${short(task, 36)}” is now a milestone. First step is on today.`, undoAction(change));
  reconcileSoon(500);
}

// ---------- milestones & areas ----------
export async function addStep(parent: Task, text: string) {
  const change = await changeOrThrow("add", { adds: [{ key: uuid(), content: text, project_id: parent.project_id, parent_id: parent.id }] });
  toast("Step added", undoAction(change));
  reconcileSoon(0);
}

export async function addMilestone(projectId: string, title: string, target: string) {
  const add = { content: title, project_id: projectId, labels: [MILESTONE_LABEL] };
  const r = await sendChange("add", { adds: [{ ...add, key: uuid(), ...(target ? { deadline: { date: target } } : {}) }] });
  if (!r.rejected.length) toast("Milestone added", undoAction(r.id));
  else if (!target) throw new Error("Todoist didn't accept it.");
  else {   // accounts without deadlines
    const change = await changeOrThrow("add", { adds: [{ ...add, key: uuid(), due: { date: target } }] });
    toast("Saved the target as a due date (deadlines weren't available).", undoAction(change));
  }
  reconcileSoon(0);
}

export async function doToday(task: Task) {
  if (task.due && task.due.is_recurring) { toast("That one repeats, so it already has its own schedule."); return; }
  const undo = patchTask(task.id, () => ({ due: { date: ymd(new Date()) } }));
  try {
    const change = await changeOrThrow("move", [{ id: task.id, due: { date: ymd(new Date()) } }]);
    toast(`Added to today: “${short(task)}”`, undoAction(change));
    reconcileSoon(0);
  } catch (e) { undo(); toast(`Couldn't add it to today: ${errMsg(e)}`); }
}

/** Move several tasks to one date in a single batch (repeating ones keep their repeat). */
export const bulkMove = (tasks: Task[], date: string, label: string) => bulkPlace(tasks.map((t) => [t, date]), `to ${label}`);

/** Give each task its own date, all in one batch. */
export async function bulkPlace(pairs: [Task, string][], label: string, lead = "") {
  const tasks = pairs.map(([t]) => t);
  const undos = pairs.map(([t, date]) => patchTask(t.id, () => ({ due: { ...dueFor(t, date) } as Due })));
  try {
    const change = await placeAll("move", pairs);
    toast(`${lead}Moved ${tasks.length} task${tasks.length === 1 ? "" : "s"} ${label}`, undoAction(change));
    reconcileSoon();
  } catch (e) { undos.forEach((u) => u()); toast(`Couldn't move them: ${errMsg(e)}`); }
}

const placeAll = (what: ChangeKind, pairs: [Task, string][], id?: string) => changeOrThrow(what, pairs.map(([t, date]) => ({ id: t.id, due: dueFor(t, date) })), id);
/** The same as bulkPlace without its toast (the caller says what happened). Returns the change, for its undo. Throws when Todoist says no. */
export async function placeQuiet(what: ChangeKind, pairs: [Task, string][]): Promise<string> {
  const id = uuid();
  if (!pairs.length) return id;
  const undos = pairs.map(([t, date]) => patchTask(t.id, () => ({ due: { ...dueFor(t, date) } as Due })));
  try { await placeAll(what, pairs, id); reconcileSoon(); return id; }
  catch (e) { undos.forEach((u) => u()); throw new Error(errMsg(e)); }
}
/** Change a repeating task's rule (Todoist works out the next date from it). */
export async function setRepeat(task: Task, str: string) {
  const change = await changeOrThrow("repeat", [{ id: task.id, due: { string: str, ...(task.due?.lang ? { lang: task.due.lang } : {}) } }]);
  reconcileSoon(0);
  return change;
}
/** Puts tasks back on the dates a note kept (one made before changes were remembered). */
export async function restoreDues(olds: { id: string; due: Due | null }[]) {
  await changeOrThrow("move", olds.map((o) => ({ id: o.id, due: dueBack(o.due) })));
  reconcileSoon(0);
}

/** Like updateConfig, but starts from what's on disk right now: the Now pop-out and the main window both write. */
// One fresh write at a time, so two changes made together (a gate choice and its skip) never overwrite each other.
export function updateConfigFresh(fn: (c: Config) => Config): Promise<Config> {
  const run = async () => {
    // What this window changed meanwhile counts too: left out, its next save would undo it.
    const cur = keepInFlight(await api<Config>("/api/config"), queryClient.getQueryData<Config>(qk.config) || {});
    const next = fn(cur);
    queryClient.setQueryData(qk.config, next);
    const patch = diffConfig(cur as Record<string, unknown>, next as Record<string, unknown>);   // Only what changed
    hold(patch, 1);
    return sendPatch(patch);
  };
  const p = saveChain.then(run, run);   // the same line as updateConfig: one save at a time, in order
  saveChain = p.catch(() => undefined);
  return p;
}

/** Save the task editor: one batch with only what changed (a move to another project goes with it). Undo puts it back. */
export async function editTask(task: Task, edit: import("../domain/taskEdit").TaskEdit) {
  if (!edit.update && !edit.moveTo) return;
  const undoLocal = patchTask(task.id, () => edit.patch);
  let change: string;
  try { change = await changeOrThrow("edit", [{ id: task.id, ...edit.update, ...(edit.moveTo ? { project_id: edit.moveTo } : {}) }]); }
  catch (e) { undoLocal(); toast(`Couldn't save that: ${errMsg(e)}`); return; }
  toast(`Saved “${short(task, 40)}”`, undoAction(change));
  reconcileSoon(1500);
}
