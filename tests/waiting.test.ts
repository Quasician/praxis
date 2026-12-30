// Undoing a change puts a repeat back whole, and changes that waited for Todoist say what became of them.
import test from "node:test";
import assert from "node:assert/strict";
import { refusedIds, sentNote } from "../src/domain/waiting";
import { dueBack } from "../src/lib/tasks";
import type { SyncCommand } from "../src/lib/types";

const cmd = (uuid: string, id: string): SyncCommand => ({ type: "item_update", uuid, args: { id } });

test("undo: a repeating task gets its date and its repeat back", () => {
  assert.deepEqual(dueBack({ date: "2026-12-30", string: "every wed", is_recurring: true, lang: "en" }), { date: "2026-12-30", string: "every wed", is_recurring: true, lang: "en" });
  assert.deepEqual(dueBack({ date: "2026-12-30T09:00:00", is_recurring: true }), { date: "2026-12-30T09:00:00", is_recurring: true });
});

test("undo: a one-off gets only its date back, and an undated task stays undated", () => {
  assert.deepEqual(dueBack({ date: "2026-12-30", string: "30 Dec", is_recurring: false, lang: "en" }), { date: "2026-12-30" });
  assert.equal(dueBack(null), null);
  assert.equal(dueBack(undefined), null);
});

test("waiting changes: what Todoist didn't accept is refused, each task once", () => {
  const cs = [cmd("1", "a"), cmd("2", "b"), cmd("3", "b"), cmd("4", "c")];
  assert.deepEqual(refusedIds(cs, { 1: "ok", 2: { error: "Item not found" }, 3: { error: "Item not found" } }), ["b", "c"]);
  assert.deepEqual(refusedIds(cs, { 1: "ok", 2: "ok", 3: "ok", 4: "ok" }), []);
  assert.deepEqual(refusedIds([cmd("1", "a")], undefined), ["a"]);
});

test("waiting changes: the note counts only what was sent and names what wasn't saved", () => {
  assert.equal(sentNote(1, [], []), "Todoist is back: sent 1 change that was waiting.");
  assert.equal(sentNote(2, [], []), "Todoist is back: sent 2 changes that were waiting.");
  assert.equal(sentNote(0, [], ["Call the bank"]), "Todoist is back. Todoist refused the change to “Call the bank”, so it wasn't saved.");
  assert.equal(sentNote(3, ["A"], ["B", "C", "D"]), "Todoist is back. Sent 3 changes. Kept Todoist's version of “A”, changed there while it was down. Todoist refused the change to “B”, “C” and 1 more, so it wasn't saved.");
});
