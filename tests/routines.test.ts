// 5.17 missed routines slide to the next day of their kind; the rest of the week stays put.
import test from "node:test";
import assert from "node:assert/strict";
import { makeupOf, routineName, routineSlides, slideFor, willSlide } from "../src/domain/routines";
import { candidates, PLANNER_DEFAULTS } from "../src/domain/planner";
import type { Task } from "../src/lib/types";

const lift = (id: string, routine: string, date: string, rule: string, labels = ["habit"]): Task => ({
  id, content: `Lifting: ${routine}`, description: `Hevy routine: ${routine}`, project_id: "p", priority: 1, labels,
  due: { date, is_recurring: true, string: rule, lang: "en" }, duration: { amount: 60, unit: "minute" } } as Task);
// Tuesday Dec 1 2026, 9am: Upper A (Mondays) was missed yesterday.
const at = (t: import("node:test").TestContext, d = new Date(2026, 11, 1, 9, 0)) => t.mock.timers.enable({ apis: ["Date"], now: d });
const week = (upperA = "2026-11-30T16:30:00") => [
  lift("ua", "Upper A", upperA, "every monday at 4:30pm"),
  lift("la", "Lower A", "2026-12-01T16:30:00", "every tuesday at 4:30pm"),
  lift("ub", "Upper B", "2026-12-03T16:30:00", "every thursday at 4:30pm"),
  lift("lb", "Lower B", "2026-12-04T16:30:00", "every friday at 4:30pm"),
];

test("routine names: the variant at the end of the Hevy routine, else of the name after the colon", () => {
  assert.deepEqual(routineName({ content: "Lifting: Upper A", description: "Hevy routine: Upper A" }), { group: "lifting", base: "upper", variant: "A", name: "Upper A" });
  assert.deepEqual(routineName({ content: "Gym: Push 2" }), { group: "gym", base: "push", variant: "2", name: "Push 2" });
  assert.equal(routineName({ content: "Daily walk" }), null);
  assert.equal(routineName({ content: "Lifting: Upper" }), null);
});

test("a missed Upper A takes Thursday in Upper B's place; Upper B takes next Monday; Lower days don't move", (t) => {
  at(t);
  const slides = routineSlides(week());
  assert.equal(slides.length, 1);
  const s = slides[0]!;
  assert.equal(s.day, "2026-11-30");
  assert.deepEqual(s.missed, { id: "ua", name: "Upper A", from: week()[0]!.due, to: { date: "2026-12-03T16:30:00", string: "every thursday at 4:30pm", is_recurring: true, lang: "en" } });
  assert.deepEqual(s.next.to, { date: "2026-12-07T16:30:00", string: "every monday at 4:30pm", is_recurring: true, lang: "en" });
  assert.equal(s.next.id, "ub");
  assert.equal(s.makeup, "2026-12-02", "Wednesday has no lift: a make-up day before Thursday");
  assert.deepEqual(makeupOf(s), { missed: { date: "2026-12-02T16:30:00", string: "every monday at 4:30pm", is_recurring: true, lang: "en" }, next: week()[2]!.due });
});

test("a missed Thursday Upper B slides to Monday; the make-up is the weekend", (t) => {
  at(t, new Date(2026, 11, 4, 9, 0));   // Friday
  const tasks = [
    lift("ua", "Upper A", "2026-12-07T16:30:00", "every monday at 4:30pm"),
    lift("la", "Lower A", "2026-12-08T16:30:00", "every tuesday at 4:30pm"),
    lift("ub", "Upper B", "2026-12-03T16:30:00", "every thursday at 4:30pm"),
    lift("lb", "Lower B", "2026-12-04T16:30:00", "every friday at 4:30pm"),
  ];
  const [s] = routineSlides(tasks);
  assert.equal(s?.missed.to.date, "2026-12-07T16:30:00");
  assert.equal(s?.next.to.date, "2026-12-10T16:30:00");
  assert.equal(s?.makeup, "2026-12-05");
});

test("nothing slides without a later sibling, without @habit, or when on its own day", (t) => {
  at(t);
  assert.deepEqual(routineSlides(week("2026-12-07T16:30:00")), [], "Upper A not missed");
  assert.deepEqual(routineSlides(week().map((x) => ({ ...x, labels: [] }))), [], "not habits");
  assert.deepEqual(routineSlides([week()[0]!, week()[1]!]), [], "no Upper sibling");
  // Both Uppers missed (away): neither has a later sibling, so neither slides.
  assert.deepEqual(routineSlides([week()[0]!, { ...week()[2]!, due: { ...week()[2]!.due!, date: "2026-11-26T16:30:00" } }]), []);
});

test("skipping today's routine slides it the same way", (t) => {
  at(t, new Date(2026, 10, 30, 17, 0));   // Monday 5pm
  const s = slideFor(week()[0]!, week());
  assert.equal(s?.missed.to.date, "2026-12-03T16:30:00");
  assert.equal(s?.next.to.date, "2026-12-07T16:30:00");
  assert.equal(slideFor(week()[2]!, week()), null, "Thursday's isn't due yet");
});

test("the planner leaves a missed routine for its slide instead of putting it on today", (t) => {
  at(t);
  const tasks = week();
  assert.equal(willSlide(tasks[0]!, tasks), true);
  assert.equal(willSlide(tasks[1]!, tasks), false);
  const c = candidates({ cfg: PLANNER_DEFAULTS, today: [tasks[0]!], active: tasks, tray: new Set(), events: [], slips: () => 0 });
  assert.deepEqual(c.map((x) => x.task.id), []);
  const alone = candidates({ cfg: PLANNER_DEFAULTS, today: [tasks[0]!], active: [tasks[0]!], tray: new Set(), events: [], slips: () => 0 });
  assert.deepEqual(alone.map((x) => x.task.id), ["ua"], "a repeat with no sibling still comes back on today");
});

test("routine names: no colon, the description over the name, two-digit and hyphenated variants", () => {
  assert.deepEqual(routineName({ content: "Upper A" }), { group: "", base: "upper", variant: "A", name: "Upper A" });
  assert.deepEqual(routineName({ content: "Lifting: Morning", description: "Notes\nHevy routine:Upper B\nmore" }), { group: "lifting", base: "upper", variant: "B", name: "Upper B" });
  assert.equal(routineName({ content: "Gym: Push 12" })?.variant, "12");
  assert.equal(routineName({ content: "Gym: Push 123" }), null);
  assert.deepEqual(routineName({ content: "Gym: Lower-b" }), { group: "gym", base: "lower", variant: "B", name: "Lower-b" });
  assert.equal(routineName({ content: "Gym: Leg Day" })?.base ?? null, null, "a word at the end isn't a variant");
});

test("only @habit repeats on fixed weekdays slide; a date-only due keeps no time", (t) => {
  at(t);
  const oneOff = { ...week()[0]!, due: { date: "2026-11-30T16:30:00" } };
  assert.deepEqual(routineSlides([oneOff, ...week().slice(1)]), [], "not repeating");
  const every3 = { ...week()[0]!, due: { ...week()[0]!.due!, string: "every 3 days" } };
  assert.deepEqual(routineSlides([every3, ...week().slice(1)]), [], "not fixed weekdays");
  const walk = { ...week()[0]!, id: "w", content: "Daily walk", description: "" };
  assert.deepEqual(routineSlides([walk, ...week()]).map((s) => s.missed.id), ["ua"]);
  const dateOnly = [lift("ua", "Upper A", "2026-11-30", "every monday"), lift("ub", "Upper B", "2026-12-03", "every thursday")];
  const [s] = routineSlides(dateOnly);
  assert.equal(s?.missed.to.date, "2026-12-03");
  assert.equal(s?.next.to.date, "2026-12-07");
});

test("noticed on Thursday: the missed Upper A takes today; two missed kinds each slide once", (t) => {
  at(t, new Date(2026, 11, 3, 8, 0));   // Thursday, Upper B due today
  const [s] = routineSlides(week());
  assert.equal(s?.missed.to.date, "2026-12-03T16:30:00");
  assert.equal(s?.makeup, null, "no free day from today to Thursday");
  t.mock.timers.setTime(+new Date(2026, 11, 2, 8, 0));   // Wednesday: Upper A and Lower A both missed
  const both = routineSlides(week().map((x) => (x.id === "la" ? { ...x, due: { ...x.due!, date: "2026-12-01T16:30:00" } } : x)));
  assert.deepEqual(both.map((x) => [x.missed.id, x.next.id]), [["ua", "ub"], ["la", "lb"]]);
  assert.equal(both[1]?.next.to.date, "2026-12-08T16:30:00", "Lower B takes next Tuesday");
});

test("a routine later in the week can't be skipped ahead of its day", (t) => {
  at(t, new Date(2026, 10, 30, 9, 0));   // Monday
  const tasks = [lift("ua", "Upper A", "2026-12-07T16:30:00", "every monday at 4:30pm"), lift("ub", "Upper B", "2026-12-03T16:30:00", "every thursday at 4:30pm")];
  assert.equal(slideFor(tasks[1]!, tasks), null);
});
