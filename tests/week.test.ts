// 5.1.7: accepting the week says what happened, even when there was nothing to move.
import test from "node:test";
import assert from "node:assert/strict";
import { acceptedText } from "../src/components/WeekView";
import type { WeekCard } from "../src/domain/week";

let n = 0;
const card = (over: Partial<WeekCard>): WeekCard => ({
  task: { id: `t${n++}`, content: "t", labels: [] },
  source: "fixed", day: "2026-11-30", lane: null, origDay: "2026-11-30", origLane: null, locked: false, dur: 30, wp: 1,
  ...over,
} as unknown as WeekCard);

test("week accept: nothing to move says the week was already set, not 0 tasks placed", () => {
  const t = acceptedText([card({}), card({ day: "2026-12-01", origDay: "2026-12-01" })]);
  assert.equal(t, "Your week was already set: 2 tasks on their days, nothing to move.");
});

test("week accept: counts what moved, what was parked and what didn't fit", () => {
  const t = acceptedText([
    card({ source: "overdue", origDay: "2026-11-20" }),
    card({ source: "stale", day: null, lane: "someday", origDay: "2026-10-01" }),
    card({ source: "milestone", day: null, lane: "unplaced", origDay: null }),
  ]);
  assert.equal(t, "Week planned: 1 task moved onto days, 1 parked in Someday. 1 task didn't fit and stays as it was. Each morning's plan picks the times.");
});
