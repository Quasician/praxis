// The list of recent changes: what each is called, what can be taken back from it, and in what order.
import test from "node:test";
import assert from "node:assert/strict";
import { itemFor, type Change, type ChangeKind, type LiveTask, type Move } from "../src/domain/changes";
import { recentChanges, saidOf } from "../src/domain/recent";
import type { WaitingChange } from "../src/domain/waiting";

const now = new Date("2026-12-30T15:00:00"), at = (h: number, day = 30) => new Date(2026, 11, day, h).toISOString();
const task = (id: string, o: Partial<LiveTask> = {}): LiveTask => ({ id, content: `Task ${id}`, project_id: "p", priority: 1, due: { date: "2026-12-30" }, duration: null, labels: [], ...o }) as LiveTask;
const change = (what: ChangeKind, moves: [LiveTask, Partial<Move>][], o: Partial<Change> = {}): Change => ({ id: what, at: at(9), what, items: moves.map(([t, m]) => itemFor(t, { id: t.id, ...m })), ...o });
const said = (what: ChangeKind, t: Partial<LiveTask>, m: Partial<Move>) => saidOf(change(what, [[task("a", t), m]]), now);

test("recent: a change says what it did, and where a single task went", () => {
  assert.equal(said("move", {}, { due: { date: "2026-12-31" } }), "Moved to tomorrow");
  assert.equal(said("move", {}, { due: { date: "2027-01-02" } }), "Moved to Sat, Jan 2");
  assert.equal(said("time", {}, { due: { date: "2026-12-30T16:00:00" } }).replace(/\s/g, " "), "Moved to today at 4:00 PM");
  assert.equal(said("time", { due: { date: "2026-12-30T16:00:00" } }, { due: { date: "2026-12-30" } }), "Time taken off");
  assert.equal(said("time", { due: { date: "2026-12-30T16:00:00" } }, { due: { date: "2026-12-29" } }), "Moved to yesterday");
  assert.equal(said("move", {}, { due: null }), "Date taken off");
  assert.equal(said("spread", {}, { due: { date: "2026-12-31" } }), "Moved off a full day, to tomorrow");
  assert.equal(said("edit", {}, { due: { date: "2026-12-31" } }), "Edited, to tomorrow");
  assert.equal(said("edit", {}, { due: null }), "Edited");
  assert.equal(said("edit", {}, { content: "New" }), "Edited");
  assert.equal(said("project", {}, { due: null }), "Project set down");
  assert.equal(said("done", {}, { close: true }), "Finished");
  assert.equal(said("repeat", {}, { due: { date: "2027-01-01", string: "every friday", is_recurring: true } }), "Repeats every friday");
  assert.equal(said("repeat", { due: null }, { due: { string: "every friday" } }), "Repeat changed");
  assert.equal(said("move", { due: null }, { due: { date: "2026-12-31" } }), "Moved to tomorrow");
  assert.equal(said("time", { due: { date: "2026-12-30T16:00:00" } }, { due: { date: "2026-12-30T17:00:00" } }).replace(/\s/g, " "), "Moved to today at 5:00 PM");
  assert.deepEqual((["plan", "week", "routine"] as const).map((w) => said(w, {}, { due: { date: "2026-12-31" } })), Array(3).fill("Moved to tomorrow"));
  const step = { id: "n", name: "Step", parent: null, state: null };
  assert.equal(saidOf(change("time", [[task("a"), { due: { date: "2026-12-31" } }]], { added: [step] }), now), "Moved");
  assert.equal(saidOf(change("repeat", []), now), "Repeat changed");
  const two: [LiveTask, Partial<Move>][] = [[task("a"), { due: { date: "2026-12-31" } }], [task("b"), { due: { date: "2027-01-01" } }]];
  assert.deepEqual((["move", "plan", "week", "catchup", "sick", "routine"] as const).map((w) => saidOf(change(w, two), now)), ["Moved", "Planned", "Planned for the week", "Caught up", "Moved for a sick day", "Moved"]);
  assert.deepEqual((["skip", "drop", "someday", "breakdown", "backlog", "dump"] as const).map((w) => saidOf(change(w, two), now)), ["Skipped", "Dropped", "Parked in Someday", "Broken into steps", "Backlog cleaned up", "From a brain dump"]);
  assert.deepEqual([saidOf(change("add", []), now), saidOf(change("add", two), now)], ["Added", "Changed"]);
});

test("recent: newest first, with two names and a count; what Praxis keeps in step by itself isn't listed", () => {
  const many = ["a", "b", "c"].map((id): [LiveTask, Partial<Move>] => [task(id), { due: { date: "2026-12-31" } }]);
  const added = change("add", [], { at: at(11), added: [{ id: "n1", name: "New", parent: null, state: null }] });
  const list = recentChanges([change("week", many), added, change("star", many), change("label", many), change("move", [])], [], now);
  assert.deepEqual(list.map((r) => [r.what, r.names, r.count, r.ids, r.undo]), [["add", ["New"], 1, ["n1"], true], ["week", ["Task a", "Task b"], 3, ["a", "b", "c"], true]]);
  assert.ok(list.every((r) => !r.waiting && !r.undone && !("habit" in r)));
});

test("recent: a habit is undone through its own tick, today only; one its workout finished isn't offered", () => {
  const done = (id: string, when: string): Change => ({ ...change("done", [[task("h"), { close: true }]]), id, at: when });
  const list = recentChanges([done("tick 1", at(9)), done("tick 2", at(9, 29)), done("habit h", at(8)), done("book x", at(7))], [], now);
  assert.deepEqual(list.map((r) => [r.id, r.undo, r.habit]), [["tick 1", true, "h"], ["habit h", false, undefined], ["book x", true, undefined], ["tick 2", false, undefined]]);
});

test("recent: undone ones say so, also while the undo waits; what waits for Todoist is listed once", () => {
  const held = (id: string): WaitingChange => ({ key: id, at: at(12), ids: ["a"], names: ["Task a"], change: { id, what: "move" } });
  const undo: WaitingChange = { key: "undo week", at: at(13), ids: ["a"], names: [], undo: "week" };
  const t: [LiveTask, Partial<Move>][] = [[task("a"), { due: { date: "2026-12-31" } }]];
  const list = recentChanges([change("week", t), change("plan", t, { undone: at(10), at: at(8) }), { ...change("sick", t), id: "lost", at: at(7) }], [held("m"), undo, held("lost")], now);
  assert.deepEqual(list.map((r) => [r.id, r.undone, r.undo, r.waiting]), [["m", false, true, true], ["week", true, false, false], ["plan", true, false, false], ["lost", false, true, true]]);
  assert.deepEqual([list[0]?.said, list[0]?.names, list[0]?.ids], ["Moved", ["Task a"], ["a"]]);
});
