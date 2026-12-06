// Progress's overview (src/domain/progressOverview.ts): each tile's headline and chart, from made-up data.
import test from "node:test";
import assert from "node:assert/strict";
import { booksByMonth, foodTile, habitCells, habitsTile, trainingWeeks, readingTimeline, sessionsByWeek, hm, lastDays, planningTile, readingTile, signed, sleepTile, trainingTile, weightTile } from "../src/domain/progressOverview";
import type { AreteHabit, AreteToday } from "../src/domain/arete";
import type { AreteTraining } from "../src/domain/training";
import type { DayStat } from "../src/domain/progress";
import type { ReadingPlan } from "../arete/src/shared/reading";

const TODAY = "2026-12-09"; // a Wednesday
const habit = (o: Partial<AreteHabit>): AreteHabit => ({ id: "h", name: "Row", kind: "row", context: "body", taskIds: [], scheduledToday: true, doneToday: "none",
  fullMinutes: 25, minimumMinutes: 5, minimum: "Just 5 minutes: Row", stage: "building", strength: 0.4, dontMissTwice: false, last: null, ...o });
const arete = (o: Partial<AreteToday> = {}): AreteToday => ({ version: 1, appVersion: "0.35.0", writtenAt: "", date: TODAY, habits: [], sessions: [],
  food: { meals: 0 }, program: null, routines: [], readiness: null, ...o });

test("lastDays counts back from today, oldest first, across a month", () => {
  assert.deepEqual(lastDays("2026-12-02", 4), ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
});

test("planning: the share of the plan done each day, and this week's against last week's", () => {
  const day = (d: string, planned: number, plannedDone: number): DayStat => ({ day: d, planned, plannedDone, committed: 0, committedDone: 0, extra: 0 });
  const days = lastDays(TODAY, 14).map((d, i) => (i < 7 ? day(d, 2, 1) : i === 13 ? day(d, 0, 0) : day(d, 4, 3)));
  const t = planningTile(days);
  assert.equal(t.week, 18 / 24);
  assert.equal(t.lastWeek, 0.5);
  assert.equal(t.points.at(-1)?.value, null, "a day with no plan has no bar");
  assert.equal(t.points[0]?.value, 0.5);
  assert.equal(planningTile([]).week, null);
});

test("habits: done of due today, strongest first, upcoming and queued ones left out", () => {
  assert.equal(habitsTile(null), null);
  assert.equal(habitsTile(arete()), null);
  const t = habitsTile(arete({ habits: [
    habit({ name: "Read", strength: 0.8, doneToday: "minimum" }),
    habit({ name: "Row", strength: 0.95, scheduledToday: false }),
    habit({ name: "Piano", strength: 0.3 }),
    habit({ name: "Next", stage: "queued", strength: 0, scheduledToday: false }),
  ], week: { weekStart: "2026-12-07", keptRate: null, slipped: null, habits: [], suggestions: [], keeping: [{ name: "Piano", state: "slipping", quietDays: 3 }] } }));
  assert.ok(t);
  assert.equal(t.due, 2);
  assert.equal(t.done, 1, "the minimum counts");
  assert.equal(t.keepFirst, 1);
  assert.deepEqual(t.bars.map((b) => b.name), ["Row", "Read", "Piano"]);
});

test("training: minutes a day for four weeks, hard days marked, this week's sessions against the plan", () => {
  assert.equal(trainingTile(null, TODAY), null);
  const training: AreteTraining = {
    plan: [["lift"], ["row"], [], ["lift"], [], ["hike"], []], program: null,
    days: [
      { date: "2026-12-06", sleepMinutes: null, planned: [], sessions: [{ kind: "row", minutes: 30, hard: false }] }, // Sunday: last week
      { date: "2026-12-07", sleepMinutes: null, planned: [], sessions: [{ kind: "lift", minutes: 50, hard: true }, { kind: "walk", minutes: null, hard: false }] },
      { date: "2026-12-09", sleepMinutes: null, planned: [], sessions: [{ kind: "row", minutes: 25, hard: false }] },
    ],
  };
  const t = trainingTile(training, TODAY);
  assert.ok(t);
  assert.equal(t.points.length, 28);
  assert.equal(t.points.at(-1)?.value, 25);
  assert.equal(t.points.find((p) => p.date === "2026-12-07")?.value, 70, "a session without a length still shows");
  assert.equal(t.points.find((p) => p.date === "2026-12-08")?.value, null);
  assert.deepEqual([...t.hard], ["2026-12-07"]);
  assert.equal(t.week, 3, "Monday to today");
  assert.equal(t.planned, 4);
  assert.equal(t.minutesWeek, 75);
});

test("sleep: each night, the last seven nights' average against the seven before, and nights at the goal", () => {
  assert.equal(sleepTile([], 450, TODAY), null);
  const nights = lastDays(TODAY, 14).map((date, i) => ({ date, minutes: i < 7 ? 400 : i === 13 ? null : 460 }));
  const t = sleepTile(nights, 450, TODAY);
  assert.ok(t);
  assert.equal(t.points.length, 28);
  assert.equal(t.avg7, 460);
  assert.equal(t.avgBefore, 400);
  assert.equal(t.nights, 6, "a night without a reading isn't counted");
  assert.equal(t.atGoal, 6);
  assert.equal(sleepTile(nights, null, TODAY)?.atGoal, 0);
});

test("weight: the morning trend in your units, its change over a week, and the goal", () => {
  assert.equal(weightTile([], "lb", TODAY, null), null);
  const entries = lastDays(TODAY, 21).map((date, i) => ({ id: i, date, measuredAt: `${date}T07:00:00`, kg: 80 - i * 0.1, fatPct: null, source: "manual" as const }));
  const kg = weightTile(entries, "kg", TODAY, { targetKg: 75, by: "2027-03-01" });
  assert.ok(kg);
  assert.equal(kg.points.length, 90);
  assert.ok(kg.latest !== null && Math.abs(kg.latest - (80 - 1.7)) < 1e-9, `a 7-day average: ${kg.latest}`);
  assert.ok(kg.change !== null && Math.abs(kg.change + 0.7) < 1e-9);
  assert.deepEqual(kg.goal, { value: 75, by: "2027-03-01" });
  const lb = weightTile(entries, "lb", TODAY, null);
  assert.ok(lb?.latest && kg.latest && Math.abs(lb.latest - kg.latest * 2.20462) < 1e-9);
});

test("weight: evening weigh-ins only still draw a trend, of each day's last reading", () => {
  const entries = lastDays(TODAY, 3).flatMap((date, i) => [
    { id: i * 2, date, measuredAt: `${date}T19:00:00`, kg: 81, fatPct: null, source: "manual" as const },
    { id: i * 2 + 1, date, measuredAt: `${date}T21:00:00`, kg: 80 + i, fatPct: null, source: "manual" as const },
  ]);
  const t = weightTile(entries, "kg", TODAY, null);
  assert.ok(t);
  assert.equal(t.latest, 81);
  assert.equal(t.points.filter((p) => p.value !== null).length, 3);
});

test("food: calories a day, today apart from the average", () => {
  assert.equal(foodTile([], TODAY), null);
  const t = foodTile([
    { date: "2026-12-07", kcal: 800, proteinG: 40 }, { date: "2026-12-07", kcal: 1200, proteinG: 60 },
    { date: "2026-12-08", kcal: 1800, proteinG: null }, { date: "2026-12-08", kcal: null, proteinG: 20 },
    { date: TODAY, kcal: 500, proteinG: 30 },
  ], TODAY);
  assert.ok(t);
  assert.equal(t.points.length, 14);
  assert.equal(t.today, 500);
  assert.equal(t.avg, 1900, "today isn't over, so it isn't in the average");
  assert.equal(t.protein, 60);
  assert.equal(t.days, 2);
});

test("reading: one cell per book, round by round, and where the current round stands", () => {
  assert.equal(readingTile(null), null);
  const book = (id: string, round: number, finished: string | null) => ({ id, title: id, type: "fiction" as const, round, rounds: 2, note: null, alongside: null, start: null, finishBy: "2027-01-06", finished });
  const r1 = [book("a", 1, "2026-11-01"), book("b", 1, "2026-11-20")], r2 = [book("c", 2, "2026-12-01"), book("d", 2, null)];
  const plan: ReadingPlan = {
    rounds: [{ n: 1, books: r1, state: "done", start: null, finishBy: null }, { n: 2, books: r2, state: "now", start: null, finishBy: "2027-01-06" }],
    total: 2, current: { n: 2, books: r2, state: "now", start: null, finishBy: "2027-01-06" }, offPlan: [], finished: [], booksInPlan: 4, booksDone: 3, endsOn: "2027-01-06",
  };
  const t = readingTile(plan);
  assert.ok(t);
  assert.equal(t.done, 3);
  assert.equal(t.total, 4);
  assert.deepEqual(t.round, { n: 2, of: 2, finishBy: "2027-01-06", left: 1 });
  assert.deepEqual(t.cells.map((c) => [c.round, c.done, c.now]), [[1, true, false], [1, true, false], [2, true, true], [2, false, true]]);
});

test("words: hours and minutes, and a change with its sign", () => {
  assert.equal(hm(447), "7h 27m");
  assert.equal(hm(60), "1h 00m");
  assert.equal(signed(0.34), "+0.3");
  assert.equal(signed(-1.26), "−1.3");
  assert.equal(signed(0.01), "±0.0");
});

test("reading charts: books a month and sessions a week, oldest first, ending with today's", () => {
  const m = booksByMonth(["2026-12-01", "2026-11-30", "2026-11-02", "2025-12-20", "2026-01-05"], TODAY, 12);
  assert.equal(m.length, 12);
  assert.deepEqual(m.at(-1), { key: "2026-12", n: 1 });
  assert.deepEqual(m.at(-2), { key: "2026-11", n: 2 });
  assert.deepEqual(m[0], { key: "2026-01", n: 1 }, "a year back from December starts in January");
  const w = sessionsByWeek(["2026-12-07", "2026-12-09", "2026-12-06", "2026-11-23"], TODAY, 3);
  assert.deepEqual(w, [{ key: "2026-11-23", n: 1 }, { key: "2026-11-30", n: 1 }, { key: "2026-12-07", n: 2 }]);
});

test("reading timeline: each round's place on the plan's span, and today's", () => {
  assert.equal(readingTimeline(null, TODAY), null);
  const book = (id: string, finished: string | null) => ({ id, title: id, type: "fiction" as const, round: 1, rounds: 3, note: null, alongside: null, start: null, finishBy: null, finished });
  const plan: ReadingPlan = {
    rounds: [
      { n: 1, books: [book("a", "2026-11-20")], state: "done", start: "2026-11-01", finishBy: "2026-11-30" },
      { n: 2, books: [book("b", null)], state: "now", start: "2026-11-30", finishBy: "2026-12-30" },
      { n: 3, books: [book("c", null)], state: "later", start: null, finishBy: null },
    ],
    total: 3, current: null, offPlan: [], finished: [], booksInPlan: 3, booksDone: 1, endsOn: "2026-12-30",
  };
  const t = readingTimeline(plan, TODAY);
  assert.ok(t);
  assert.equal(t.from, "2026-11-01");
  assert.equal(t.to, "2026-12-30");
  assert.deepEqual(t.rows.map((r) => [r.from, r.to].map((x) => Math.round(x * 59))), [[0, 29], [29, 59], [59, 59]], "an undated round sits where the last one ends");
  assert.equal(Math.round((t.today ?? 0) * 59), 38);
  assert.deepEqual(t.rows[0]?.books, [{ title: "a", done: true }]);
  assert.equal(readingTimeline(plan, "2027-02-01")?.today, null);
});

test("training weeks: minutes and sessions a week, training only", () => {
  const w = trainingWeeks([
    { date: "2026-12-07", durationSec: 3000, training: true }, { date: "2026-12-09", durationSec: null, training: true },
    { date: "2026-12-08", durationSec: 1200, training: false }, { date: "2026-12-01", durationSec: 1800, training: true },
  ], TODAY, 2);
  assert.deepEqual(w, [{ key: "2026-11-30", n: 30, sessions: 1 }, { key: "2026-12-07", n: 50, sessions: 2 }]);
});

test("habit cells: kept, the minimum, missed, not planned, and today still open", () => {
  const cells = habitCells([
    { date: "2026-12-06", scheduled: true, level: "full" }, { date: "2026-12-07", scheduled: true, level: "minimum" },
    { date: "2026-12-08", scheduled: true, level: "none" }, { date: "2026-12-08", scheduled: false, level: "none" },
    { date: TODAY, scheduled: true, level: "none" }, { date: TODAY, scheduled: false, level: "full" },
  ], TODAY);
  assert.deepEqual(cells.map((c) => c.cell), ["full", "minimum", "missed", "off", "today", "full"]);
});
