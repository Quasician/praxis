// 5.5 repeating tasks that keep landing on the same day.
import test from "node:test";
import assert from "node:assert/strict";
import { collisions, datesOf, rhythmOf } from "../src/domain/collisions";
import type { Task } from "../src/lib/types";

const rep = (id: string, content: string, date: string, string: string, min = 30): Task => ({ id, content, project_id: "p", priority: 1, labels: [],
  due: { date, is_recurring: true, string } as Task["due"], duration: { amount: min, unit: "minute" } as Task["duration"] } as Task);
const at = (t: import("node:test").TestContext) => t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 27, 9, 0) });

test("rhythms: the common Todoist phrasings", () => {
  const d = new Date(2026, 10, 28);
  assert.deepEqual(rhythmOf("every month", d), { kind: "monthday", day: 28, months: 1, relative: true });
  assert.deepEqual(rhythmOf("Every 3 weeks", d), { kind: "days", n: 21, relative: true });
  assert.deepEqual(rhythmOf("every month on the 8th", d), { kind: "monthday", day: 8, months: 1, relative: false });
  assert.deepEqual(rhythmOf("every 1st", d), { kind: "monthday", day: 1, months: 1, relative: false });
  assert.deepEqual(rhythmOf("every wed, sat at 7:30pm", d), { kind: "weekdays", days: [3, 6], relative: false });
  assert.equal(rhythmOf("every first sunday", d).kind, "once");
  assert.deepEqual(datesOf(rep("x", "x", "2026-01-31", "every month"), new Date(2026, 3, 30)), ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
});

test("collisions: Nov 28 held five occasional repeats; bills stay, the rest move to the nearest free day", (t) => {
  at(t);
  const active = [
    rep("xf", "Pay xfinity bill", "2026-11-28", "every month"),
    rep("ut", "pay utilities", "2026-11-28", "every month"),
    rep("nw", "Update Net Worth doc", "2026-11-28", "every month"),
    rep("pf", "Vaccuum coway prefilter", "2026-11-28", "Every 3 weeks", 10),
    rep("lg", "Condition leather goods", "2026-11-28", "every 3 months"),
    rep("tr", "Take out trash & recycling", "2026-11-30", "every monday at 6:00pm", 10),   // a weekly routine: not counted
    rep("wk", "Daily walk", "2026-11-28", "every day"),
  ];
  const c = collisions(active, 4);
  const nov28 = c.find((x) => x.day === "2026-11-28")!;
  assert.equal(nov28.tasks.length, 5);
  assert.deepEqual(nov28.move.map((m) => m.id), ["pf", "nw", "lg"], "three move (the lightest first) so two are left; bills stay");
  assert.deepEqual(nov28.move.map((m) => m.to), ["2026-11-29", "2026-11-30", "2026-12-01"]);
});
