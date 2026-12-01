// What Praxis learns from your history (domain/progress.ts): how long each kind of task really takes, when Deep work
// gets done, how full to make the plan, and the "never miss twice" streak. These feed the planner's durations and fill,
// and mutation testing (docs/mutation-testing.md) found them untested.
import test from "node:test";
import assert from "node:assert/strict";
import { dayStats, effectiveFill, habitStreak, learn, learnedMinutes, recentCommitRate, recordPlan, streak, timeSense, HISTORY_KEEP } from "../src/domain/progress";
import { PLANNER_DEFAULTS } from "../src/domain/planner";
import type { Config, DayRecord, PlannedItem, Sample, Task } from "../src/lib/types";

// Saturday 28 November 2026, 20:00, Los Angeles.
const NOW = new Date(2026, 10, 28, 20, 0);
const clock = (t: import("node:test").TestContext) => t.mock.timers.enable({ apis: ["Date"], now: NOW });
const cfg = { ...PLANNER_DEFAULTS };
const day = (n: number) => { const d = new Date(2026, 10, 28 - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const item = (id: string, committed = true, wp = 2): PlannedItem => ({ id, content: id, wp, project: "p", committed });
const done = (id: string, daysAgo: number, hour = 12, labels: string[] = []): Task =>
  ({ id, content: id, project_id: "p", priority: 1, labels, due: null, completed_at: new Date(2026, 10, 28 - daysAgo, hour, 0).toISOString() });
const config = (history: Record<string, DayRecord>) => ({ history } as unknown as Config);
const samples = (wp: number, ratios: number[]): Sample[] => ratios.map((r) => ({ wp, est: 60, actual: 60 * r, at: "2026-11-01" }));

test("learn: each effort level's real/estimated ratio, from five samples on, rounded to 5% and kept within 0.75–1.5", () => {
  const l = learn(cfg, [...samples(3, [1.2, 1.3, 1.4, 1.1, 1.25]), ...samples(1, [0.5, 0.5, 0.5, 0.5, 0.5]), ...samples(2, [3, 3, 3, 3])]);
  assert.deepEqual(l.factor, { 1: 0.75, 2: 1, 3: 1.25 }, "deep: median 1.25; light: floored at 0.75; medium: only four samples");
  assert.equal(l.samples, 14);
  assert.equal(learn(cfg, samples(2, [2, 2, 2, 2, 2])).factor[2], 1.5, "capped at 1.5");
  assert.equal(learn(cfg, samples(2, [1.01, 1.02, 1.03, 1.04, 1.06])).factor[2], 1.05, "the median (1.03) to the nearest 5%");
  assert.equal(learn(cfg, samples(2, [1, 1, 1.2, 1.3, 1.4, 2])).factor[2], 1.2, "an even count takes the lower middle");
  assert.equal(learn(cfg, [...samples(2, [2, 2, 2, 2]), { wp: 2, est: 0, actual: 50, at: "x" }]).factor[2], 1, "a sample with no estimate doesn't count");
});

test("learn: the best two-hour window for Deep work, an hour before most Deep tasks get finished", (t) => {
  clock(t);
  const deep = (n: number, hour: number) => Array.from({ length: n }, (_, i) => done(`d${hour}${i}`, i + 1, hour, ["deep"]));
  const l = learn(cfg, [], [...deep(3, 11), ...deep(2, 12), ...deep(2, 16), done("medium", 1, 9), done("old", 40, 9, ["deep"])]);
  assert.deepEqual([l.deepHour, l.deepEvents], [10 * 60, 7], "11:00–13:00 holds five: the window starts at 10:00");
  assert.deepEqual([learn(cfg, [], deep(4, 11)).deepHour, learn(cfg, [], deep(4, 11)).deepEvents], [null, 4], "fewer than five: nothing learned");
  assert.equal(learn(cfg, [], deep(5, 0)).deepHour, 0, "never before midnight");
});

test("learnedMinutes: a task's block scaled by its level's factor, to 5 minutes, at least 10", () => {
  const l = { factor: { 1: 0.75, 2: 1, 3: 1.25 }, samples: 15, deepHour: null, deepEvents: 0 };
  const task = (min: number, labels: string[] = []): Task => ({ id: "t", content: "t", project_id: "p", priority: 1, labels, due: null, duration: { amount: min, unit: "minute" } });
  assert.equal(learnedMinutes(task(60, ["deep"]), cfg, l), 75);
  assert.equal(learnedMinutes(task(50, ["deep"]), cfg, l), 65, "62.5 → 65");
  assert.equal(learnedMinutes(task(10, ["light"]), cfg, l), 10, "7.5 → at least 10");
  assert.equal(learnedMinutes(task(60, ["deep"]), cfg, null), 60, "nothing learned: as planned");
});

test("effectiveFill: fuller after a good week (to 85%), lighter after a hard one (to 45%), only with three planned days", (t) => {
  clock(t);
  const week = (doneOf: number[]) => config(Object.fromEntries(doneOf.map((_, i) => [day(i + 1), { planned: [item(`a${i}`), item(`b${i}`)] }])));
  const finished = (doneOf: number[]) => doneOf.flatMap((n, i) => [done(`a${i}`, i + 1), done(`b${i}`, i + 1)].slice(0, n));
  const fill = (doneOf: number[], c = cfg) => effectiveFill(c, week(doneOf), finished(doneOf));
  assert.equal(recentCommitRate(week([2, 2, 1]), finished([2, 2, 1])), 5 / 6);
  assert.deepEqual(fill([2, 2, 1]).fill, 70, "83%: fill 60 → 70");
  assert.match(fill([2, 2, 1]).why, /83%.*fuller/);
  assert.equal(fill([2, 2, 1], { ...cfg, fill: 80 }).fill, 85, "never past 85");
  assert.equal(fill([2, 1, 1, 1, 2]).fill, 60, "70%: as set");
  assert.equal(fill([2, 2, 2, 2, 0]).fill, 70, "exactly 80%: fuller")
  assert.deepEqual(fill([1, 1, 1, 0]).fill, 50, "3 of 8: lighter");
  assert.equal(fill([1, 1, 1, 0], { ...cfg, fill: 50 }).fill, 45, "never under 45");
  assert.equal(fill([2, 2, 0, 0]).fill, 60, "exactly 50%: as set");
  assert.deepEqual(fill([0, 0]), { fill: 60, why: "" }, "two planned days aren't enough");
  assert.deepEqual(fill([0, 0, 0], { ...cfg, adaptive: false }), { fill: 60, why: "" }, "adaptive off");
});

test("habitStreak: a day counts with one committed thing done, a tiny version or a shutdown; two misses in a row end it", (t) => {
  clock(t);
  const h: Record<string, DayRecord> = {
    [day(1)]: { planned: [item("y")] },                         // done (below)
    [day(2)]: { planned: [item("m", true)] },                   // missed
    [day(3)]: { planned: [], shutdown: true },
    [day(4)]: { planned: [], tinyDone: ["x"] },
    [day(5)]: { planned: [item("u", false)] },                  // only an uncommitted task done: missed
    [day(6)]: { planned: [] },                                  // missed: second in a row
    [day(7)]: { planned: [], shutdown: true },
  };
  const s = habitStreak(config(h), [done("y", 1), done("u", 5)]);
  assert.deepEqual(s, { days: 3, todayDone: false, atRisk: false }, "yesterday, then a miss, then two days; then two misses");
  const today = habitStreak(config({ ...h, [day(0)]: { planned: [], shutdown: true } }), [done("y", 1)]);
  assert.deepEqual([today.days, today.todayDone], [4, true], "today counts once earned");
  const risk = habitStreak(config({ [day(2)]: { planned: [], shutdown: true }, [day(1)]: { planned: [] } }), []);
  assert.deepEqual(risk, { days: 1, todayDone: false, atRisk: true }, "yesterday missed: today keeps it alive");
  assert.deepEqual(habitStreak(config({}), []), { days: 0, todayDone: false, atRisk: false });
  assert.equal(streak(config({ [day(0)]: { planned: [], shutdown: true }, [day(1)]: { planned: [] }, [day(2)]: { planned: [], shutdown: true }, [day(3)]: { planned: [] }, [day(4)]: { planned: [] }, [day(5)]: { planned: [], shutdown: true } }), "shutdown"), 2);
});

test("recordPlan: merges a second plan the same day, marks a commitment, and keeps 70 days", (t) => {
  clock(t);
  const old = day(HISTORY_KEEP + 1), kept = day(HISTORY_KEEP);
  let h = recordPlan({ [old]: { planned: [] }, [kept]: { planned: [] } }, day(0), [item("a", false), item("b", false)]);
  h = recordPlan(h, day(0), [{ ...item("a", true), start: 600 }], true);
  assert.deepEqual(h[day(0)].planned.map((p) => [p.id, p.committed, p.start]), [["a", true, 600], ["b", false, undefined]]);
  assert.equal(h[day(0)].committedAt, NOW.toISOString());
  assert.equal(h[old], undefined, "older than 70 days: dropped");
  assert.ok(h[kept], "70 days: kept");
  assert.equal(recordPlan({}, day(0), []).committedAt, undefined);
});

test("dayStats: planned, done, committed and extra per day", (t) => {
  clock(t);
  const h = config({ [day(1)]: { planned: [item("a"), item("b", false), item("c")], tinyDone: ["c"] } });
  const s = dayStats(h, [done("a", 1), done("b", 2), done("x", 1)], 3);
  assert.deepEqual(s.map((d) => d.day), [day(2), day(1), day(0)]);
  assert.deepEqual(s[1], { day: day(1), planned: 3, plannedDone: 2, committed: 2, committedDone: 2, extra: 1 }, "c's tiny version counts; b was done a day late; x was extra");
  assert.deepEqual(s[2], { day: day(0), planned: 0, plannedDone: 0, committed: 0, committedDone: 0, extra: 0 });
  assert.equal(s[0].extra, 1, "b, done on a day with no plan for it: an extra");
});

test("timeSense: the typical miss and lean of your guesses, and whether they're getting better", () => {
  const g = (guess: number, actual: number): Sample => ({ wp: 2, est: guess, actual, guess, at: "x" });
  assert.equal(timeSense([]), null);
  assert.equal(timeSense([{ wp: 2, est: 30, actual: 30, at: "x" }, g(30, 2)]), null, "no guess, or under 3 minutes: ignored");
  const s = timeSense([g(10, 20), g(10, 15), g(10, 5)])!;
  assert.deepEqual([s.n, s.miss, s.lean, s.improving], [3, 0.5, 0.5, null], "misses 100%, 50%, 50%: median 50%, leaning long");
  const better = timeSense([g(10, 20), g(10, 20), g(10, 20), g(10, 11), g(10, 11), g(10, 11)])!;
  assert.deepEqual([better.miss, better.improving], [0.55, true], "even count: the mean of the middle two; recent misses smaller");
  assert.equal(timeSense([g(10, 11), g(10, 11), g(10, 11), g(10, 20), g(10, 20), g(10, 20)])!.improving, false);
  assert.equal(timeSense(Array.from({ length: 20 }, () => g(10, 20)), 12)!.n, 12, "only the latest twelve");
});
