// 5.9 time windows, and a busy day that spreads itself within this week.
import test from "node:test";
import assert from "node:assert/strict";
import { buildPlan, PLANNER_DEFAULTS } from "../src/domain/planner";
import { draftWindows, matches, misfits, repeatDays, TEMPLATES, windowOf } from "../src/domain/windows";
import { fitTasks, restOfWeek, weekAfter } from "../src/domain/week";
import { ymd } from "../src/lib/dates";
import type { Task, TimeWindow } from "../src/lib/types";

const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, content: id, project_id: "p", priority: 1, labels: [], ...extra } as Task);
const reading = TEMPLATES.find((w) => w.id === "morning-reading")!;

test("windows: words match the start of a word, emoji anywhere, @labels and #Projects exactly", () => {
  assert.ok(matches(task("a", { content: "📚 Reading time" }), reading));
  assert.ok(matches(task("a", { content: "📘 The War of Art" }), reading, "Reading List"), "by its project");
  assert.ok(matches(task("a", { content: "Read 20 pages" }), reading));
  assert.ok(!matches(task("a", { content: "Already done" }), reading), "not inside a word");
  assert.ok(!matches(task("a", { content: "Get ready for the trip" }), reading), "whole words");
  assert.ok(matches(task("a", { content: "🧘 Meditation" }), TEMPLATES.find((w) => w.id === "wind-down")!), "meditat* is a stem");
  const chores = TEMPLATES.find((w) => w.id === "chores")!;
  assert.ok(matches(task("a", { content: "Oil the cutting board", labels: ["chores"] }), chores));
  assert.ok(!matches(task("a", { content: "Oil the cutting board" }), chores));
  assert.equal(windowOf(task("a", { content: "Clean the bookshelf" }), [reading, chores])?.id, "chores");
  assert.equal(windowOf(task("a", { content: "Read, then clean" }), [reading, chores])?.id, "morning-reading", "two match: the first in the list");
});

test("drafts: only templates your tasks match, each task under its first match", () => {
  const active = [task("r", { content: "📚 Reading time" }), task("m", { content: "🧘 Meditation" }), task("x", { content: "Something else" }),
    task("b", { content: "📘 The War of Art", project_id: "rl" })];
  const d = draftWindows(active, (t) => (t.project_id === "rl" ? "Reading List" : ""));
  assert.deepEqual(d.map((x) => x.window.id), ["morning-reading", "wind-down"]);
  assert.deepEqual(d[0].tasks.map((t) => t.id), ["r", "b"]);
});

test("repeat days read from Todoist's words", () => {
  assert.deepEqual(repeatDays("every wed, sat at 7:30pm"), [3, 6]);
  assert.deepEqual(repeatDays("every day at 10:15pm"), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(repeatDays("every weekday"), [1, 2, 3, 4, 5]);
  assert.equal(repeatDays("every 3 months"), null);
});

test("misfits: an evening reading repeat gets a morning time that fits every day it repeats", () => {
  const cfg = { ...PLANNER_DEFAULTS };
  const r = task("r", { content: "📚 Reading time", due: { date: "2026-12-02T19:30:00", is_recurring: true, string: "every wed, sat at 7:30pm" } as Task["due"], duration: { amount: 30, unit: "minute" } as Task["duration"] });
  const m = task("m", { content: "🧘 Meditation", due: { date: "2026-11-29T22:15:00", is_recurring: true, string: "every day at 10:15pm" } as Task["due"], duration: { amount: 10, unit: "minute" } as Task["duration"] });
  const out = misfits([r, m], TEMPLATES, cfg, () => "");
  assert.equal(out.length, 1, "meditation at 10:15pm is already in its window");
  assert.equal(out[0].task.id, "r");
  assert.equal(out[0].suggest, 6 * 60 + 30, "Wed (work day, 6–7am) and Sat (day off, 6:30–9:30am) overlap from 6:30");
  assert.equal(out[0].newString, "every wed, sat at 6:30am");
  assert.equal(misfits([r], TEMPLATES.map((w) => ({ ...w, strict: false })), cfg, () => "").length, 0, "only strict windows ask");
});

// Saturday Nov 28 2026, 6:10 in the morning: a day off.
const early = (t: import("node:test").TestContext, h = 6, m = 10) => t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 28, h, m) });
const cfg = { ...PLANNER_DEFAULTS, dayStart: "08:00", dayEnd: "21:30", workDays: [] as number[], fill: 100, milestoneSteps: 0, gap: 0, learn: false, batch: false, peakWeekend: "" };
const dated = (id: string, min: number, content = id, labels: string[] = []): Task => task(id, { content, labels, due: { date: ymd(new Date()) } as Task["due"], duration: { amount: min, unit: "minute" } as Task["duration"] });
const win = (w: Partial<TimeWindow>): TimeWindow => ({ id: "w", name: "Morning reading", match: "read", work: "06:00-07:00", off: "06:30-09:30", strict: true, ...w });

test("planner: a reading task goes in its morning window, even before the day starts, and others keep it free", (t) => {
  early(t);
  const today = [dated("chore", 60, "Wash the car", ["deep"]), dated("read", 30, "Read 30 pages")];
  const plan = buildPlan({ cfg, today, events: [], active: [], tray: new Set(), slips: () => 0, windows: [win({})] });
  const at = Object.fromEntries(plan.items.map((i) => [i.task.id, i]));
  assert.equal(at.read.start, 6 * 60 + 30, "at the start of its window, before 'Day starts' (8:00)");
  assert.equal(at.read.inWindow, "Morning reading");
  assert.equal(at.chore.start, 8 * 60, "the rest still starts with the day");
});

test("planner: a task without a window leaves a waiting window the room it needs", (t) => {
  early(t, 7, 50);
  const day = { ...cfg, dayStart: "08:00" };
  const today = [dated("hard", 60, "Hard thing", ["deep"]), dated("read", 30, "Read")];
  const plan = buildPlan({ cfg: day, today, events: [], active: [], tray: new Set(), slips: () => 0, windows: [win({ off: "08:00-09:30" })] });
  const at = Object.fromEntries(plan.items.map((i) => [i.task.id, i.start]));
  assert.equal(at.hard, 8 * 60, "the hard thing ranks first and goes first: the window can spare an hour");
  assert.equal(at.read, 9 * 60);
  const tight = buildPlan({ cfg: day, today, events: [], active: [], tray: new Set(), slips: () => 0, windows: [win({ off: "08:00-09:00" })] });
  const t2 = Object.fromEntries(tight.items.map((i) => [i.task.id, i.start]));
  assert.equal(t2.read, 8 * 60, "an hour-long window can't spare an hour: reading keeps it");
  assert.equal(t2.hard, 9 * 60);
});

test("planner: strict and the window is gone or full: it waits for another day; soft: anywhere", (t) => {
  early(t, 10, 0);
  const today = [dated("read", 30, "Read")];
  const strict = buildPlan({ cfg, today, events: [], active: [], tray: new Set(), slips: () => 0, windows: [win({})] });
  assert.equal(strict.items.length, 0, "never at night");
  assert.equal(strict.unplaced[0].window, "Morning reading");
  const soft = buildPlan({ cfg, today, events: [], active: [], tray: new Set(), slips: () => 0, windows: [win({ strict: false })] });
  assert.equal(soft.items.length, 1);
  assert.ok(soft.items[0].start >= 10 * 60);
  assert.equal(soft.items[0].inWindow, undefined);
});

test("this week and next: Praxis spreads within this week; next week is your call", () => {
  const sun = new Date(2026, 10, 29, 12, 0), wed = new Date(2026, 11, 2, 12, 0);
  assert.deepEqual(restOfWeek(sun).map(ymd), ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"], "on a weekend, the coming week");
  assert.equal(ymd(weekAfter(sun)[0]), "2026-12-07");
  assert.deepEqual(restOfWeek(wed).map(ymd), ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.deepEqual([ymd(weekAfter(wed)[0]), ymd(weekAfter(wed)[6])], ["2026-12-07", "2026-12-13"]);
});

test("fitTasks: only to days with room; what fits nowhere comes back for you", (t) => {
  early(t, 12, 0);
  const tight = { ...cfg, dayStart: "08:00", dayEnd: "10:00", keepFree: 0 };       // 120 minutes a day
  const days = [new Date(2026, 10, 29), new Date(2026, 10, 30)];
  const full = task("full", { content: "Already there", due: { date: "2026-11-29" } as Task["due"], duration: { amount: 100, unit: "minute" } as Task["duration"] });
  const a = dated("a", 60), b = dated("b", 90), c = dated("c", 90);
  const { placed, homeless } = fitTasks(tight, [a, b, c], days, [full], []);
  assert.deepEqual(placed.map(([x, d]) => [x.id, d]), [["a", "2026-11-30"]], "the 29th already holds 100 of its 120 minutes");
  assert.deepEqual(homeless.map((x) => x.id), ["b", "c"], "no day has 90 minutes left");
  const forced = fitTasks(tight, [a, b, c], days, [full], [], true);
  assert.deepEqual(forced.placed.map(([x, d]) => [x.id, d]), [["a", "2026-11-30"], ["b", "2026-11-30"], ["c", "2026-11-29"]], "forced (next week): the lightest day");
  assert.equal(forced.homeless.length, 0);
});
