// 5.6 the day's limit and stale tasks.
import test from "node:test";
import assert from "node:assert/strict";
import { overload } from "../src/domain/load";
import { staleTasks } from "../src/domain/stale";
import { ymd } from "../src/lib/dates";
import type { Task } from "../src/lib/types";

const at = (t: import("node:test").TestContext) => t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 28, 10, 0) });
const task = (id: string, min: number, extra: Partial<Task> = {}): Task => ({ id, content: id, project_id: "p", priority: 1, labels: [],
  due: { date: ymd(new Date()) } as Task["due"], duration: { amount: min, unit: "minute" } as Task["duration"], ...extra } as Task);

test("day limit: over it, one-offs move (lowest priority, longest first); repeating tasks, p1s and deadlines stay", (t) => {
  at(t);
  const today = [
    task("laundry", 90, { due: { date: ymd(new Date()), is_recurring: true, string: "every saturday" } as Task["due"] }),
    task("networth", 30, { priority: 4 }),
    task("shoes", 30), task("toothbrush", 30), task("bigthing", 120), task("bill", 30, { deadline: { date: ymd(new Date()) } as Task["deadline"] }),
    task("p2", 60, { priority: 3 }),
  ];
  const o = overload(today, 180)!;
  assert.equal(o.load, 390);
  assert.deepEqual(o.move.map((x) => x.id), ["bigthing", "shoes", "toothbrush", "p2"], "lowest priority first, the longest first within it, until the day fits");
  assert.equal(overload(today, 0), null, "0 switches it off");
  assert.equal(overload(today.slice(0, 2), 180), null, "under the limit: nothing to say");
});

test("stale: a one-off pushed 3 times, or on the list 3 weeks; not repeating ones, Someday, deadlines, or one decided lately", (t) => {
  at(t);
  const old = new Date(2026, 9, 28).toISOString();
  const today = [
    task("shoes", 30, { added_at: old }), task("fresh", 30, { added_at: new Date(2026, 10, 27).toISOString() }), task("slipped", 30),
    task("rep", 30, { added_at: old, due: { date: ymd(new Date()), is_recurring: true, string: "every week" } as Task["due"] }),
    task("parked", 30, { added_at: old, labels: ["someday"] }), task("dl", 30, { added_at: old, deadline: { date: "2026-12-06" } as Task["deadline"] }),
    task("decided", 30, { added_at: old }),
  ];
  const s = staleTasks(today, { slipped: { due: "2026-11-28", moves: 3 } }, { decided: "2026-11-25" });
  assert.deepEqual(s.map((x) => x.id).sort(), ["shoes", "slipped"]);
});

test("didn't fit: one-offs and weekly repeats move; daily repeats, p1s, deadlines today, bills and timed tasks stay", async (t) => {
  at(t);
  const { unfitToMove } = await import("../src/domain/load");
  const tomorrow = ymd(new Date(2026, 10, 29));
  const unfit = [
    task("Switch out bath towel", 5, { due: { date: ymd(new Date()), is_recurring: true, string: "every week" } as Task["due"] }),
    task("Pick this month's Headspace course", 15),
    task("Meditation", 10, { due: { date: ymd(new Date()), is_recurring: true, string: "every day" } as Task["due"] }),
    task("Stretch", 10, { due: { date: ymd(new Date()), is_recurring: true, string: "every weekday" } as Task["due"] }),
    task("Urgent", 30, { priority: 4 }),
    task("Form", 30, { deadline: { date: ymd(new Date()) } as Task["deadline"] }),
    task("Pay water bill", 10),
    task("Overdue errand", 20, { due: { date: "2026-11-25" } as Task["due"] }),
    task("Timed later", 20, { due: { date: ymd(new Date()) + "T19:00:00" } as Task["due"] }),
    task("Next step", 30, { due: { date: tomorrow } as Task["due"] }),
  ];
  assert.deepEqual(unfitToMove(unfit).map((x) => x.id), ["Switch out bath towel", "Pick this month's Headspace course", "Overdue errand"]);
});

test("a cook day stays on its day: the day limit and what didn't fit never move a @cook-day task", async (t) => {
  at(t);
  const { unfitToMove, pinnedToDay } = await import("../src/domain/load");
  const cook = task("Groceries arrive: put away + roast veggie tray", 60, { labels: ["cook-day", "grocery-autopilot"] });
  const overdueCook = task("Cook: chili + bake bread", 90, { labels: ["Cook-Day"], due: { date: "2026-11-27" } as Task["due"] });
  const today = [cook, overdueCook, task("shoes", 30), task("bigthing", 120)];
  assert.ok(pinnedToDay(cook) && pinnedToDay(overdueCook), "the label matches whatever its case");
  assert.deepEqual(overload(today, 120)!.move.map((x) => x.id), ["bigthing", "shoes"], "only the other one-offs move");
  assert.deepEqual(overload([cook, overdueCook], 60)!.move, [], "over the limit with only cook days: nothing moves");
  assert.deepEqual(unfitToMove(today).map((x) => x.id), ["shoes", "bigthing"]);
});
