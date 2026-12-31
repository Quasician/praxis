// The one path for changes to tasks: dates, finishing, adding, editing, and the bulk clean-ups.
// The window asks for a change (POST /api/changes); the server (server/changes.ts) reads the tasks as they are in Todoist,
// remembers them, and sends the change. Undo compares each task with what the change left behind: one you have changed since,
// on your phone say, stays as you left it. Pure rules; no I/O.
import { parseDue, ymd } from "../lib/dates";
import { dueBack } from "../lib/tasks";
import type { Due, Duration, SyncCommand, Task } from "../lib/types";

/** What made the change, kept with it. */
export const CHANGE_KINDS = ["time", "move", "someday", "plan", "week", "spread", "catchup", "sick", "routine", "project",
  "done", "skip", "drop", "add", "edit", "repeat", "breakdown", "backlog", "dump", "star", "label"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** A date in Todoist's own words ("every friday"): it works out the day. */
export interface DueWords { string: string; lang?: string | undefined }
/** What a change can set on a task. What isn't given stays. */
export interface Fields {
  due?: Due | DueWords | null | undefined; duration?: Duration | null | undefined; labels?: string[] | undefined;
  content?: string | undefined; description?: string | undefined; priority?: number | undefined; deadline?: { date: string } | null | undefined;
}
/**
 * One task's change. `seen` is the version the window knew, for a change that has to wait: a newer one in Todoist wins.
 * `by` is for finishing a turn of a repeat: only if the task is still due that day or before, so a turn already finished
 * elsewhere never costs the next one.
 */
export interface Move extends Fields { id: string; project_id?: string | undefined; close?: boolean | undefined; seen?: string | undefined; by?: string | undefined }
/** A new task. `key` names it until Todoist gives it an id; `parent_id` is a task's id or another new one's key. */
export interface Add extends Fields { key: string; content: string; project_id?: string | undefined; parent_id?: string | undefined; child_order?: number | undefined }
/** A line of text for Todoist to read as a task; `today` is the day it gets when it names none. */
export interface Quick { text: string; today?: string | undefined }
export interface ChangeRequest { id: string; what: ChangeKind; moves?: Move[] | undefined; adds?: Add[] | undefined; quick?: Quick | undefined }

export interface Place { project_id: string; section_id: string | null; parent_id: string | null }
/** The part of a task a change can touch. The last five are kept only when it does. */
export interface TaskState {
  due: Due | null; duration: Duration | null; labels: string[];
  content?: string; description?: string; priority?: number; deadline?: { date: string } | null; place?: Place;
}
/**
 * `closed`: the change finished the task ("once"), or this turn of a repeating one ("repeat").
 * `open`: Todoist decides the new date, and it hasn't been read back yet.
 */
export interface ChangeItem { id: string; name: string; before: TaskState; after: TaskState; closed?: "once" | "repeat" | undefined; open?: boolean | undefined }
/** A task the change added. `state` is null until it has been read back. */
export interface AddedItem { id: string; name: string; parent: string | null; state: TaskState | null }
export interface Change { id: string; at: string; what: ChangeKind; items: ChangeItem[]; added?: AddedItem[] | undefined; undone?: string | undefined }

/**
 * What came of a change: the tasks Todoist refused (a new one by its key), the ones no longer open there (finished or
 * deleted), left alone, the ids of new tasks by key, and whether it is waiting for Todoist to answer again.
 */
export interface ChangeResult { id: string; rejected: string[]; gone: string[]; ids: Record<string, string>; waiting?: boolean | undefined }
/** What came of an undo: how many went back, and the tasks left as they are with the reason. */
export interface UndoResult { back: number; left: { id: string; name: string; why: "changed" | "gone" | "refused" }[] }

/** A task as the server reads it, with the fields only the rules here look at. */
export type LiveTask = Task & { section_id?: string | null; updated_at?: string; note_count?: number };

const EXTRA = ["content", "description", "priority", "deadline"] as const;
const placeOf = (t: LiveTask): Place => ({ project_id: t.project_id, section_id: t.section_id ?? null, parent_id: t.parent_id ?? null });
/** A task's state, with the text and place fields that `like` has. */
export function stateOf(t: LiveTask, like: Partial<TaskState> = {}): TaskState {
  return {
    due: t.due ?? null, duration: t.duration ?? null, labels: t.labels ?? [],
    ...("content" in like ? { content: t.content } : {}), ...("description" in like ? { description: t.description ?? "" } : {}),
    ...("priority" in like ? { priority: t.priority || 1 } : {}), ...("deadline" in like ? { deadline: t.deadline ?? null } : {}),
    ...("place" in like ? { place: placeOf(t) } : {}),
  };
}
/** Everything about a new task that says whether you have worked on it since. */
export const wholeState = (t: LiveTask): TaskState => stateOf(t, { content: "", description: "", deadline: null, place: placeOf(t) });

/** Whether the turn a move would finish is over already: finished on your phone, say, or by a first try whose answer was lost. */
export function turnOver(m: Move, now: LiveTask, was: ChangeItem | undefined): boolean {
  if (!m.close || m.by === undefined) return false;
  const due = parseDue(now.due);
  return !due || ymd(due.d) > m.by || (!!was?.closed && !was.open);
}

const inWords = (d: Due | DueWords | null | undefined): d is DueWords => !!d && !("date" in d);

/** The change to one task as it is in Todoist now: what it was, and what it should be afterwards. */
export function itemFor(task: LiveTask, move: Move): ChangeItem {
  const like: Partial<TaskState> = {
    ...(move.content !== undefined ? { content: "" } : {}), ...(move.description !== undefined ? { description: "" } : {}),
    ...(move.priority !== undefined ? { priority: 1 } : {}), ...(move.deadline !== undefined ? { deadline: null } : {}),
    ...(move.project_id !== undefined ? { place: placeOf(task) } : {}),
  };
  const before = stateOf(task, like);
  const words = inWords(move.due), closed = move.close ? (task.due?.is_recurring ? "repeat" : "once") : undefined;
  return {
    id: task.id, name: task.content, before,
    after: {
      ...before,
      ...(move.due === undefined || inWords(move.due) ? {} : { due: move.due }),
      ...(move.duration === undefined ? {} : { duration: move.duration }),
      ...(move.labels ? { labels: move.labels } : {}),
      ...(move.content !== undefined ? { content: move.content } : {}), ...(move.description !== undefined ? { description: move.description } : {}),
      ...(move.priority !== undefined ? { priority: move.priority } : {}), ...(move.deadline !== undefined ? { deadline: move.deadline } : {}),
      ...(move.project_id !== undefined ? { place: { project_id: move.project_id, section_id: null, parent_id: null } } : {}),
    },
    ...(closed ? { closed } : {}), ...(words || closed === "repeat" ? { open: true } : {}),
  };
}

const fieldsOf = (m: Fields): Record<string, unknown> => Object.fromEntries((["due", "duration", "labels", ...EXTRA] as const).flatMap((k) => (m[k] === undefined ? [] : [[k, m[k]]])));
/** The item_update arguments for a move: only what it changes. */
export const moveArgs = (m: Move): Record<string, unknown> => ({ id: m.id, ...fieldsOf(m) });

/** A command before it has its id: what it is about (a task's id, or a new one's key), what to do, and with what. */
export interface Step { about: string; type: string; args: Record<string, unknown>; temp?: string | undefined }
/** The commands of a change, in order: edits and moves first, then new tasks, and finishing last. */
export function stepsOf(moves: Move[], adds: Add[]): Step[] {
  return [
    ...moves.flatMap((m) => [
      ...(Object.keys(fieldsOf(m)).length ? [{ about: m.id, type: "item_update", args: moveArgs(m) }] : []),
      ...(m.project_id !== undefined ? [{ about: m.id, type: "item_move", args: { id: m.id, project_id: m.project_id } }] : []),
    ]),
    ...adds.map((a): Step => ({ about: a.key, type: "item_add", temp: a.key, args: {
      ...fieldsOf(a), ...(a.project_id !== undefined ? { project_id: a.project_id } : {}), ...(a.parent_id !== undefined ? { parent_id: a.parent_id } : {}),
      ...(a.child_order !== undefined ? { child_order: a.child_order } : {}),
    } })),
    ...moves.filter((m) => m.close).map((m) => ({ about: m.id, type: "item_close", args: { id: m.id } })),
  ];
}

/** A batch written as Todoist commands, as one change: everything about a task in one move. */
export function changeFrom(commands: Pick<SyncCommand, "type" | "temp_id" | "args">[], key: () => string): { moves: Move[]; adds: Add[] } {
  const moves = new Map<string, Move>(), adds: Add[] = [];
  for (const c of commands) {
    if (c.type === "item_add") { adds.push({ ...(c.args as unknown as Omit<Add, "key">), key: c.temp_id ?? key() }); continue; }
    const id = String(c.args["id"] ?? "");
    if (!id) continue;
    const was = moves.get(id) ?? { id };
    if (c.type === "item_update" || c.type === "item_move") moves.set(id, { ...was, ...c.args, id });
    else if (c.type === "item_close") moves.set(id, { ...was, close: true });
  }
  return { moves: [...moves.values()], adds };
}

const sameDue = (a: Due | null, b: Due | null) => (a?.date ?? null) === (b?.date ?? null) && !!a?.is_recurring === !!b?.is_recurring && (!a?.is_recurring || a.string === b?.string);
const sameLength = (a: Duration | null, b: Duration | null) => (a?.amount ?? null) === (b?.amount ?? null) && (a?.unit ?? null) === (b?.unit ?? null);
const samePlace = (a: Place, b: Place) => a.project_id === b.project_id && a.section_id === b.section_id && a.parent_id === b.parent_id;
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((l) => b.includes(l));

/** How to put one task back: open it again, put it where it was, and set these fields. */
export interface PutBack { reopen: boolean; place: Place | null; update: Record<string, unknown> | null }

/**
 * How to put one task back, or "same" when there is nothing to put back, "gone" when it is no longer open in Todoist,
 * or "changed" when something the change set isn't what it left behind (you changed it since).
 * Labels never count as a change since: only the ones the change added or removed are put back, the others stay.
 */
export function undoFor(item: ChangeItem, now: LiveTask | undefined): PutBack | "same" | "gone" | "changed" {
  const { before, after } = item, reopen = item.closed === "once" && !now;
  if (!now && !reopen) return "gone";
  const cur = now ? stateOf(now, after) : after;   // finished by this change: it is as the change left it
  const update: Record<string, unknown> = {};
  let place: Place | null = null;
  if (item.open || !sameDue(before.due, after.due) || !sameLength(before.duration, after.duration)) {
    const back = sameDue(cur.due, before.due) && sameLength(cur.duration, before.duration);
    if (!back) {
      if (item.open || !sameDue(cur.due, after.due) || !sameLength(cur.duration, after.duration)) return "changed";
      if (!sameDue(before.due, after.due)) update["due"] = dueBack(before.due);
      if (!sameLength(before.duration, after.duration)) update["duration"] = before.duration;
    }
  }
  for (const k of EXTRA) {
    const [was, left, is] = [before[k], after[k], cur[k]].map((x) => (typeof x === "string" ? x.trim() : x && typeof x === "object" ? x.date : String(x ?? "")));
    if (was === left || is === was) continue;
    if (is !== left) return "changed";
    update[k] = before[k];
  }
  if (before.place && after.place && cur.place && !samePlace(before.place, after.place) && !samePlace(cur.place, before.place)) {
    if (cur.place.project_id !== after.place.project_id) return "changed";
    place = before.place;
  }
  const added = after.labels.filter((l) => !before.labels.includes(l)), removed = before.labels.filter((l) => !after.labels.includes(l));
  const labels = [...cur.labels.filter((l) => !added.includes(l)), ...removed.filter((l) => !cur.labels.includes(l))];
  if (!sameSet(labels, cur.labels)) update["labels"] = labels;
  const any = Object.keys(update).length > 0;
  return reopen || place || any ? { reopen, place, update: any ? { id: item.id, ...update } : null } : "same";
}

/** The commands that put one task back, in order. A task goes back under its parent, or into its section, or its project. */
export function backSteps(id: string, b: PutBack): Step[] {
  const p = b.place;
  return [
    ...(b.reopen ? [{ about: id, type: "item_uncomplete", args: { id } }] : []),
    ...(p ? [{ about: id, type: "item_move", args: { id, ...(p.parent_id ? { parent_id: p.parent_id } : p.section_id ? { section_id: p.section_id } : { project_id: p.project_id }) } }] : []),
    ...(b.update ? [{ about: id, type: "item_update", args: b.update }] : []),
  ];
}

/**
 * Which new tasks an undo may delete: only those still exactly as they were added, with no comment and no step of your own
 * under them. One that stays keeps everything above it too, since deleting a task deletes its steps.
 */
export function undoAdded(added: AddedItem[], now: Map<string, LiveTask>, children: Map<string, string[]>): { remove: string[]; left: UndoResult["left"] } {
  const ours = new Map(added.map((a) => [a.id, a])), stay = new Map<string, "changed" | "gone">();
  for (const a of added) {
    const t = now.get(a.id);
    if (!t) { stay.set(a.id, "gone"); continue; }
    const s = wholeState(t), was = a.state;
    const same = !!was && s.content === was.content && s.description === was.description && sameDue(s.due, was.due) && sameLength(s.duration, was.duration)
      && s.place?.project_id === was.place?.project_id && s.place?.parent_id === was.place?.parent_id;
    if (!same || (t.note_count ?? 0) > 0 || (children.get(a.id) ?? []).some((c) => !ours.has(c))) stay.set(a.id, "changed");
  }
  const why = new Map(stay);
  for (const id of stay.keys()) for (let up = ours.get(id)?.parent; up && ours.has(up) && !why.has(up); up = ours.get(up)?.parent) why.set(up, "changed");
  return { remove: added.filter((a) => !why.has(a.id)).map((a) => a.id), left: added.flatMap((a) => { const w = why.get(a.id); return w ? [{ id: a.id, name: a.name, why: w }] : []; }) };
}

const named = (xs: { name: string }[]) => `“${xs.slice(0, 2).map((x) => x.name.slice(0, 50)).join("”, “")}”${xs.length > 2 ? ` and ${xs.length - 2} more` : ""}`;

/** What to say after an undo that left something as it is; null when everything went back (the lists show that). */
export function undoNote(r: UndoResult): string | null {
  if (!r.left.length) return null;
  const say = (why: UndoResult["left"][number]["why"], one: string, many: string) => {
    const xs = r.left.filter((x) => x.why === why);
    return xs.length ? `${named(xs)} ${xs.length === 1 ? one : many}.` : "";
  };
  return [r.back ? `Put ${r.back} back.` : "",
    say("changed", "has changed since, so it stays as it is", "have changed since, so they stay as they are"),
    say("gone", "is finished or deleted", "are finished or deleted"),
    say("refused", "couldn't be put back", "couldn't be put back")].filter(Boolean).join(" ");
}

/** Several undos reported as one. */
export const joinUndos = (rs: UndoResult[]): UndoResult => ({ back: rs.reduce((n, r) => n + r.back, 0), left: rs.flatMap((r) => r.left) });
