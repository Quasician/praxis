// The one path for changes to a task's date and time (and the Someday label that goes with losing its date).
// The window asks for a change (POST /api/changes); the server (server/changes.ts) reads the tasks as they are in Todoist,
// remembers them, and sends the change. Undo compares each task with what the change left behind: one you have moved since,
// on your phone say, stays where you put it. Pure rules; no I/O.
import { dueBack } from "../lib/tasks";
import type { Due, Duration, Task } from "../lib/types";

/** What made the change, kept with it. */
export const CHANGE_KINDS = ["time", "move", "someday", "plan", "week", "spread", "catchup", "sick", "routine", "project"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** One task's new date, and its length or labels when those change with it. What isn't given stays. */
export interface Move { id: string; due: Due | null; duration?: Duration | null | undefined; labels?: string[] | undefined }
export interface TaskState { due: Due | null; duration: Duration | null; labels: string[] }
export interface ChangeItem { id: string; name: string; before: TaskState; after: TaskState }
export interface Change { id: string; at: string; what: ChangeKind; items: ChangeItem[]; undone?: string | undefined }

/** What came of a change: the tasks Todoist refused, and the ones no longer open there (finished or deleted), left alone. */
export interface ChangeResult { id: string; rejected: string[]; gone: string[] }
/** What came of an undo: how many went back, and the tasks left as they are with the reason. */
export interface UndoResult { back: number; left: { id: string; name: string; why: "changed" | "gone" | "refused" }[] }

export const stateOf = (t: Pick<Task, "due" | "duration" | "labels">): TaskState => ({ due: t.due ?? null, duration: t.duration ?? null, labels: t.labels ?? [] });

/** The change to one task as it is in Todoist now: what it was, and what it should be afterwards. */
export function itemFor(task: Task, move: Move): ChangeItem {
  const before = stateOf(task);
  return { id: task.id, name: task.content, before, after: {
    due: move.due,
    duration: move.duration === undefined ? before.duration : move.duration,
    labels: move.labels ?? before.labels,
  } };
}

/** The item_update arguments for a move: only what it changes. */
export const moveArgs = (m: Move): Record<string, unknown> => ({
  id: m.id, due: m.due, ...(m.duration !== undefined ? { duration: m.duration } : {}), ...(m.labels ? { labels: m.labels } : {}),
});

const sameDue = (a: Due | null, b: Due | null) => (a?.date ?? null) === (b?.date ?? null) && !!a?.is_recurring === !!b?.is_recurring && (!a?.is_recurring || a.string === b?.string);
const sameLength = (a: Duration | null, b: Duration | null) => (a?.amount ?? null) === (b?.amount ?? null) && (a?.unit ?? null) === (b?.unit ?? null);

/**
 * How to put one task back: the arguments to send, "same" when there is nothing to put back, "gone" when it is no longer
 * open in Todoist, or "changed" when its date or length isn't what the change left behind (you moved it since).
 * Labels never count as a change since: only the ones the change added or removed are put back, the others stay.
 */
export function undoFor(item: ChangeItem, now: Task | undefined): Record<string, unknown> | "same" | "gone" | "changed" {
  if (!now) return "gone";
  const { before, after } = item, cur = stateOf(now);
  if (!sameDue(cur.due, after.due) || !sameLength(cur.duration, after.duration)) {
    return sameDue(cur.due, before.due) && sameLength(cur.duration, before.duration) ? "same" : "changed";
  }
  const added = after.labels.filter((l) => !before.labels.includes(l)), removed = before.labels.filter((l) => !after.labels.includes(l));
  const labels = [...cur.labels.filter((l) => !added.includes(l)), ...removed.filter((l) => !cur.labels.includes(l))];
  const args = {
    ...(sameDue(before.due, after.due) ? {} : { due: dueBack(before.due) }),
    ...(sameLength(before.duration, after.duration) ? {} : { duration: before.duration }),
    ...(labels.length === cur.labels.length && labels.every((l) => cur.labels.includes(l)) ? {} : { labels }),
  };
  return Object.keys(args).length ? { id: item.id, ...args } : "same";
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
