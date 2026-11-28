// 5.5 contexts and notes mirrored to Todoist, for the phone.
import test from "node:test";
import assert from "node:assert/strict";
import { labelsToAdd, resumeComment } from "../src/domain/mirror";
import { contextOf } from "../src/domain/contexts";
import type { Task } from "../src/lib/types";

const t = (id: string, content: string, labels: string[] = [], project_id = "inbox") => ({ id, content, labels, project_id, priority: 1 } as unknown as Task);

test("mirror: tasks without a @ctx- label get one; the label then decides the context", () => {
  const tasks = [t("a", "Pay xfinity bill"), t("b", "Row 30 min", [], "rowing"), t("c", "Sketch", ["ctx-creative"])];
  const add = labelsToAdd(tasks, (id) => (id === "rowing" ? "Rowing Program" : "Inbox"));
  assert.deepEqual(add.map((a) => [a.task.id, a.label]), [["a", "ctx-money"], ["b", "ctx-body"]]);
  assert.equal(contextOf(t("d", "Pay xfinity bill", ["ctx-home"])), "home", "changing the label in Todoist moves it in Praxis");
  assert.match(resumeComment("  draft the intro "), /^Where I left off \(from Praxis\): draft the intro$/);
});
