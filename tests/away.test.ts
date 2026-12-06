// 6.4 Time away (domain/away.ts): days away plan as days off, streaks step over them, the days already away are kept
// when a stay ends early or is replaced, and what the engine is told.
import test from "node:test";
import assert from "node:assert/strict";
import { awayDays, awayOn, awayToTell, currentStay, endStay, isWorkDay, stayLabel, stayProblem, withAway, PAST_KEPT } from "../src/domain/away";
import { PLANNER_DEFAULTS, workBand } from "../src/domain/planner";
import { habitStreak, streak } from "../src/domain/progress";
import { capacity, type RecordDay } from "../src/domain/record";
import type { Config, DayRecord, PlannerSettings, TimeAway } from "../src/lib/types";

const NOW = new Date(2026, 11, 21, 9, 0);   // Monday 21 December 2026, 9 AM, Los Angeles
const clock = (t: import("node:test").TestContext) => t.mock.timers.enable({ apis: ["Date"], now: NOW });
const day = (n: number) => { const d = new Date(2026, 11, 21 + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const TODAY = day(0);
const trip: TimeAway = { from: day(-4), to: day(12), habits: ["h1"] };
const cfg = (p: Partial<PlannerSettings>): PlannerSettings => ({ ...PLANNER_DEFAULTS, ...p });

test("a weekday away has no work hours; the same weekday at home does", () => {
  const c = cfg({ away: trip });
  assert.equal(workBand(c, NOW), null);
  assert.equal(isWorkDay(c, NOW), false);
  assert.deepEqual(workBand(c, new Date(2027, 0, 4, 9)), [7 * 60, 15 * 60], "the Monday after the trip is a work day again");
  assert.equal(isWorkDay(cfg({}), NOW), true);
  assert.equal(isWorkDay(cfg({ awayPast: [{ from: TODAY, to: TODAY }] }), NOW), false, "an earlier stay counts too");
});

test("what you usually finish on a day away is read from days off", () => {
  const rows: RecordDay[] = [1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6, 0].map((weekday, i) => ({
    day: `2026-11-${String(i + 1).padStart(2, "0")}`, weekday, planned: 3, done: 3, plannedMin: 100, doneMin: weekday === 0 || weekday === 6 ? 200 : 60, committed: 1, committedDone: 1,
  }));
  assert.equal(capacity(rows, cfg({}), NOW)?.kind, "work");
  assert.equal(capacity(rows, cfg({ away: trip }), NOW)?.kind, "off");
});

test("streaks step over days away", (t) => {
  clock(t);
  // Shutdowns before the trip, nothing since it began (four days): the streak waits.
  const history: Record<string, DayRecord> = { [day(-5)]: { planned: [], shutdown: true }, [day(-6)]: { planned: [], shutdown: true } };
  const away = { history, planner: { away: trip } } as unknown as Config;
  const home = { history } as unknown as Config;
  assert.equal(streak(away, "shutdown"), 2);
  assert.equal(streak(home, "shutdown"), 0);
  assert.equal(habitStreak(away, []).atRisk, false);
  assert.equal(awayDays(away).size, 17);
});

test("back early keeps the days already away; a stay not begun simply goes", () => {
  const p = endStay({ away: trip }, TODAY);
  assert.equal(p.away, null);
  assert.deepEqual(p.awayPast, [{ from: trip.from, to: day(-1) }]);
  assert.equal(awayOn(p, day(-1)), true);
  assert.equal(awayOn(p, TODAY), false);
  const later: TimeAway = { from: day(3), to: day(5), habits: [] };
  assert.deepEqual(endStay({ away: later }, TODAY).awayPast, []);
  const next = withAway({ away: { ...trip, to: day(-2) } }, later, TODAY);
  assert.deepEqual(next.away, later);
  assert.deepEqual(next.awayPast, [{ from: trip.from, to: day(-2) }], "a stay that's over is kept whole");
  let many: Partial<PlannerSettings> = {};
  for (let i = 0; i < PAST_KEPT + 3; i++) many = withAway({ ...many, away: { from: day(-30 + i), to: day(-30 + i), habits: [] } }, null, TODAY);
  assert.equal(many.awayPast?.length, PAST_KEPT);
});

test("the current stay is the one not over yet", () => {
  assert.deepEqual(currentStay({ away: trip }, TODAY), trip);
  assert.equal(currentStay({ away: trip }, day(13)), null);
  assert.equal(currentStay({}, TODAY), null);
});

test("a range can be saved when it's real, in order, not over and at most a year", () => {
  assert.equal(stayProblem(day(1), day(3), TODAY), null);
  assert.equal(stayProblem(day(-3), day(3), TODAY), null, "a stay already begun can still change");
  assert.match(stayProblem("", day(3), TODAY) ?? "", /both/);
  assert.match(stayProblem(day(3), day(1), TODAY) ?? "", /before/);
  assert.match(stayProblem(day(-5), day(-1), TODAY) ?? "", /over/);
  assert.match(stayProblem(day(1), day(400), TODAY) ?? "", /year/);
});

test("the engine is told only when it says something else", () => {
  assert.equal(awayToTell(trip, { ...trip, habits: ["h1"] }), undefined);
  assert.equal(awayToTell(null, undefined), undefined);
  assert.deepEqual(awayToTell(trip, null), trip);
  assert.equal(awayToTell(null, trip), null);
  assert.deepEqual(awayToTell({ ...trip, habits: ["h1", "h2"] }, trip), { ...trip, habits: ["h1", "h2"] });
});

test("stayLabel names the days", () => {
  assert.match(stayLabel(trip), /Dec 17.*Jan 2/);
  assert.doesNotMatch(stayLabel({ from: TODAY, to: TODAY }), /–/);
});
