// Editing a task where it is: the form, and only what changed goes to Todoist.
import test from "node:test";
import assert from "node:assert/strict";
import { editOf, formOf, ownLabel, shownLabels } from "../src/domain/taskEdit";
import type { Task } from "../src/lib/types";

const task = (over: Partial<Task> = {}): Task => ({ id: "1", content: "Write the report", project_id: "p1", priority: 1, due: null, ...over });

test("taskEdit: the form shows the task as it is", () => {
  const f = formOf(task({ description: "draft first", priority: 3, due: { date: "2026-12-07T14:30:00" }, duration: { amount: 45, unit: "minute" } }));
  assert.deepEqual(f, { content: "Write the report", description: "draft first", date: "2026-12-07", time: "14:30", minutes: 45, priority: 3, projectId: "p1", repeat: "" });
  assert.equal(formOf(task({ due: { date: "2026-12-07", string: "every monday", is_recurring: true } })).repeat, "every monday");
  assert.equal(formOf(task({ duration: { amount: 1, unit: "day" } })).minutes, 1440);
});

test("taskEdit: an untouched form sends nothing", () => {
  const t = task({ due: { date: "2026-12-07T09:00:00", string: "every day at 9", is_recurring: true }, duration: { amount: 30, unit: "minute" }, description: "x" });
  assert.deepEqual(editOf(t, formOf(t)), { update: null, moveTo: null, patch: {} });
});

test("taskEdit: only the changed fields are sent; a blank name is never sent", () => {
  const t = task();
  assert.deepEqual(editOf(t, { ...formOf(t), content: "  Write it  ", priority: 4 }).update, { content: "Write it", priority: 4 });
  assert.equal(editOf(t, { ...formOf(t), content: "   " }).update, null);
  assert.deepEqual(editOf(t, { ...formOf(t), description: "notes" }).update, { description: "notes" });
});

test("taskEdit: a date, a time, no date", () => {
  const t = task({ due: { date: "2026-12-07" } });
  assert.deepEqual(editOf(t, { ...formOf(t), date: "2026-12-09" }).update, { due: { date: "2026-12-09" } });
  assert.deepEqual(editOf(t, { ...formOf(t), time: "16:00" }).update, { due: { date: "2026-12-07T16:00:00" } });
  assert.deepEqual(editOf(t, { ...formOf(t), date: "", time: "" }).update, { due: null });
  const none = task();
  assert.deepEqual(editOf(none, { ...formOf(none), date: "2026-12-08" }).patch, { due: { date: "2026-12-08" } });
});

test("taskEdit: a repeating task keeps its repeat when moved, and can't lose its date", () => {
  const t = task({ due: { date: "2026-12-07", string: "every monday", is_recurring: true, lang: "en" } });
  assert.deepEqual(editOf(t, { ...formOf(t), date: "2026-12-08" }).update, { due: { date: "2026-12-08", string: "every monday", is_recurring: true, lang: "en" } });
  assert.equal(editOf(t, { ...formOf(t), date: "" }).update, null);
});

test("taskEdit: a new repeat goes as Todoist's words; clearing it keeps the date once", () => {
  const t = task({ due: { date: "2026-12-07" } });
  assert.deepEqual(editOf(t, { ...formOf(t), repeat: "every weekday" }).update, { due: { string: "every weekday" } });
  const r = task({ due: { date: "2026-12-07T08:00:00", string: "every day at 8", is_recurring: true } });
  assert.deepEqual(editOf(r, { ...formOf(r), repeat: "" }).update, { due: { date: "2026-12-07T08:00:00" } });
});

test("taskEdit: length and project", () => {
  const t = task({ duration: { amount: 30, unit: "minute" } });
  assert.deepEqual(editOf(t, { ...formOf(t), minutes: 60 }).update, { duration: { amount: 60, unit: "minute" } });
  assert.deepEqual(editOf(t, { ...formOf(t), minutes: 0 }).update, { duration: null });
  const moved = editOf(t, { ...formOf(t), projectId: "p2" });
  assert.equal(moved.update, null);
  assert.equal(moved.moveTo, "p2");
  assert.deepEqual(moved.patch, { project_id: "p2" });
});

test("taskEdit: Praxis's own labels are hidden from the list, yours are shown", () => {
  assert.ok(ownLabel("habit") && ownLabel("ctx-home") && ownLabel("Someday") && ownLabel("milestone") && ownLabel("dropped"));
  assert.deepEqual(shownLabels(["habit", "ctx-money", "deep", "errands"]), ["deep", "errands"]);
  assert.deepEqual(shownLabels(undefined), []);
});

test("taskEdit: a bare task's form is empty, and clearing what isn't there sends nothing", () => {
  const t = task();
  const f = formOf(t);
  assert.equal(f.description, ""); assert.equal(f.date, ""); assert.equal(f.time, ""); assert.equal(f.repeat, "");
  assert.equal(editOf(t, { ...f, time: "10:00" }).update, null);
  assert.equal(formOf(task({ due: { date: "2026-12-07", is_recurring: true } })).repeat, "");
});

test("taskEdit: a new repeat keeps the task's language", () => {
  const t = task({ due: { date: "2026-12-07", lang: "de" } });
  assert.deepEqual(editOf(t, { ...formOf(t), repeat: "jeden montag" }).update, { due: { string: "jeden montag", lang: "de" } });
});

test("taskEdit: a task with no date can start repeating", () => {
  const t = task();
  assert.deepEqual(editOf(t, { ...formOf(t), repeat: "every sunday" }).update, { due: { string: "every sunday" } });
});
