// 5.17 missed routines go to the weekend; the rest of the week stays put.
import test from "node:test";
import assert from "node:assert/strict";
import { routineMoveFor, routineName, willMove } from "../src/domain/routines";
import { candidates, PLANNER_DEFAULTS } from "../src/domain/planner";
import type { Task } from "../src/lib/types";

const lift = (id: string, routine: string, date: string, rule: string, labels = ["habit"]): Task => ({
  id, content: `Lifting: ${routine}`, description: `Hevy routine: ${routine}`, project_id: "p", priority: 1, labels,
  due: { date, is_recurring: true, string: rule, lang: "en" }, duration: { amount: 60, unit: "minute" } } as Task);
// Tuesday Dec 1 2026, 9am: Upper A (Mondays) was missed yesterday.
const at = (t: import("node:test").TestContext, d = new Date(2026, 11, 1, 9, 0)) => t.mock.timers.enable({ apis: ["Date"], now: d });
const week = (upperA = "2026-11-30T16:30:00", lowerA = "2026-12-01T16:30:00") => [
  lift("ua", "Upper A", upperA, "every monday at 4:30pm"),
  lift("la", "Lower A", lowerA, "every tuesday at 4:30pm"),
  lift("ub", "Upper B", "2026-12-03T16:30:00", "every thursday at 4:30pm"),
  lift("lb", "Lower B", "2026-12-04T16:30:00", "every friday at 4:30pm"),
];

test("routine names: the variant at the end of the Hevy routine, else of the name after the colon", () => {
  assert.deepEqual(routineName({ content: "Lifting: Upper A", description: "Hevy routine: Upper A" }), { group: "lifting", base: "upper", variant: "A", name: "Upper A" });
  assert.deepEqual(routineName({ content: "Gym: Push 2" }), { group: "gym", base: "push", variant: "2", name: "Push 2" });
  assert.deepEqual(routineName({ content: "Upper A" }), { group: "", base: "upper", variant: "A", name: "Upper A" });
  assert.deepEqual(routineName({ content: "Lifting: Morning", description: "Notes\nHevy routine:Upper B\nmore" }), { group: "lifting", base: "upper", variant: "B", name: "Upper B" });
  assert.equal(routineName({ content: "Gym: Push 12" })?.variant, "12");
  assert.equal(routineName({ content: "Gym: Push 123" }), null);
  assert.deepEqual(routineName({ content: "Gym: Lower-b" }), { group: "gym", base: "lower", variant: "B", name: "Lower-b" });
  assert.equal(routineName({ content: "Daily walk" }), null);
  assert.equal(routineName({ content: "Lifting: Upper" }), null);
  assert.equal(routineName({ content: "Gym: Leg Day" }), null, "a word at the end isn't a variant");
});

// A skip from a past day (or today) through routineMoveFor: the weekend, a free day of it only.
const skip = (t: Task, all: Task[]) => routineMoveFor(t, all);

test("a skipped Upper A goes to Saturday at its usual time", (t) => {
  at(t);
  assert.deepEqual(skip(week()[0]!, week()), { id: "ua", name: "Upper A", day: "2026-11-30", from: week()[0]!.due,
    to: { date: "2026-12-05T16:30:00", string: "every monday at 4:30pm", is_recurring: true, lang: "en" }, ownDay: false });
});

test("a weekend day that already holds training is passed over, whatever the routine (never doubled up)", (t) => {
  at(t, new Date(2026, 11, 2, 9, 0));
  const sat = lift("sat", "Extra A", "2026-12-05T10:00:00", "every saturday at 10am");
  const all = [...week("2026-11-30T16:30:00", "2026-12-07T16:30:00"), sat];
  assert.equal(skip(all[0]!, all)?.to.date, "2026-12-06T16:30:00", "Saturday has one already: Sunday");
  const row: Task = { ...sat, id: "r", content: "Rowing: Zone 2", description: "", due: { date: "2026-12-05T07:00:00", is_recurring: true, string: "every saturday at 7am" } };
  const gym: Task = { ...week()[0]!, id: "g", content: "Gym: Upper A", description: "" };
  assert.equal(skip(gym, [gym, row])?.to.date, "2026-12-06T16:30:00", "a row on Saturday counts too");
  const sun: Task = { ...row, id: "s", content: "Rowing: Long 2", due: { date: "2026-12-06T07:00:00", is_recurring: true, string: "every sunday at 7am" } };
  const m = skip(gym, [gym, row, sun]);
  assert.deepEqual([m?.to.date, m?.ownDay], ["2026-12-07T16:30:00", true], "both taken: it waits for its own next day");
});

test("skipped on the weekend: Sunday if there's room, else its own next day", (t) => {
  at(t, new Date(2026, 11, 6, 9, 0));   // Sunday; Upper A was moved to Saturday and missed
  const ua = lift("ua", "Upper A", "2026-12-05T16:30:00", "every monday at 4:30pm");
  assert.equal(skip(ua, [ua])?.to.date, "2026-12-06T16:30:00");
  t.mock.timers.setTime(+new Date(2026, 11, 7, 9, 0));   // Monday: missed Sunday too, and today is its own day
  const ub = lift("ua", "Upper A", "2026-12-06T16:30:00", "every monday at 4:30pm");
  const n = skip(ub, [ub]);
  assert.deepEqual([n?.to.date, n?.ownDay], ["2026-12-07T16:30:00", true]);
});

test("only @habit repeats on fixed weekdays move; a date-only due keeps no time", (t) => {
  at(t);
  const w = week();
  assert.equal(skip({ ...w[0]!, labels: [] }, w), null, "not a habit");
  assert.equal(skip({ ...w[0]!, due: { date: "2026-11-30T16:30:00" } }, w), null, "not repeating");
  assert.equal(skip({ ...w[0]!, due: { ...w[0]!.due!, string: "every 3 days" } }, w), null, "not fixed weekdays");
  assert.equal(skip({ ...w[0]!, content: "Daily walk", description: "" }, w), null, "not a routine");
  const ua = lift("ua", "Upper A", "2026-11-30", "every monday");
  assert.equal(skip(ua, [ua])?.to.date, "2026-12-05");
});

test("skipping today's routine moves it the same way; Saturday's skipped goes to Sunday", (t) => {
  at(t, new Date(2026, 10, 30, 17, 0));   // Monday 5pm
  assert.equal(routineMoveFor(week()[0]!, week())?.to.date, "2026-12-05T16:30:00");
  assert.equal(routineMoveFor(week()[2]!, week()), null, "Thursday's isn't due yet");
  t.mock.timers.setTime(+new Date(2026, 11, 5, 17, 0));   // Saturday
  assert.equal(routineMoveFor(lift("ua", "Upper A", "2026-12-05T16:30:00", "every monday at 4:30pm"), [])?.to.date, "2026-12-06T16:30:00");
});

test("the planner leaves a missed routine for catching up instead of putting it on today", (t) => {
  at(t);
  const tasks = week();
  assert.equal(willMove(tasks[0]!), true);
  assert.equal(willMove(tasks[1]!), false);
  const plan = (today: Task[]) => candidates({ cfg: PLANNER_DEFAULTS, today, active: tasks, tray: new Set(), events: [], slips: () => 0 }).map((x) => x.task.id);
  assert.deepEqual(plan([tasks[0]!]), []);
  const chore: Task = { ...tasks[0]!, id: "c", content: "Water plants", description: "", labels: [] };
  assert.deepEqual(plan([chore]), ["c"], "any other missed repeat still comes back on today");
});

test("a skip counts the weekend's other lifts", (t) => {
  at(t, new Date(2026, 10, 30, 17, 0));   // Monday 5pm
  const sat = lift("sat", "Extra A", "2026-12-05T10:00:00", "every saturday at 10am");
  assert.equal(routineMoveFor(week()[0]!, [...week(), sat])?.to.date, "2026-12-06T16:30:00");
});
