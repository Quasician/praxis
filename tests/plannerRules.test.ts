// What the daily planner picks and in what order (candidates, buildPlan's ranking and energy modes) and the day limit
// (overload). Mutation testing (docs/mutation-testing.md) found these rules mostly unpinned; where each task lands in
// time is covered by tests/properties.test.ts and the Lean vectors.
import test from "node:test";
import assert from "node:assert/strict";
import { PLANNER_DEFAULTS, TINY_MIN, buildPlan, candidates, type PlanInput } from "../src/domain/planner";
import { overload } from "../src/domain/load";
import type { Task } from "../src/lib/types";

// Saturday 28 November 2026, 06:00: a day off, 08:00–21:30, plenty of room. No gaps, no learning, no batching.
const NOW = new Date(2026, 10, 28, 6, 0);
const TODAY = "2026-11-28";
const cfg = { ...PLANNER_DEFAULTS, workDays: [] as number[], gap: 0, fill: 100, learn: false, batch: false, peakWeekend: "", milestoneSteps: 2 };
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, content: id, project_id: "p", priority: 1, labels: [], due: { date: TODAY } as Task["due"], ...extra });
const mins = (amount: number) => ({ duration: { amount, unit: "minute" } as Task["duration"] });
const input = (over: Partial<PlanInput>): PlanInput => ({ cfg, today: [], events: [], active: [], tray: new Set(), slips: () => 0, now: NOW, ...over });
const ids = (xs: { task: Task }[]) => xs.map((x) => x.task.id);
const clock = (t: import("node:test").TestContext) => t.mock.timers.enable({ apis: ["Date"], now: NOW });

test("candidates: today's and overdue tasks without a time, not those waiting in the tray", () => {
  const today = [
    task("plain"),
    task("late", { due: { date: "2026-11-25" } as Task["due"] }),
    task("timed", { due: { date: TODAY, datetime: `${TODAY}T10:00:00` } as Task["due"] }),
    task("timedYesterday", { due: { date: "2026-11-27", datetime: "2026-11-27T10:00:00" } as Task["due"] }),
    task("tray"),
    task("undated", { due: null }),
  ];
  const c = candidates(input({ today, tray: new Set(["tray"]) }));
  assert.deepEqual(ids(c), ["plain", "late", "timedYesterday"], "a time today is already a slot; a time on a past day is not");
  assert.deepEqual(c.map((x) => [x.source, x.overdueDays]), [["today", 0], ["today", 3], ["today", 1]]);
});

test("candidates: the next step of the nearest milestones, as many as the setting allows", () => {
  const ms = (id: string, extra: Partial<Task>) => task(id, { labels: ["milestone"], due: null, ...extra });
  const active = [
    ms("far", { deadline: { date: "2027-05-01" } }), task("far1", { parent_id: "far", due: null }),
    ms("byDue", { due: { date: "2026-12-20" } as Task["due"] }), task("byDue1", { parent_id: "byDue", due: null }),
    ms("near", { deadline: { date: "2026-12-05" } }), task("near2", { parent_id: "near", child_order: 2, due: null }), task("near1", { parent_id: "near", child_order: 1, due: null }),
    ms("none", {}), task("none1", { parent_id: "none", due: null }),
  ];
  const c = candidates(input({ active }));
  assert.deepEqual(ids(c), ["near1", "byDue1"], "two, nearest target first (a deadline, else the due date)");
  assert.deepEqual(c.map((x) => [x.source, x.milestone?.id, x.target]), [["milestone", "near", "2026-12-05"], ["milestone", "byDue", "2026-12-20"]]);
  assert.deepEqual(ids(candidates(input({ active, cfg: { ...cfg, milestoneSteps: 3 } }))), ["near1", "byDue1", "far1"]);
  assert.deepEqual(ids(candidates(input({ active, cfg: { ...cfg, milestoneSteps: 4 } }))), ["near1", "byDue1", "far1", "none1"], "no target: last");
  assert.deepEqual(ids(candidates(input({ active, cfg: { ...cfg, milestoneSteps: 0 } }))), [], "milestone steps off");
  assert.deepEqual(ids(candidates(input({ active, resting: new Set(["near"]) }))), ["byDue1", "far1"], "a resting project's steps stay out");
  // A step that is already today's task counts once and doesn't use up a milestone slot; a repeating step is skipped.
  const today = [task("near1", { parent_id: "near" })];
  assert.deepEqual(ids(candidates(input({ active, today }))), ["near1", "byDue1", "far1"]);
  const repeating = active.map((t) => (t.id === "near1" ? { ...t, due: { date: "2026-12-01", is_recurring: true } as Task["due"] } : t));
  assert.deepEqual(ids(candidates(input({ active: repeating }))), ["byDue1", "far1"]);
});

test("buildPlan: hardest work first; slipped and overdue tasks rise; then priority", (t) => {
  clock(t);
  const today = [task("light", { labels: ["light"] }), task("medium"), task("deep", { labels: ["deep"] })];
  const order = (p: ReturnType<typeof buildPlan>) => ids(p.items);
  assert.deepEqual(order(buildPlan(input({ today }))), ["deep", "medium", "light"]);
  // Slips add half a point each, at most 1.5: a light task that slipped 4 (or 10) times passes medium, never deep.
  assert.deepEqual(order(buildPlan(input({ today, slips: (id) => (id === "light" ? 4 : 0) }))), ["deep", "light", "medium"]);
  assert.deepEqual(order(buildPlan(input({ today, slips: (id) => (id === "light" ? 10 : 0) }))), ["deep", "light", "medium"]);
  assert.deepEqual(order(buildPlan(input({ today, slips: (id) => (id === "medium" ? 3 : 0) }))), ["medium", "deep", "light"], "medium + 1.5 passes deep");
  // Overdue adds a quarter: enough between equals, not enough to jump a level.
  const two = [task("a"), task("b", { due: { date: "2026-11-27" } as Task["due"] })];
  assert.deepEqual(order(buildPlan(input({ today: two }))), ["b", "a"]);
  assert.deepEqual(order(buildPlan(input({ today: [task("m"), task("l", { labels: ["light"], due: { date: "2026-11-20" } as Task["due"] })] }))), ["m", "l"]);
  // Equal rank: higher priority first, then the more overdue.
  assert.deepEqual(order(buildPlan(input({ today: [task("p4"), task("p1", { priority: 4 })] }))), ["p1", "p4"]);
  const older = [task("x", { due: { date: "2026-11-26" } as Task["due"] }), task("y", { due: { date: "2026-11-20" } as Task["due"] })];
  assert.deepEqual(order(buildPlan(input({ today: older }))), ["y", "x"]);
});

test("buildPlan: a low-energy day keeps two commitments and sets Deep work aside unless it has a tiny version", (t) => {
  clock(t);
  const today = [task("deep", { labels: ["deep"], ...mins(90) }), task("deepTiny", { labels: ["deep"], ...mins(90) }), task("a"), task("b"), task("c")];
  const tiny = { deepTiny: "Open the doc" };
  const full = buildPlan(input({ today, tiny }));
  assert.deepEqual(full.items.filter((i) => i.committed).length, 3, "a full day: three commitments (the setting)");
  assert.ok(full.items.every((i) => !i.tiny), "full energy: no tiny versions");
  const low = buildPlan(input({ today, tiny, energy: "low" }));
  assert.deepEqual(ids(low.unplaced), ["deep"]);
  assert.equal(low.unplaced[0].setAside, true);
  const dt = low.items.find((i) => i.task.id === "deepTiny")!;
  assert.deepEqual([dt.tiny, dt.dur], ["Open the doc", TINY_MIN], "Deep work only as its tiny version");
  assert.equal(low.items.filter((i) => i.committed).length, 2);
  assert.equal(buildPlan(input({ today, tiny, energy: "low", cfg: { ...cfg, commitCount: 1 } })).items.filter((i) => i.committed).length, 1, "never more than you set");
});

test("buildPlan: a slammed day is one small thing: the tiny version, else the highest priority, at most 15 minutes", (t) => {
  clock(t);
  const today = [task("big", { priority: 3, ...mins(60) }), task("low", { ...mins(60) }), task("deep", { labels: ["deep"] })];
  const p = buildPlan(input({ today, energy: "slammed" }));
  assert.deepEqual(p.items.map((i) => [i.task.id, i.dur, i.committed]), [["big", 15, true]]);
  assert.deepEqual(ids(p.unplaced).sort(), ["deep", "low"]);
  const withTiny = buildPlan(input({ today, energy: "slammed", tiny: { low: "One line" } }));
  assert.deepEqual(withTiny.items.map((i) => [i.task.id, i.dur, i.tiny]), [["low", TINY_MIN, "One line"]], "a tiny version beats priority");
  const overdue = buildPlan(input({ today: [task("a", { ...mins(10) }), task("b", { ...mins(10), due: { date: "2026-11-27" } as Task["due"] })], energy: "slammed" }));
  assert.deepEqual(ids(overdue.items), ["b"], "between equals, the overdue one");
});

test("buildPlan: the same seed gives the same plan; a different one may reshuffle within a level, never across", (t) => {
  clock(t);
  const today = ["a", "b", "c", "d", "e"].map((id) => task(id, { ...mins(15) })).concat(task("deep", { labels: ["deep"], ...mins(15) }));
  const run = (seed: number) => ids(buildPlan(input({ today, seed })).items);
  assert.deepEqual(run(0), ["deep", "a", "b", "c", "d", "e"], "no seed: Todoist's order");
  assert.deepEqual(run(7), run(7));
  const seeds = [1, 2, 3, 4, 5, 6].map(run);
  assert.ok(seeds.every((o) => o[0] === "deep"), "deep work stays first");
  assert.ok(seeds.some((o) => o.join() !== run(0).join()), "some seed reshuffles");
});

test("overload: over the day's limit, move one-offs, lowest priority and longest first, until the day fits", (t) => {
  clock(t);
  const at = (time: string) => ({ due: { date: TODAY, datetime: `${TODAY}T${time}:00` } as Task["due"] });
  const today = [
    task("p1", { priority: 4, ...mins(120) }),
    task("daily", { due: { date: TODAY, is_recurring: true } as Task["due"], ...mins(120) }),
    task("deadline", { deadline: { date: TODAY }, ...mins(120) }),
    task("past", { ...at("05:00"), ...mins(120) }),
    task("p3short", { priority: 2, ...mins(30) }),
    task("p4short", { ...mins(30) }),
    task("p4long", { ...mins(90) }),
    task("later", { ...at("18:00"), ...mins(60) }),
  ];
  const r = overload(today, 600, NOW)!;
  assert.equal(r.load, 120 * 4 + 30 + 30 + 90 + 60);
  assert.deepEqual(ids(r.move.map((x) => ({ task: x }))), ["p4long"], "690 over 600: the longest p4 alone brings it to 600");
  assert.deepEqual(ids(overload(today, 500, NOW)!.move.map((x) => ({ task: x }))), ["p4long", "later", "p4short", "p3short"], "p4s longest first, then p3; the timed task still ahead can move too; p1, repeating, a deadline today and a passed time never do");
  assert.equal(overload(today, 690, NOW), null, "exactly at the limit: fine");
  assert.equal(overload(today, 0, NOW), null, "no limit set");
  assert.deepEqual(overload([task("p1", { priority: 4, ...mins(600) })], 300, NOW), { load: 600, limit: 300, move: [] }, "over, with nothing that may move");
  assert.deepEqual(ids(overload([task("tomorrowDeadline", { deadline: { date: "2026-11-29" }, ...mins(400) })], 300, NOW)!.move.map((x) => ({ task: x }))), ["tomorrowDeadline"]);
});
