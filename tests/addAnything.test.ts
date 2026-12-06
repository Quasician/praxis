// 6.15 One "+" for everything: what you type, read as the thing you meant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeAdd, habitTaskText, readAdd, type ReadOptions } from "../src/domain/addAnything";

const opts: ReadOptions = { now: new Date(2026, 11, 6, 12, 30), units: "lb", log: true };
const read = (s: string, o: Partial<ReadOptions> = {}) => readAdd(s, { ...opts, ...o });

test("anything plain is a task, with Todoist's own words for when left in", () => {
  assert.deepEqual(read("call bank 3pm"), { kind: "task", text: "call bank 3pm" });
  assert.deepEqual(read("  return   boots friday "), { kind: "task", text: "return boots friday" });
  assert.deepEqual(read("finish report"), { kind: "task", text: "finish report" });
  assert.equal(read(""), null);
  assert.equal(read("   \n  "), null);
});

test("a meal: its slot, what it was, and the calories and protein when given", () => {
  assert.deepEqual(read("lunch salad 600"), { kind: "meal", slot: "lunch", description: "salad", kcal: 600 });
  assert.deepEqual(read("Breakfast: oats with berries, 350 kcal, 20g protein"), { kind: "meal", slot: "breakfast", description: "oats with berries", kcal: 350, proteinG: 20 });
  assert.deepEqual(read("dinner chicken and rice"), { kind: "meal", slot: "dinner", description: "chicken and rice" });
  assert.deepEqual(read("supper soup 400 cal"), { kind: "meal", slot: "dinner", description: "soup", kcal: 400 });
  assert.deepEqual(read("snack protein 30g apple"), { kind: "meal", slot: "snack", description: "apple", proteinG: 30 });
  // "ate" is the meal the time of day is.
  assert.deepEqual(read("ate a burrito"), { kind: "meal", slot: "lunch", description: "a burrito" });
  assert.deepEqual(read("ate a burrito", { now: new Date(2026, 11, 6, 8) }), { kind: "meal", slot: "breakfast", description: "a burrito" });
  assert.deepEqual(read("lunch 600"), { kind: "meal", slot: "lunch", description: "lunch", kcal: 600 });
});

test("plans for a meal are tasks, not meals eaten", () => {
  assert.equal(read("dinner with Sam")?.kind, "task");
  assert.equal(read("lunch at Nopa")?.kind, "task");
  assert.equal(read("lunch with mom friday")?.kind, "task");
  assert.equal(read("dinner tomorrow pasta")?.kind, "task");
  assert.equal(read("lunch")?.kind, "task");
  assert.equal(read("dinner reservation")?.kind, "task");
  // A number past what a meal could be is left in the words.
  assert.deepEqual(read("lunch salad 9000"), { kind: "meal", slot: "lunch", description: "salad 9000" });
});

test("a weigh-in, in your units unless you say otherwise, and only in a believable range", () => {
  assert.deepEqual(read("weighed 181.4"), { kind: "weight", value: 181.4, unit: "lb" });
  assert.deepEqual(read("weighed in at 181,4"), { kind: "weight", value: 181.4, unit: "lb" });
  assert.deepEqual(read("weight: 82.3 kg"), { kind: "weight", value: 82.3, unit: "kg" });
  assert.deepEqual(read("181.4 lbs"), { kind: "weight", value: 181.4, unit: "lb" });
  assert.deepEqual(read("weigh 82", { units: "kg" }), { kind: "weight", value: 82, unit: "kg" });
  assert.equal(read("weighed 12")?.kind, "task");
  assert.equal(read("weight 400 kg")?.kind, "task");
  assert.equal(read("181.4")?.kind, "task");
  assert.equal(read("weigh the parcel")?.kind, "task");
});

test("a session: the kind from the word, the length however it's written, and the rest as a note", () => {
  assert.deepEqual(read("ran 30 min"), { kind: "session", activity: "run", minutes: 30 });
  assert.deepEqual(read("lift 45"), { kind: "session", activity: "lift", minutes: 45 });
  assert.deepEqual(read("lifted for an hour, legs"), { kind: "session", activity: "lift", minutes: 60, note: "legs" });
  assert.deepEqual(read("rowed 1h 5m"), { kind: "session", activity: "row", minutes: 65 });
  assert.deepEqual(read("walk 1:10 with Sam"), { kind: "session", activity: "walk", minutes: 70, note: "with Sam" });
  assert.deepEqual(read("45 min run"), { kind: "session", activity: "run", minutes: 45 });
  assert.deepEqual(read("1.5h hike up the hill"), { kind: "session", activity: "hike", minutes: 90, note: "up the hill" });
  assert.deepEqual(read("yoga 20 minutes"), { kind: "session", activity: "stretch", minutes: 20 });
  assert.deepEqual(read("ran 5k in 32 min"), { kind: "session", activity: "run", minutes: 32, note: "5k" });
  assert.deepEqual(read("swam 40 min today"), { kind: "session", activity: "other", minutes: 40, note: "today" });
});

test("a session in the future, or without a length, is a task", () => {
  assert.equal(read("run 30 min tomorrow")?.kind, "task");
  assert.equal(read("gym 45 at 6pm")?.kind, "task");
  assert.equal(read("run 5k")?.kind, "task");
  assert.equal(read("walk the dog")?.kind, "task");
  assert.equal(read("run errands")?.kind, "task");
  assert.equal(read("ran 900 min")?.kind, "task");
});

test("projects, habits, notes and brain dumps by their word", () => {
  assert.deepEqual(read("project: learn guitar"), { kind: "project", goal: "learn guitar" });
  assert.deepEqual(read("New project Kitchen remodel"), { kind: "project", goal: "Kitchen remodel" });
  assert.deepEqual(read("goal: run a half marathon"), { kind: "project", goal: "run a half marathon" });
  assert.equal(read("project review friday")?.kind, "task");   // a task about a project
  assert.deepEqual(read("habit: stretch every morning"), { kind: "habit", text: "stretch every morning" });
  assert.deepEqual(read("new habit floss"), { kind: "habit", text: "floss" });
  assert.deepEqual(read("note: the blue paint was nicer"), { kind: "note", text: "the blue paint was nicer" });
  assert.deepEqual(read("buy milk\ncall mom\n\nfix the bike"), { kind: "dump", text: "buy milk\ncall mom\nfix the bike" });
  assert.deepEqual(read("dump: everything on my mind"), { kind: "dump", text: "everything on my mind" });
  assert.deepEqual(read("brain dump"), { kind: "dump", text: "" });
});

test("with Arete's engine off, logs and habits are tasks", () => {
  for (const s of ["lunch salad 600", "ran 30 min", "habit: floss"]) assert.equal(read(s, { log: false })?.kind, "task", s);
  assert.equal(read("weighed 181.4", { log: false })?.kind, "task");
  assert.equal(read("project: learn guitar", { log: false })?.kind, "project");
});

test("a habit repeats every day unless it says when, and carries @habit once", () => {
  assert.equal(habitTaskText("floss"), "floss every day @habit");
  assert.equal(habitTaskText("stretch every morning"), "stretch every morning @habit");
  assert.equal(habitTaskText("read daily @habit"), "read daily @habit");
  assert.equal(habitTaskText("journal weekdays at 9pm"), "journal weekdays at 9pm @habit");
});

test("the line under the box says what Enter will do", () => {
  assert.equal(describeAdd({ kind: "meal", slot: "lunch", description: "salad", kcal: 600 }), "Logs lunch: salad · 600 kcal");
  assert.equal(describeAdd({ kind: "meal", slot: "dinner", description: "soup" }), "Logs dinner: soup · Claude estimates the calories");
  assert.equal(describeAdd({ kind: "session", activity: "row", minutes: 65 }), "Logs a row: 1h 5m");
  assert.equal(describeAdd({ kind: "session", activity: "run", minutes: 30, note: "easy" }), "Logs a run: 30 min · easy");
  assert.equal(describeAdd({ kind: "weight", value: 181.4, unit: "lb" }), "Logs a weigh-in: 181.4 lb");
  assert.equal(describeAdd({ kind: "habit", text: "floss" }), "Makes a habit: “floss every day”");
  assert.equal(describeAdd({ kind: "dump", text: "a\nb" }), "Brain dump: Claude sorts these 2 lines into tasks");
  assert.equal(describeAdd({ kind: "dump", text: "" }), "Opens the brain dump");
  assert.match(describeAdd({ kind: "task", text: "call bank 3pm" }), /task.*call bank 3pm/);
});
