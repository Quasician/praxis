// The combined app's Progress side list (src/domain/progressSections.ts): a line per section, from Arete's side.
import test from "node:test";
import assert from "node:assert/strict";
import { sectionLines, serviceState, weekRecap } from "../src/domain/progressSections";
import type { AreteHabit, AreteToday } from "../src/domain/arete";
import type { AreteTraining } from "../src/domain/training";

const habit = (o: Partial<AreteHabit>): AreteHabit => ({ id: "h", name: "Row", kind: "row", context: "body", taskIds: [], scheduledToday: true, doneToday: "none",
  fullMinutes: 25, minimumMinutes: 5, minimum: "Just 5 minutes: Row", stage: "building", strength: 0.4, dontMissTwice: false, last: null, ...o });
const arete = (o: Partial<AreteToday> = {}): AreteToday => ({ version: 1, appVersion: "0.33.0", writtenAt: "", date: "2026-12-09", habits: [], sessions: [],
  food: { meals: 0 }, program: null, routines: [], readiness: null, ...o });

test("habits: done of due today, then what needs keeping first or how many have stuck", () => {
  const a = arete({ habits: [habit({ doneToday: "full" }), habit({ id: "b", stage: "sticking" }), habit({ id: "c", scheduledToday: false, stage: "formed" })] });
  assert.equal(sectionLines(a, null, "2026-12-09").habits, "1 of 2 done today · 2 sticking or formed");
  const k = arete({ habits: [habit({ doneToday: "minimum" })], week: { weekStart: "2026-11-30", keptRate: 0.5, slipped: null, habits: [], suggestions: [],
    keeping: [{ name: "Row", state: "slipping", quietDays: 3 }] } });
  assert.equal(sectionLines(k, null, "2026-12-09").habits, "1 of 1 done today · 1 to keep first");
  assert.equal(sectionLines(arete({ habits: [habit({ scheduledToday: false, stage: "starting" })] }), null, "2026-12-09").habits, "None due today");
  assert.equal(sectionLines(arete(), null, "2026-12-09").habits, undefined, "no habits, nothing to say");
});

test("sleep, body and food come from the week's body; connections count the syncs", () => {
  const a = arete({ food: { meals: 2 }, sync: { hevy: { ok: true, at: "", message: "" }, garmin: { ok: false, at: "", message: "Key expired" } },
    week: { weekStart: "2026-11-30", keptRate: null, slipped: null, habits: [], suggestions: [], body: { partial: false, activeMinutes: 120, activeGoal: 150,
      workoutsDone: 3, workoutsPlanned: 4, sleep: { nights: 7, avgMinutes: 444, atGoal: 5, goal: 450 }, weight: { trend: 181.44, change: -0.4, units: "lb" },
      food: { days: 5, kcal: 2150, proteinG: 140 } } } });
  const l = sectionLines(a, null, "2026-12-09");
  assert.equal(l.sleep, "7h 24m a night · 5 of 7 at your goal");
  assert.equal(l.body, "181.4 lb · −0.4 a week");
  assert.equal(l.food, "2 meals logged today · about 2,150 kcal a day");
  assert.equal(l.connections, "1 sync failing");
  assert.equal(sectionLines(arete({ sync: { hevy: { ok: true, at: "", message: "" } } }), null, "2026-12-09").connections, undefined, "nothing to say while every sync works");
  const flat = sectionLines(arete({ week: { ...a.week!, body: { ...a.week!.body!, weight: { trend: 80, change: 0, units: "kg" } } } }), null, "2026-12-09");
  assert.equal(flat.body, "80.0 kg · ±0.0 a week");
  assert.equal(sectionLines(arete({ food: { meals: 1 } }), null, "2026-12-09").food, "1 meal logged today");
  assert.equal(sectionLines(null, null, "2026-12-09").sleep, undefined);
});

test("training: sessions since Monday against the weekly plan, and the program's week", () => {
  const t: AreteTraining = { plan: [["lift"], ["row"], [], ["lift"], ["row"], [], []], program: null, days: [
    { date: "2026-12-06", sleepMinutes: null, planned: [], sessions: [{ kind: "row", minutes: 30, hard: false }] },   // Sunday: last week
    { date: "2026-12-07", sleepMinutes: null, planned: ["lift"], sessions: [{ kind: "lift", minutes: 50, hard: true }] },
    { date: "2026-12-08", sleepMinutes: null, planned: ["row"], sessions: [{ kind: "row", minutes: 30, hard: false }] },
  ] };
  assert.equal(sectionLines(null, t, "2026-12-09").training, "2 of 4 sessions this week");
  assert.equal(sectionLines(arete({ program: { name: "Base block", kind: "row", week: 3, weeks: 8 } }), t, "2026-12-07").training, "1 of 4 sessions this week · Base block, week 3 of 8");
  assert.equal(sectionLines(null, { ...t, plan: [[], [], [], [], [], [], []] }, "2026-12-09").training, "2 sessions this week");
});

test("a service is fine, failing, or not heard from", () => {
  const sync = { hevy: { ok: true, at: "", message: "" }, garmin: { ok: false, at: "", message: "" } };
  assert.equal(serviceState(sync, "hevy"), "ok");
  assert.equal(serviceState(sync, "garmin"), "failed");
  assert.equal(serviceState(sync, "withings"), "none");
  assert.equal(serviceState(undefined, "hevy"), "none");
  assert.equal(serviceState(sync, "claude"), "none");
});

test("the week recap: sessions against the plan, the week's sleep and the weight trend, each only with data", () => {
  const t: AreteTraining = { plan: [["lift"], ["row"], [], ["lift"], [], [], []], program: null, days: [
    { date: "2026-12-07", sleepMinutes: null, planned: ["lift"], sessions: [{ kind: "lift", minutes: 50, hard: true }] },
  ] };
  const a = arete({ week: { weekStart: "2026-11-30", keptRate: null, slipped: null, habits: [], suggestions: [], body: { partial: false, activeMinutes: 0,
    activeGoal: 150, workoutsDone: 0, workoutsPlanned: 0, sleep: { nights: 6, avgMinutes: 423, atGoal: 2, goal: 450 }, weight: { trend: 181.44, change: 0.2, units: "lb" }, food: null } } });
  assert.deepEqual(weekRecap(a, t, "2026-12-09"), [
    { key: "sessions", b: "1 of 3", rest: "sessions" }, { key: "sleep", b: "7h 03m", rest: "a night" }, { key: "weight", b: "181.4 lb", rest: "+0.2 a week" },
  ]);
  assert.deepEqual(weekRecap(null, { ...t, plan: [[], [], [], [], [], [], []] }, "2026-12-09"), [{ key: "sessions", b: "1", rest: "session" }]);
  assert.deepEqual(weekRecap(arete({ week: { ...a.week!, body: { ...a.week!.body!, sleep: null, weight: { trend: 80, change: null, units: "kg" } } } }), null, "2026-12-09"),
    [{ key: "weight", b: "80.0 kg", rest: "trend" }]);
  assert.deepEqual(weekRecap(null, null, "2026-12-09"), []);
});
