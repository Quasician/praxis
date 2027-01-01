// The list of recent changes: what each one is called and whether it can be taken back from there. Pure.
import { fmtTime, parseDue, sameDay, ymd } from "../lib/dates";
import type { Due } from "../lib/types";
import type { Change, ChangeKind } from "./changes";
import type { WaitingChange } from "./waiting";

/** One change in the list. `names` are its first tasks, of `count`; `ids` are all the tasks it touched. */
export interface Recent {
  id: string; at: string; what: ChangeKind; said: string; names: string[]; count: number; ids: string[];
  /** Whether it can still be taken back: not one already undone, nor a habit finished by its workout or on an earlier day. */
  undo: boolean; undone: boolean; waiting: boolean;
  /** A habit ticked today: its task. Its log has to go too, so its undo is the habit's own. */
  habit?: string;
}

/** Priorities and labels Praxis keeps in step with your must-do and contexts by itself: not changes you'd look for. */
const QUIET: ChangeKind[] = ["star", "label"];
const NAMES = 2;

const dayOf = (d: Date, now: Date) => {
  const days = Math.round((+new Date(d.getFullYear(), d.getMonth(), d.getDate()) - +new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
};
function when(due: Due, now: Date) {
  const d = parseDue(due);
  return d ? `${dayOf(d.d, now)}${d.hasTime ? ` at ${fmtTime(d.d)}` : ""}` : "";
}

const MANY: Partial<Record<ChangeKind, string>> = {
  plan: "Planned", week: "Planned for the week", spread: "Moved off a full day", catchup: "Caught up", sick: "Moved for a sick day",
  routine: "Moved", time: "Moved", move: "Moved", project: "Project set down", edit: "Edited",
};
/** What a change did, in a few words. */
export function saidOf(c: Change, now: Date): string {
  const item = c.items[0], added = c.added?.length ?? 0;
  switch (c.what) {
    case "done": return "Finished";
    case "skip": return "Skipped";
    case "drop": return "Dropped";
    case "someday": return "Parked in Someday";
    case "breakdown": return "Broken into steps";
    case "backlog": return "Backlog cleaned up";
    case "dump": return "From a brain dump";
    case "add": return item ? "Changed" : "Added";
    case "repeat": return item?.after.due?.string ? `Repeats ${item.after.due.string}` : "Repeat changed";
    default: break;
  }
  const words = MANY[c.what] ?? "Changed";
  if (!item || c.items.length + added > 1) return words;
  const { before, after } = item, was = parseDue(before.due), is = parseDue(after.due);
  if ((before.due?.date ?? null) === (after.due?.date ?? null)) return words;
  if (!after.due || !is) return c.what === "project" || c.what === "edit" ? words : "Date taken off";
  if (was?.hasTime && !is.hasTime && sameDay(was.d, is.d)) return "Time taken off";
  return c.what === "plan" || c.what === "time" || c.what === "move" || c.what === "routine" || c.what === "week" ? `Moved to ${when(after.due, now)}` : `${words}, to ${when(after.due, now)}`;
}

/** The engine names its changes: "tick …" is a habit you ticked, "habit …" one its workout finished (arete/src/main). */
const isTick = (id: string) => id.startsWith("tick "), isAuto = (id: string) => id.startsWith("habit ");

/** The list, newest first: what was made, and what still waits for Todoist. */
export function recentChanges(log: Change[], waiting: WaitingChange[], now: Date): Recent[] {
  const undoing = new Set(waiting.flatMap((w) => (w.undo ? [w.undo] : []))), held = new Set(waiting.flatMap((w) => (w.change ? [w.key] : [])));
  const row = (id: string, at: string, what: ChangeKind, said: string, tasks: { id: string; name: string }[], undone: boolean): Recent => {
    const today = ymd(new Date(at)) === ymd(now), tick = isTick(id), first = tasks[0]?.id;
    return {
      id, at, what, said, names: tasks.slice(0, NAMES).map((t) => t.name), count: tasks.length, ids: tasks.map((t) => t.id),
      undo: !undone && !isAuto(id) && (!tick || today), undone, waiting: held.has(id), ...(tick && today && first ? { habit: first } : {}),
    };
  };
  const made = log.filter((c) => c.items.length + (c.added?.length ?? 0) > 0)
    .map((c) => row(c.id, c.at, c.what, saidOf(c, now), [...c.items, ...(c.added ?? [])], !!c.undone || undoing.has(c.id)));
  const known = new Set(made.map((r) => r.id));
  const kept = waiting.flatMap((w) => {
    if (!w.change || known.has(w.key)) return [];
    return [row(w.key, w.at, w.change.what, saidOf({ id: w.key, at: w.at, what: w.change.what, items: [] }, now), w.names.map((name, i) => ({ id: w.ids[i] ?? "", name })), false)];
  });
  return [...made, ...kept].filter((r) => !QUIET.includes(r.what)).sort((a, b) => b.at.localeCompare(a.at));
}
