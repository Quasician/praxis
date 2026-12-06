// catching up after falling behind: a missed repeat waits for its next turn, training is never doubled up, a rare
// repeat stays on today, one-offs are spread.
import test from "node:test";
import assert from "node:assert/strict";
import { catchUpMoves, catchUpPlan, isTraining, nextTurn } from "../src/domain/catchup";
import type { Due, Task } from "../src/lib/types";

// Sunday Dec 6 2026, 9:20 AM (tests run in Los Angeles time).
const NOW = new Date(2026, 11, 6, 9, 20);
const rep = (date: string, string: string): Due => ({ date, string, is_recurring: true, lang: "en" });
const task = (id: string, content: string, due: Due, labels: string[] = []): Task =>
  ({ id, content, description: "", project_id: "p", priority: 1, labels, due, duration: { amount: 30, unit: "minute" } } as Task);
const turn = (date: string, string: string) => nextTurn(rep(date, string), NOW)?.date ?? null;

test("a daily repeat missed for days comes round again today, once", () => {
  assert.equal(turn("2026-12-02", "every day"), "2026-12-06");
  assert.equal(turn("2026-12-03T22:15:00", "every day at 10:15pm"), "2026-12-06T22:15:00");
  assert.equal(turn("2026-12-02", "every 4 days"), "2026-12-06");
  assert.equal(turn("2026-12-01", "every 2 days"), "2026-12-07", "Dec 3 and Dec 5 were its turns; the next is tomorrow");
});

test("a turn earlier today whose time has gone is missed too: no 'how did it go?' for a 6:30 AM row at 9", () => {
  assert.equal(turn("2026-12-05T06:30:00", "every day at 6:30am"), "2026-12-07T06:30:00");
  assert.equal(turn("2026-12-05T18:00:00", "every day at 6pm"), "2026-12-06T18:00:00");
});

test("the time of a turn counts to the minute; a repeat not marked repeating, or due today, isn't missed", () => {
  assert.equal(turn("2026-12-05T09:20:00", "every day at 9:20am"), "2026-12-07T09:20:00", "9:20 at 9:20 has gone");
  assert.equal(turn("2026-12-05T09:21:00", "every day at 9:21am"), "2026-12-06T09:21:00");
  assert.equal(turn("2026-12-05T08:59:00", "every day at 8:59am"), "2026-12-07T08:59:00");
  assert.equal(nextTurn({ date: "2026-12-02", string: "every day" }, NOW), null, "not repeating");
  assert.equal(turn("2026-12-06T18:00:00", "every day at 6pm"), "2026-12-07T18:00:00", "after today's own turn, tomorrow's");
});

test("weekly and set-weekday repeats wait for their own next day, at their usual time", () => {
  assert.equal(turn("2026-12-01T06:30:00", "every tuesday at 6:30am"), "2026-12-08T06:30:00");
  assert.equal(turn("2026-12-02T15:05:00", "every wednesday at 3:05pm"), "2026-12-09T15:05:00");
  assert.equal(turn("2026-12-02T19:30:00", "every wed, sat at 7:30pm"), "2026-12-09T19:30:00");
  assert.equal(turn("2026-11-29", "every week"), "2026-12-06");
  assert.equal(turn("2026-12-05T10:00:00", "every sunday at 10am"), "2026-12-06T10:00:00", "today's own turn, still ahead");
  assert.deepEqual(nextTurn(rep("2026-12-01T06:30:00", "every tuesday at 6:30am"), NOW),
    { date: "2026-12-08T06:30:00", string: "every tuesday at 6:30am", is_recurring: true, lang: "en" }, "the rule is kept");
});

test("a repeat that comes round rarely, or reads oddly, has no next turn (it stays to do)", () => {
  assert.equal(turn("2026-12-02", "every month"), null);
  assert.equal(turn("2026-12-01T20:05:00", "every 3 weeks"), null);
  assert.equal(turn("2026-12-02", "every first sunday"), null);
  assert.equal(nextTurn({ date: "2026-12-02" }, NOW), null, "not repeating");
});

test("the plan: often-missed repeats wait, training is marked, rare ones and bills stay on today, one-offs spread", () => {
  const tasks = [
    task("walk", "Daily walk", rep("2026-12-02", "every day"), ["habit"]),
    task("row", "Rowing: Zone 2", rep("2026-12-01T06:30:00", "every tuesday at 6:30am"), ["habit"]),
    task("lift", "Lifting: Lower B", rep("2026-12-04T16:30:00", "every friday at 4:30pm"), ["habit"]),
    task("filter", "Vacuum the air filter", rep("2026-12-01T20:05:00", "every 3 weeks")),
    task("bill", "Pay the phone bill", rep("2026-12-05", "every week")),
    task("shoes", "Clean shoes", { date: "2026-12-04T16:15:00" }),
    task("cook", "Cook: dinner one", { date: "2026-12-05" }, ["cook-day"]),
    task("later", "Someday thing", { date: "2026-12-01" }, ["someday"]),
    task("today", "Swap towels", rep("2026-12-06T17:40:00", "every week")),
    task("now", "Post a letter", { date: "2026-12-06" }),
    { ...task("done", "Ticked", { date: "2026-12-01" }), checked: true },
  ];
  const p = catchUpPlan(tasks, NOW);
  assert.deepEqual(p.wait.map((w) => [w.task.id, w.to.date, w.training]), [
    ["walk", "2026-12-06", false], ["row", "2026-12-08T06:30:00", true], ["lift", "2026-12-11T16:30:00", true]]);
  assert.deepEqual(p.today.map((t) => t.id), ["filter", "bill"]);
  assert.deepEqual(p.oneOff.map((t) => t.id), ["shoes"]);
});

test("training: a @habit named '<sport>: <session>', or labelled @training", () => {
  assert.equal(isTraining({ content: "  Long ride : hills", labels: ["habit"] }), false, "the sport comes first");
  assert.equal(isTraining({ content: " Rowing : hills", labels: ["habit"] }), true);
  assert.equal(isTraining({ content: "Rowing", labels: ["habit"] }), false, "no session named");
  assert.equal(isTraining({ content: ": Lifting", labels: ["habit"] }), false);
  assert.equal(isTraining({ content: "Morning: lifting", labels: ["habit"] }), false);
  assert.equal(isTraining({ content: "Lifting: Upper A", labels: [] }), false, "not a habit");
  assert.equal(isTraining({ content: "Lifting: Upper A", labels: ["habit"] }), true);
  assert.equal(isTraining({ content: "Rowing: HIIT", labels: ["habit", "deep"] }), true);
  assert.equal(isTraining({ content: "Rowing: easy flush", labels: ["light"] }), false, "not a habit");
  assert.equal(isTraining({ content: "Weekly reading: articles", labels: ["habit"] }), false);
  assert.equal(isTraining({ content: "Long ride", labels: ["training"] }), true);
});

test("nothing is doubled up: every missed session lands on a day of its own rhythm, never two of one on a day", () => {
  const sessions = [
    task("ua", "Lifting: Upper A", rep("2026-11-30T16:30:00", "every monday at 4:30pm"), ["habit"]),
    task("la", "Lifting: Lower A", rep("2026-12-01T16:30:00", "every tuesday at 4:30pm"), ["habit"]),
    task("ub", "Lifting: Upper B", rep("2026-12-03T16:30:00", "every thursday at 4:30pm"), ["habit"]),
    task("lb", "Lifting: Lower B", rep("2026-12-04T16:30:00", "every friday at 4:30pm"), ["habit"]),
  ];
  const p = catchUpPlan(sessions, NOW);
  const days = p.wait.map((w) => w.to.date.slice(0, 10));
  assert.deepEqual(days, ["2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11"], "the split keeps its own days next week");
  assert.equal(new Set(days).size, days.length, "one session a day");
  assert.ok(days.every((d) => d !== "2026-12-12" && d !== "2026-12-13"), "the weekend isn't stacked");
});

test("on the days the clocks change, a turn's time is read on the clock, not counted from midnight", () => {
  // Clocks go forward at 2 AM on Mar 8 2026: at 7:00 the 6:30 turn has gone (counting from midnight said 7:30).
  assert.equal(nextTurn(rep("2026-03-07T06:30:00", "every day at 6:30am"), new Date(2026, 2, 8, 7, 0))?.date, "2026-03-09T06:30:00");
  // Clocks go back at 2 AM on Nov 1 2026: at 6:00 the 6:30 turn is still ahead (counting from midnight said 5:30).
  assert.equal(nextTurn(rep("2026-10-31T06:30:00", "every day at 6:30am"), new Date(2026, 10, 1, 6, 0))?.date, "2026-11-01T06:30:00");
});

test("the moves: a waiting repeat to its next turn, a rare one to today, a one-off to where it was spread", () => {
  const walk = task("walk", "Daily walk", rep("2026-12-02", "every day"), ["habit"]);
  const row = task("row", "Rowing: Zone 2", rep("2026-12-01T06:30:00", "every tuesday at 6:30am"), ["habit"]);
  const filter = task("filter", "Vacuum the air filter", rep("2026-12-01T20:05:00", "every 3 weeks"));
  const shoes = task("shoes", "Clean shoes", { date: "2026-12-04T16:15:00" });
  const p = catchUpPlan([walk, row, filter, shoes], NOW);
  const moves = catchUpMoves(p, "2026-12-06", [[shoes, "2026-12-08"]]);
  assert.deepEqual(moves.map((m) => [m.id, m.kind, m.to?.date]), [
    ["walk", "missed", "2026-12-06"], ["row", "training", "2026-12-08T06:30:00"], ["filter", "today", "2026-12-06"], ["shoes", "spread", "2026-12-08"]]);
  assert.deepEqual(moves.map((m) => m.from), [walk.due, row.due, filter.due, shoes.due], "where each was, for the undo");
  assert.equal(new Set(moves.map((m) => m.id)).size, moves.length, "none moves twice");
  assert.deepEqual(moves.find((m) => m.id === "filter")?.to, { date: "2026-12-06", string: "every 3 weeks", is_recurring: true, lang: "en" });
});
