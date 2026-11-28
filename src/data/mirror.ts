// 5.5 Mirrors contexts (as labels) and where-you-left-off notes (as comments) into Todoist, for the phone.
import { useEffect } from "react";
import { itemUpdate, syncOrThrow, uuid } from "../lib/api";
import { labelsToAdd, resumeComment } from "../domain/mirror";
import { queryClient, qk } from "./queries";
import { reconcileSoon } from "./actions";
import { useData } from "./useData";
import type { Config } from "../lib/types";

const on = () => queryClient.getQueryData<Config>(qk.config)?.planner?.phoneMirror !== false;
const tried = new Set<string>();

/** Once per task per run: give today's tasks their @ctx- label. */
export function useMirrorContexts() {
  const { today, projects, config } = useData();
  const enabled = !!config && config.planner?.phoneMirror !== false;
  useEffect(() => {
    if (!enabled || !today.length) return;
    const add = labelsToAdd(today.filter((t) => !tried.has(t.id)), (id) => projects.get(id)?.name || "");
    if (!add.length) return;
    add.forEach((a) => tried.add(a.task.id));
    void syncOrThrow(add.map((a) => itemUpdate({ id: a.task.id, labels: [...(a.task.labels || []), a.label] })))
      .then(() => reconcileSoon()).catch(() => undefined);
  }, [enabled, today, projects]);
}

/** A where-you-left-off note, added to the task as a comment too. */
export function mirrorResume(taskId: string, text: string) {
  if (!on() || !text.trim()) return;
  void syncOrThrow([{ type: "note_add", uuid: uuid(), temp_id: uuid(), args: { item_id: taskId, content: resumeComment(text) } }]).catch(() => undefined);
}
