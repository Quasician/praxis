// 5.5 For your phone: Todoist shows what Praxis knows. Each of today's tasks gets its context as a label (@ctx-money,
// @ctx-body…), so a Todoist filter on the phone groups the day the way Praxis does; and a note on where you left off is
// also added to the task as a comment. Praxis already reads @ctx- labels first, so changing one in Todoist moves the
// task to that context in Praxis too. Pure.
import { contextOf, type Ctx } from "./contexts";
import type { Task } from "../lib/types";

export const ctxLabel = (c: Ctx) => `ctx-${c}`;

/** Today's tasks that have no @ctx- label yet, with the label to add. */
export function labelsToAdd(tasks: Task[], projectName: (id: string) => string): { task: Task; label: string }[] {
  return tasks.filter((t) => !(t.labels || []).some((l) => /^ctx-/i.test(l)))
    .map((task) => ({ task, label: ctxLabel(contextOf(task, projectName(task.project_id))) }));
}

export const resumeComment = (text: string) => `Where I left off (from Praxis): ${text.trim().slice(0, 280)}`;
