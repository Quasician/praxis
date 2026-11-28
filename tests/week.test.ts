// 5.1.7: accepting the week says what happened; from Friday on, the plan starts tomorrow.
import test from "node:test";
import assert from "node:assert/strict";
import { acceptedText } from "../src/components/WeekView";
import { leadDays, targetWeek, weekKey, type WeekCard } from "../src/domain/week";
import { ymd } from "../src/lib/dates";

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

const span = (iso: string) => targetWeek(new Date(iso)).map(ymd);

test("week days: from Friday on, tomorrow through next Sunday, named by next Monday", () => {
  const sat = targetWeek(new Date("2026-11-28T09:53:00"));                     // Saturday
  assert.deepEqual(sat.map(ymd), ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.equal(weekKey(sat), "2026-11-30");
  assert.equal(leadDays(sat), 1);
  const fri = targetWeek(new Date("2026-11-27T18:00:00"));
  assert.equal(fri.map(ymd)[0], "2026-11-28");
  assert.equal(fri.length, 9);
  assert.equal(weekKey(fri), "2026-11-30", "planning on Friday or Saturday is the same week's plan");
  assert.deepEqual(span("2026-11-29T10:00:00"), ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]); // Sunday: tomorrow is Monday
});

test("week days: Monday to Thursday, the rest of this week from today", () => {
  assert.deepEqual(span("2026-12-01T10:00:00"), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.deepEqual(span("2026-11-30T10:00:00").length, 7);
  assert.equal(leadDays(targetWeek(new Date("2026-12-01T10:00:00"))), 0);
});
