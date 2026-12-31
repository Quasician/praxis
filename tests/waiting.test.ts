// Undoing a change puts a repeat back whole, and changes that waited for Todoist say what became of them.
import test from "node:test";
import assert from "node:assert/strict";
import type { LiveTask } from "../src/domain/changes";
import { changedElsewhere, oldWaiting, sentNote } from "../src/domain/waiting";
import { dueBack } from "../src/lib/tasks";

test("undo: a repeating task gets its date and its repeat back", () => {
  assert.deepEqual(dueBack({ date: "2026-12-30", string: "every wed", is_recurring: true, lang: "en" }), { date: "2026-12-30", string: "every wed", is_recurring: true, lang: "en" });
  assert.deepEqual(dueBack({ date: "2026-12-30T09:00:00", is_recurring: true }), { date: "2026-12-30T09:00:00", is_recurring: true });
});

test("undo: a one-off gets only its date back, and an undated task stays undated", () => {
  assert.deepEqual(dueBack({ date: "2026-12-30", string: "30 Dec", is_recurring: false, lang: "en" }), { date: "2026-12-30" });
  assert.equal(dueBack(null), null);
  assert.equal(dueBack(undefined), null);
});

test("waiting changes: a task changed in Todoist meanwhile keeps Todoist's version, unless Praxis made that version itself", () => {
  const now = { id: "a", updated_at: "v2" } as LiveTask;
  assert.equal(changedElsewhere({ id: "a", seen: "v1" }, now, undefined), true);
  assert.equal(changedElsewhere({ id: "a", seen: "v2" }, now, undefined), false);
  assert.equal(changedElsewhere({ id: "a", seen: "v1" }, now, "v2"), false);
  assert.equal(changedElsewhere({ id: "a" }, now, undefined), false);
  assert.equal(changedElsewhere({ id: "a", seen: "v1" }, undefined, undefined), false);
});

test("waiting changes: the note counts only what was sent and names what wasn't saved", () => {
  const note = (sent: number, skipped: string[], refused: string[]) => sentNote({ sent, skipped, refused });
  assert.equal(note(1, [], []), "Todoist is back: sent 1 change that was waiting.");
  assert.equal(note(2, [], []), "Todoist is back: sent 2 changes that were waiting.");
  assert.equal(note(0, [], ["Call the bank"]), "Todoist is back. Todoist refused the change to “Call the bank”, so it wasn't saved.");
  assert.equal(note(3, ["A"], ["B", "C", "D"]), "Todoist is back. Sent 3 changes. Kept Todoist's version of “A”, changed there while it was down. Todoist refused the change to “B”, “C” and 1 more, so it wasn't saved.");
});

test("waiting changes: the list an older Praxis kept in the window is carried over whole", () => {
  let n = 0;
  const cmd = (type: string, args: Record<string, unknown>) => ({ type, uuid: "u", args });
  const old = [
    { kind: "sync", commands: [cmd("item_update", { id: "a", labels: ["dropped"] }), cmd("item_move", { id: "a", project_id: "p" }), cmd("item_close", { id: "a" }), cmd("item_add", { content: "New", project_id: "p" })], base: { a: "v1" } },
    { kind: "close", taskId: "b", base: { b: null } }, { kind: "quick", text: "Buy milk tomorrow" },
    { kind: "change", change: { id: "c1", what: "week", moves: [{ id: "c", due: null }] }, base: { c: "v3" } }, { kind: "undo", change: { id: "c0" } },
    { kind: "reopen", taskId: "z" }, null, { kind: "sync", commands: [] },
  ];
  assert.deepEqual(oldWaiting(old, () => `n${++n}`), [
    { change: { id: "n2", what: "edit", moves: [{ id: "a", labels: ["dropped"], project_id: "p", close: true, seen: "v1" }], adds: [{ content: "New", project_id: "p", key: "n1" }] } },
    { change: { id: "n3", what: "done", moves: [{ id: "b", close: true }] } }, { change: { id: "n4", what: "add", quick: { text: "Buy milk tomorrow" } } },
    { change: { id: "c1", what: "week", moves: [{ id: "c", due: null, seen: "v3" }] } }, { undo: "c0" },
  ]);
  assert.deepEqual(oldWaiting("junk", () => "x"), []);
});
