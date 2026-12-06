// The Lean models in lean/ are proved correct (see lean/README.md). This checks that the TypeScript the app runs gives
// the same answers as those models on every example in tests/lean-vectors.json, which `lake exe vectors` prints. CI
// regenerates the file from the models and fails if it changed without being committed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { buildPlan, carve, fitsIn, PLANNER_DEFAULTS, subtractBusy } from "../src/domain/planner";
import { nextDate } from "../src/domain/triage";
import { spreadOver } from "../src/domain/week";
import { overload } from "../src/domain/load";
import { addDays, fromYmd, ymd } from "../src/lib/dates";
import type { Task } from "../src/lib/types";

type Iv = [number, number];
const vectors = JSON.parse(fs.readFileSync("tests/lean-vectors.json", "utf8")) as {
  subtractBusy: [number, number, Iv[], Iv[]][];
  fitsIn: [Iv[], number, Iv[] | null, [number, number, number][]][];
  carve: [Iv[], number, number, number, number, Iv[]][];
  plan: [number, number, Iv | null, number, number, number[], [number, number, number][], number[]][];
  nextDate: ["tomorrow" | "weekend" | "nextweek", number, number][];
  spread: [[number, number, number, number][], [number, number][], boolean, [number, number][], number[]][];
  overload: [number, [number, number, boolean][], [number, number[]] | null][];
};

test("free time matches the proved Lean model", () => {
  assert.ok(vectors.subtractBusy.length > 500);
  for (const [from, to, busy, want] of vectors.subtractBusy) {
    assert.deepEqual(subtractBusy(from, to, busy), want, JSON.stringify([from, to, busy]));
  }
});

test("where a task fits matches the proved Lean model", () => {
  assert.ok(vectors.fitsIn.length > 100);
  for (const [free, dur, allowed, want] of vectors.fitsIn) {
    assert.deepEqual(fitsIn(free, dur, allowed).map((f) => [f.slot, f.a, f.z]), want, JSON.stringify([free, dur, allowed]));
  }
});

test("carving out a placed task matches the proved Lean model", () => {
  assert.ok(vectors.carve.length > 100);
  for (const [free, slot, start, dur, gap, want] of vectors.carve) {
    assert.deepEqual(carve(free, slot, start, dur, gap), want, JSON.stringify([free, slot, start, dur, gap]));
  }
});

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

test("the auto-planner's plain case matches the proved Lean model", () => {
  assert.ok(vectors.plan.length > 1000);
  // A Monday, planned from midnight, so the whole day is ahead. No windows, contexts, learning or peak hours: the
  // earliest place for each task, in the order given (they all rank the same).
  const now = new Date(2026, 0, 5);
  for (const row of vectors.plan) {
    const [lo, hi, work, gap, fill, durs, items, unplaced] = row;
    const cfg = {
      ...PLANNER_DEFAULTS, dayStart: hhmm(lo), dayEnd: hhmm(hi), gap, fill, milestoneSteps: 0, learn: false,
      workDays: work ? [1] : [], workStart: hhmm(work ? work[0] : 0), workEnd: hhmm(work ? work[1] : 0), afterWork: 0,
    };
    const today = durs.map((d, i): Task => ({ id: `t${i}`, content: `t${i}`, project_id: "p", priority: 1, labels: [],
      due: { date: "2026-01-05" }, duration: { amount: d, unit: "minute" } } as Task));
    const plan = buildPlan({ cfg, today, events: [], active: [], tray: new Set(), slips: () => 0, now });
    const label = JSON.stringify(row);
    const want = [...items].sort((x, y) => x[1] - y[1]);
    assert.deepEqual(plan.items.map((it) => [+it.task.id.slice(1), it.start, it.dur]), want, label);
    assert.deepEqual(plan.unplaced.map((c) => +c.task.id.slice(1)), unplaced, label);
  }
});

test("quick reschedule dates match the proved Lean model, on every weekday, across clock changes", () => {
  assert.equal(vectors.nextDate.length, 21);
  // Weeks starting on a Sunday: an ordinary one, and the ones where the clocks go forward and back in Los Angeles.
  for (const sunday of [new Date(2026, 0, 4), new Date(2026, 2, 8), new Date(2026, 10, 1)]) {
    for (const [choice, dow, days] of vectors.nextDate) {
      for (const hour of [0, 1, 12, 23]) {
        const now = addDays(sunday, dow);
        now.setHours(hour, 30);
        const got = nextDate(choice, now);
        assert.equal(got, ymd(addDays(now, days)), `${choice} from ${ymd(now)} ${hour}:30`);
        assert.equal(Math.round((+fromYmd(got) - +fromYmd(ymd(now))) / 864e5), days);
      }
    }
  }
});

test("spreading tasks over the week matches the proved Lean model", () => {
  assert.ok(vectors.spread.length > 2000);
  for (const row of vectors.spread) {
    const [days, tasks, force, placed, homeless] = row;
    const info = days.map(([cap, load, deep, deepMax], i) => ({ key: `d${i}`, cap, load, deep, deepMax }));
    const before = JSON.stringify(info);
    const got = spreadOver(info, tasks.map(([dur, wp], i) => ({ task: i, dur, wp })), force);
    const label = JSON.stringify(row);
    assert.deepEqual(got.placed.map(([t, key]) => [t, +key.slice(1)]), placed, label);
    assert.deepEqual(got.homeless, homeless, label);
    assert.equal(JSON.stringify(info), before, "the days passed in are left as they were");
  }
});

test("the day limit matches the proved Lean model, for each reason a task stays", (t) => {
  assert.ok(vectors.overload.length > 1000);
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 28, 10, 0) });
  const today = ymd(new Date());
  // A task that stays is repeating, due by a deadline today, timed earlier today or a cook day: each reason in turn.
  const stays: Partial<Task>[] = [
    { due: { date: today, is_recurring: true, string: "every day" } as Task["due"] },
    { deadline: { date: today } as Task["deadline"] },
    { due: { date: `${today}T08:00:00` } as Task["due"] },
    { labels: ["cook-day"] },
  ];
  for (const shift of [0, 1, 2, 3]) {
    for (const row of vectors.overload) {
      const [limit, shapes, want] = row;
      const tasks = shapes.map(([dur, pri, keep], i): Task => ({ id: `t${i}`, content: `t${i}`, project_id: "p", priority: pri,
        labels: [], due: { date: today }, duration: { amount: dur, unit: "minute" }, ...(keep ? stays[(i + shift) % stays.length] : {}) } as Task));
      const got = overload(tasks, limit, new Date());
      const label = JSON.stringify(row);
      if (!want) { assert.equal(got, null, label); continue; }
      assert.ok(got, label);
      assert.equal(got.load, want[0], label);
      assert.equal(got.limit, limit, label);
      assert.deepEqual(got.move.map((x) => +x.id.slice(1)), want[1], label);
    }
  }
});
