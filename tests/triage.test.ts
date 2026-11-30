// "Needs a decision": which tasks wait in the tray, how slips are counted, how they're grouped and worded.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { SLIP_LIMIT, TRIAGE_DAYS, TRIAGE_GROUPS, ageText, nextDate, observeTasks, triageItems, type TriageItem } from "../src/domain/triage";
import { addDays, startOfToday, ymd } from "../src/lib/dates";
import type { Task } from "../src/lib/types";

const day = (n: number) => ymd(addDays(startOfToday(), n));
const task = (id: string, due: string | null, extra: Partial<Task["due"] & object> = {}) =>
  ({ id, content: id, project_id: "p", priority: 1, due: due === null ? null : { date: due, ...extra } }) as Task;
const item = (days: number, moves = 0): TriageItem => ({ task: task("x", day(-days)), days, moves, recurring: false });
const groupOf = (x: TriageItem) => TRIAGE_GROUPS.filter((g) => g.test(x)).map((g) => g.key);

// ---------- triageItems ----------

test("triage: a task 2+ days overdue waits for a decision; 1 day overdue, today and undated ones don't", () => {
  const r = triageItems([task("two", day(-2)), task("one", day(-1)), task("today", day(0)), task("none", null)]);
  assert.deepEqual(r.map((x) => x.task.id), ["two"]);
  assert.equal(r[0].days, 2);
  assert.equal(r[0].moves, 0);
});

test("triage: a task that slipped 3 times waits even when it isn't overdue; 2 slips isn't enough", () => {
  const r = triageItems([task("slipped", day(0)), task("almost", day(0))], { slipped: { due: day(0), moves: SLIP_LIMIT }, almost: { due: day(0), moves: SLIP_LIMIT - 1 } });
  assert.deepEqual(r.map((x) => x.task.id), ["slipped"]);
  assert.equal(r[0].moves, 3);
});

test("triage: oldest first, then most slipped", () => {
  const ts = [task("a", day(-3)), task("b", day(-10)), task("c", day(-3)), task("d", day(0))];
  const r = triageItems(ts, { c: { due: day(-3), moves: 4 }, d: { due: day(0), moves: 5 } });
  assert.deepEqual(r.map((x) => x.task.id), ["b", "c", "a", "d"]);
});

test("triage: repeating tasks are flagged as recurring", () => {
  const r = triageItems([task("r", day(-5), { is_recurring: true, string: "every day" }), task("o", day(-5))]);
  assert.deepEqual(r.map((x) => [x.task.id, x.recurring]), [["r", true], ["o", false]]);
});

test("triage: a timed due counts by its day", () => {
  const r = triageItems([task("t", `${day(-2)}T09:30:00`)]);
  assert.equal(r[0].days, TRIAGE_DAYS);
});

// ---------- observeTasks ----------

test("slips: a task seen for the first time is remembered with no slips", () => {
  const m = observeTasks({}, [task("a", day(1))]);
  assert.deepEqual(m, { a: { due: day(1), moves: 0 } });
});

test("slips: nothing changed means null (so nothing is saved)", () => {
  assert.equal(observeTasks({ a: { due: day(1), moves: 0 } }, [task("a", day(1))]), null);
});

test("slips: pushing a task that was already due to a later date counts one slip", () => {
  const m = observeTasks({ a: { due: day(0), moves: 1 }, b: { due: day(-4), moves: 0 } }, [task("a", day(1)), task("b", day(2))]);
  assert.deepEqual(m, { a: { due: day(1), moves: 2 }, b: { due: day(2), moves: 1 } });
});

test("slips: moving a task that wasn't due yet, or moving it earlier, isn't a slip", () => {
  const m = observeTasks({ later: { due: day(3), moves: 1 }, earlier: { due: day(0), moves: 2 } }, [task("later", day(7)), task("earlier", day(-1))]);
  assert.deepEqual(m, { later: { due: day(7), moves: 1 }, earlier: { due: day(-1), moves: 2 } });
});

test("slips: a timed due is compared by its date", () => {
  assert.equal(observeTasks({ a: { due: day(0), moves: 0 } }, [task("a", `${day(0)}T15:00:00`)]), null);
  assert.deepEqual(observeTasks({ a: { due: day(0), moves: 0 } }, [task("a", `${day(1)}T15:00:00`)]), { a: { due: day(1), moves: 1 } });
});

test("slips: repeating and undated tasks are never tracked", () => {
  assert.equal(observeTasks({}, [task("r", day(0), { is_recurring: true }), task("n", null)]), null);
});

test("slips: the input memory isn't changed", () => {
  const mem = { a: { due: day(0), moves: 0 } };
  observeTasks(mem, [task("a", day(1))]);
  assert.deepEqual(mem, { a: { due: day(0), moves: 0 } });
});

test("slips: with a complete list, tasks no longer there are forgotten; with a partial list they're kept", () => {
  const mem = { gone: { due: day(0), moves: 2 }, here: { due: day(1), moves: 0 } };
  assert.equal(observeTasks(mem, [task("here", day(1))]), null);
  assert.deepEqual(observeTasks(mem, [task("here", day(1))], true), { here: { due: day(1), moves: 0 } });
});

test("slips: a repeating task that's still there isn't forgotten on a complete pass", () => {
  const mem = { r: { due: day(0), moves: 1 } };
  assert.equal(observeTasks(mem, [task("r", day(1), { is_recurring: true })], true), null);
});

// ---------- groups and wording ----------

test("groups: every item lands in exactly one group, at each boundary", () => {
  const cases: [TriageItem, string][] = [
    [item(0, 3), "slip"], [item(1, 5), "slip"],
    [item(2), "week"], [item(7), "week"], [item(2, 4), "week"],
    [item(8), "month"], [item(31), "month"],
    [item(32), "half"], [item(183), "half"],
    [item(184), "old"], [item(1000), "old"],
  ];
  for (const [x, key] of cases) assert.deepEqual(groupOf(x), [key], `${x.days} days, ${x.moves} moves`);
});

test("ageText: days, then weeks, months and years", () => {
  const cases: [number, string][] = [
    [0, "due today"], [2, "2 days overdue"], [13, "13 days overdue"],
    [14, "2 weeks overdue"], [59, "8 weeks overdue"],
    [60, "2 months overdue"], [364, "12 months overdue"],
    [365, "1 year overdue"], [548, "1.5 years overdue"], [730, "2 years overdue"],
  ];
  for (const [d, s] of cases) assert.equal(ageText(item(d)), s);
});

// ---------- nextDate ----------

function on(date: Date, fn: () => void) {
  mock.timers.enable({ apis: ["Date"], now: date });
  try { fn(); } finally { mock.timers.reset(); }
}

test("nextDate: from a Wednesday, tomorrow is Thursday, the weekend is Saturday, next week is Monday", () => {
  on(new Date(2026, 11, 2, 15), () => {
    assert.equal(nextDate("tomorrow"), "2026-12-03");
    assert.equal(nextDate("weekend"), "2026-12-05");
    assert.equal(nextDate("nextweek"), "2026-12-07");
  });
});

test("nextDate: on a Saturday the weekend means next Saturday; on a Monday next week means the following Monday", () => {
  on(new Date(2026, 11, 5, 9), () => assert.equal(nextDate("weekend"), "2026-12-12"));
  on(new Date(2026, 10, 30, 9), () => assert.equal(nextDate("nextweek"), "2026-12-07"));
});

test("nextDate: on a Sunday, the weekend is the coming Saturday and next week is tomorrow", () => {
  on(new Date(2026, 11, 6, 9), () => {
    assert.equal(nextDate("weekend"), "2026-12-12");
    assert.equal(nextDate("nextweek"), "2026-12-07");
  });
});

test("nextDate: tomorrow crosses the month and year", () => {
  on(new Date(2026, 11, 31, 23, 30), () => assert.equal(nextDate("tomorrow"), "2027-01-01"));
});
