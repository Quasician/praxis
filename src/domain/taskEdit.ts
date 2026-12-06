// Editing a task where it is: the editor's form, and the one Todoist change it makes (only what changed).
import { pad2, parseDue, durationMinutes } from "../lib/dates";
import { dueFor, floatingDate } from "../lib/tasks";
import type { Due, Duration, Task } from "../lib/types";

/** What the editor shows. Empty strings mean "none"; `minutes` 0 means no length. */
export interface TaskForm {
  content: string;
  description: string;
  date: string;          // "2026-12-07" or ""
  time: string;          // "14:30" or ""
  minutes: number;
  priority: number;      // Todoist's: 4 is the most urgent, 1 the least
  projectId: string;
  repeat: string;        // Todoist's own words, "every monday", or ""
}

export function formOf(t: Task): TaskForm {
  const d = parseDue(t.due);
  return {
    content: t.content,
    description: t.description ?? "",
    date: t.due ? t.due.date.slice(0, 10) : "",
    time: d?.hasTime ? `${pad2(d.d.getHours())}:${pad2(d.d.getMinutes())}` : "",
    minutes: durationMinutes(t) ?? 0,
    priority: t.priority || 1,
    projectId: t.project_id,
    repeat: t.due?.is_recurring ? t.due.string ?? "" : "",
  };
}

/** The fields of one item_update (without the id) and the project to move it to, or nulls when nothing changed. */
export interface TaskEdit { update: Record<string, unknown> | null; moveTo: string | null; patch: Partial<Task> }

const clean = (s: string) => s.trim();

/** What to send Todoist for a form, compared with the task as it is now. Only changed fields go. */
export function editOf(t: Task, form: TaskForm): TaskEdit {
  const was = formOf(t);
  const update: Record<string, unknown> = {};
  const patch: Partial<Task> = {};
  const content = clean(form.content);
  if (content && content !== was.content) { update.content = content; patch.content = content; }
  if (form.description !== was.description) { update.description = form.description; patch.description = form.description; }
  if (form.priority !== was.priority) { update.priority = form.priority; patch.priority = form.priority; }

  const repeat = clean(form.repeat);
  const whenChanged = form.date !== was.date || form.time !== was.time;
  if (repeat !== was.repeat) {
    if (repeat) {
      // A new repeat rule: Todoist works out the next date from its words.
      update.due = { string: repeat, ...(t.due?.lang ? { lang: t.due.lang } : {}) };
    } else {
      // Stops repeating: it keeps the date (and time) the form shows, once.
      const due = form.date ? onceDue(form) : null;
      update.due = due;
      patch.due = due;
    }
  } else if (whenChanged) {
    if (!form.date) {
      // A repeating task always has a date; only a one-off can lose its own.
      if (t.due && !t.due.is_recurring) { update.due = null; patch.due = null; }
    } else {
      const due = dueFor(t, form.time ? floatingDate(at(form.date, form.time)) : form.date);
      update.due = due;
      patch.due = due;
    }
  }

  const minutes = Math.max(0, Math.round(form.minutes));
  if (minutes !== was.minutes) {
    const duration: Duration | null = minutes ? { amount: minutes, unit: "minute" } : null;
    update.duration = duration;
    patch.duration = duration;
  }
  const moveTo = form.projectId && form.projectId !== t.project_id ? form.projectId : null;
  if (moveTo) patch.project_id = moveTo;
  return { update: Object.keys(update).length ? update : null, moveTo, patch };
}

function at(date: string, time: string): Date {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const d = new Date(`${date}T00:00:00`);
  d.setHours(h, m, 0, 0);
  return d;
}
const onceDue = (form: TaskForm): Due => ({ date: form.time ? floatingDate(at(form.date, form.time)) : form.date });

/** Labels Praxis puts on tasks for its own bookkeeping. The list doesn't show them: they say nothing you don't see already. */
export function ownLabel(label: string): boolean {
  const l = label.toLowerCase();
  return l === "habit" || l === "milestone" || l === "someday" || l === "dropped" || l.startsWith("ctx-");
}
export const shownLabels = (labels: string[] | undefined): string[] => (labels ?? []).filter((l) => !ownLabel(l));

/** Lengths the editor offers in one tap, in minutes. */
export const LENGTHS = [15, 30, 45, 60, 90, 120] as const;
