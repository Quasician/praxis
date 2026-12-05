// 5.3 The bridge to Arete: reading Arete's file, matching real workouts to habit blocks, asking Arete to sync, what Praxis
// writes, and the server's side (reading and writing the two files).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { areteTiny, matchWorkouts, parseAreteToday, praxisToday, todaysBlocks, wantSync, engineTickOf, type AreteToday } from "../src/domain/arete";
import { cleanCard, routineFor, startCard, whenText } from "../src/domain/arete";
import { ARETE_LIVE_MS, HANDOVER_WAIT_MS, areteOwner, awaitingArete, staleTicks, withTick } from "../src/domain/arete";
import { bridgePaths, readArete, writePraxis } from "../server/bridge";
import { withWorkoutLength } from "../src/domain/actuals";
import { ymd } from "../src/lib/dates";
import type { Config, Task } from "../src/lib/types";

const at = (h: number, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d; };
const floating = (d: Date) => `${ymd(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:00`;
const task = (id: string, h: number, m: number, min: number): Task => ({ id, content: id, project_id: "p", priority: 1, labels: [], due: { date: floating(at(h, m)), is_recurring: true }, duration: { amount: min, unit: "minute" } });
const TODAY = ymd(new Date());

const file = (o: Record<string, unknown> = {}) => ({
  version: 1, app: "arete", appVersion: "0.12.0", writtenAt: new Date().toISOString(), date: TODAY,
  habits: [
    { id: "h-row", name: "Morning row", kind: "row", context: "body", taskIds: ["t-row"], scheduledToday: true, doneToday: "full", fullMinutes: 25, minimumMinutes: 5, minimum: "Just 5 minutes: Morning row", stage: "building", strength: 0.41, dontMissTwice: false },
    { id: "h-walk", name: "Walk", kind: "walk", context: "body", taskIds: ["t-walk"], scheduledToday: true, doneToday: "none", fullMinutes: 30, minimumMinutes: 10, minimum: "Just 10 minutes: Walk", stage: "starting", strength: 0.1, dontMissTwice: true },
  ],
  sessions: [{ kind: "row", context: "body", source: "concept2", startedAt: at(6, 34).toISOString(), minutes: 31, title: "Zone 2" }],
  food: { meals: 2 },
  ...o,
});
const arete = parseAreteToday(file(), TODAY) as AreteToday;

test("Arete's file is read only for today, and only when it's Arete's; odd entries are dropped", () => {
  assert.equal(arete.habits.length, 2);
  assert.equal(arete.sessions[0].minutes, 31);
  assert.equal(arete.food.meals, 2);
  assert.equal(parseAreteToday(file({ date: "2020-01-01" }), TODAY), null);
  assert.equal(parseAreteToday(file({ app: "praxis" }), TODAY), null);
  assert.equal(parseAreteToday(null, TODAY), null);
  const odd = parseAreteToday(file({ habits: [{ id: 3 }, { id: "x", name: "X", kind: "row", minimum: "m", taskIds: ["a", 2] }], sessions: [{ kind: "row" }] }), TODAY)!;
  assert.deepEqual(odd.habits.map((h) => h.id), ["x"]);
  assert.deepEqual(odd.habits[0].taskIds, ["a"]);
  assert.deepEqual(odd.sessions, []);
});

test("an Arete habit's minimum is its tiny version; other tasks have none from Arete", () => {
  assert.equal(areteTiny("t-row", arete), "Just 5 minutes: Morning row");
  assert.equal(areteTiny("t-other", arete), undefined);
  assert.equal(areteTiny("t-row", null), undefined);
});

test("a real workout answers its habit's block: same kind, near the block's time, one block per workout", () => {
  const now = at(9).getTime();
  const row = { id: "t-row", start: at(6, 30).getTime(), end: at(7, 0).getTime(), min: 30 };
  const walk = { id: "t-walk", start: at(7, 0).getTime(), end: at(7, 30).getTime(), min: 30 };
  const other = { id: "t-other", start: at(6, 30).getTime(), end: at(7, 0).getTime(), min: 30 };
  assert.deepEqual(matchWorkouts([row, walk, other], arete, {}, now), [{ id: "t-row", minutes: 31, why: "From Concept2: Zone 2", src: "Concept2" }]);
  assert.deepEqual(matchWorkouts([row], arete, { "t-row": { o: "skipped", at: "" } }, now), [], "a skip stands");
  assert.deepEqual(matchWorkouts([row], arete, { "t-row": { o: "done", min: 31, at: "", why: "From Concept2: Zone 2", src: "Concept2" } }, now), [], "already from the workout");
  assert.deepEqual(matchWorkouts([row], arete, { "t-row": { o: "done", min: 31, at: "", why: "From Concept2: Zone 2" } }, now), [], "already from the workout (before 5.8)");
  assert.deepEqual(matchWorkouts([row], arete, {}, at(6, 50).getTime()), [], "not before the block ends");
  const evening = { ...row, start: at(18).getTime(), end: at(18, 30).getTime() };
  assert.deepEqual(matchWorkouts([evening], arete, {}, at(20).getTime()), [], "a morning row doesn't answer an evening block");
  const twice = { ...row, id: "t-row-2" };
  const two = { ...arete, habits: [{ ...arete.habits[0], taskIds: ["t-row", "t-row-2"] }] };
  assert.equal(matchWorkouts([row, twice], two, {}, now).length, 1, "one workout, one block");
  const untimed = { ...arete, sessions: [{ ...arete.sessions[0], startedAt: null, minutes: null, source: "manual", title: null }] };
  assert.deepEqual(matchWorkouts([row], untimed, {}, now), [{ id: "t-row", minutes: 30, why: "From Arete", src: "Arete" }], "no start time: the only one that day, at the planned length");
  assert.deepEqual(matchWorkouts([row], untimed, { "t-row": { o: "done", min: 30, at: "" } }, now), [], "your length stands when the workout has none");
});

test("5.8: you answered first; the real workout's length replaces yours when it syncs (Garmin walks too)", () => {
  const now = at(13).getTime();
  const walk = { id: "t-walk", start: at(12, 0).getTime(), end: at(12, 30).getTime(), min: 30 };
  const walked = parseAreteToday(file({ sessions: [{ kind: "walk", context: "body", source: "garmin", startedAt: at(12, 5).toISOString(), minutes: 42, title: "Milpitas Walking" }] }), TODAY)!;
  const mine = { "t-walk": { o: "done" as const, min: 30, at: at(12, 31).toISOString() } };
  assert.deepEqual(matchWorkouts([walk], walked, mine, now), [{ id: "t-walk", minutes: 42, why: "From Garmin: Milpitas Walking", src: "Garmin", correct: true }]);
  assert.deepEqual(matchWorkouts([walk], walked, {}, now), [{ id: "t-walk", minutes: 42, why: "From Garmin: Milpitas Walking", src: "Garmin" }], "unanswered: answered from Garmin");

  const day = TODAY, a = mine["t-walk"];
  const cfg = { history: { [day]: { planned: [], actual: { ...mine } } }, samples: [{ wp: 1, est: 30, actual: 30, at: a.at }, { wp: 2, est: 60, actual: 30, at: "other" }] } as unknown as Config;
  const out = withWorkoutLength(cfg, day, "t-walk", 42, "From Garmin: Milpitas Walking", "Garmin");
  assert.deepEqual(out.history![day]!.actual!["t-walk"], { o: "done", min: 42, at: a.at, why: "From Garmin: Milpitas Walking", src: "Garmin" });
  assert.deepEqual(out.samples!.map((x) => x.actual), [42, 30], "the answer's own sample gets the real length, no other");
  assert.deepEqual(matchWorkouts([walk], walked, out.history![day]!.actual!, now), [], "put right once");
  const partly = { ...cfg, history: { [day]: { planned: [], actual: { "t-walk": { o: "partly", min: 15, at: a.at, why: "Cut short by rain" } } } } } as unknown as Config;
  assert.deepEqual(withWorkoutLength(partly, day, "t-walk", 18, "From Garmin", "Garmin").history![day]!.actual!["t-walk"], { o: "partly", min: 18, at: a.at, why: "Cut short by rain", src: "Garmin" }, "your reason stays");
  const skipped = { history: { [day]: { planned: [], actual: { "t-walk": { o: "skipped", at: a.at } } } } } as unknown as Config;
  assert.equal(withWorkoutLength(skipped, day, "t-walk", 42, "x", "Garmin"), skipped);
});

test("Praxis asks Arete to sync while a habit block waits for its workout, every 10 minutes for an hour", () => {
  const walk = { id: "t-walk", start: at(7, 0).getTime(), end: at(7, 30).getTime(), min: 30 };
  const a = wantSync([walk], arete, {}, at(7, 34).getTime()), b = wantSync([walk], arete, {}, at(7, 38).getTime()), c = wantSync([walk], arete, {}, at(7, 41).getTime());
  assert.ok(a);
  assert.equal(a, b, "the same request inside one 10-minute step");
  assert.notEqual(b, c, "a new one the next step, so Arete tries again");
  assert.equal(wantSync([walk], arete, {}, at(8, 45).getTime()), null, "gives up after an hour");
  assert.ok(wantSync([walk], arete, { "t-walk": { o: "done", min: 30, at: "" } }, at(7, 34).getTime()), "answered by you: still asks, for the real length");
  assert.equal(wantSync([walk], arete, { "t-walk": { o: "skipped", at: "" } }, at(7, 34).getTime()), null, "skipped");
  const row = { id: "t-row", start: at(6, 30).getTime(), end: at(7, 0).getTime(), min: 30 };
  assert.equal(wantSync([row], arete, {}, at(7, 5).getTime()), null, "already matched");
  assert.equal(wantSync([walk], null, {}, at(7, 34).getTime()), null, "no Arete, no request");
});

test("today's blocks: open timed tasks, plus planned ones already ticked off", () => {
  const rec = { planned: [{ id: "t-row", content: "Morning row", wp: 2, project: "p", committed: true, start: 390, min: 30 }, { id: "t-walk", content: "Walk", wp: 1, project: "p", committed: false, start: 420, min: 30 }] };
  const bs = todaysBlocks([task("t-walk", 7, 0, 30)], rec, at(9));
  assert.deepEqual(bs.map((b) => [b.id, !!b.task]), [["t-walk", true], ["t-row", false]]);
  const row = bs.find((b) => b.id === "t-row")!;
  assert.equal(row.start, at(6, 30).getTime());
  assert.equal(row.min, 30);
});

test("what Praxis writes for Arete", () => {
  const p = praxisToday({ appVersion: "5.3.0", date: TODAY, energy: "low", blocks: [], tinyDone: ["a", "a", "b"], wantSync: null }, new Date("2026-11-28T15:00:00Z"));
  assert.deepEqual(p, { version: 1, app: "praxis", appVersion: "5.3.0", writtenAt: "2026-11-28T15:00:00.000Z", date: TODAY, energy: "low", blocks: [], tinyDone: ["a", "b"], wantSync: null });
});

test("the server reads Arete's file and writes Praxis's, skipping writes that change nothing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-bridge-"));
  const p = bridgePaths({ dir: path.join(dir, "praxis"), areteFile: path.join(dir, "arete-today.json") })!;
  assert.equal(readArete(p), null, "no file yet");
  fs.writeFileSync(p.areteFile, JSON.stringify(file()));
  assert.equal((readArete(p) as { app: string }).app, "arete");
  fs.writeFileSync(p.areteFile, "{half");
  assert.equal(readArete(p), null, "a file caught mid-write reads as nothing");
  const body = { app: "praxis", date: TODAY, writtenAt: "1", tinyDone: [] };
  assert.equal(writePraxis(p, body), true);
  assert.equal(writePraxis(p, { ...body, writtenAt: "2" }), false, "only the time changed");
  assert.equal(writePraxis(p, { ...body, tinyDone: ["x"] }), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(p.dir, "praxis-today.json"), "utf8")).tinyDone, ["x"]);
  assert.equal(bridgePaths(undefined), null, "no bridge outside the desktop app");
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- 5.4: the start card ----------

const withRoutines = parseAreteToday(file({
  habits: [
    { ...file().habits[0], last: { date: ymd(new Date(Date.now() - 864e5)), minutes: 31, title: "Zone 2", paceSecPer500: 148 } },
    { id: "h-lift", name: "Lifting", kind: "lift", context: "body", taskIds: ["t-upper-a"], scheduledToday: true, doneToday: "none", fullMinutes: 60, minimumMinutes: 10, minimum: "Just 10 minutes: Lifting", stage: "sticking", strength: 0.72, dontMissTwice: false, last: null },
  ],
  program: { name: "Rowing program", kind: "row", week: 5, weeks: 12 },
  routines: [{ title: "Upper A", goal: "Goal: DB bench +10% by Jan 17 · on pace", exercises: [
    { name: "Bench Press (Dumbbell)", target: "3 × 9 · 70 lb", last: "9, 8, 8 · 70 lb" }, { name: "Pull Up", target: "3 × 7", last: "7, 6, 6" },
    { name: "Dumbbell Row", target: "3 × 10 · 60 lb", last: null }, { name: "Dead Hang", target: "45 s", last: "40 s" }, { name: "Face Pull", target: "3 × 12", last: null },
  ] }, { title: "Upper B", goal: null, exercises: [] }],
}), TODAY)!;

test("start card: a row shows its stage, the program week, today's length, last time, and the minimum", () => {
  const c = startCard({ id: "t-row", content: "Morning row" }, withRoutines)!;
  assert.deepEqual(c.chips, ["Arete · Building · strength 41%", "Rowing program · week 5 of 12"]);
  assert.deepEqual(c.today, { label: "Today in Arete", head: "Row · 25 minutes", sub: "Last row yesterday: 31 min at 2:28 /500 m" });
  assert.equal(c.minimum, "Just 5 minutes: Morning row");
  assert.equal(c.syncs, "Concept2 or Garmin");
  assert.equal(startCard({ id: "t-other", content: "Write the report" }, withRoutines), null, "not an Arete habit: no card");
});

test("start card: a lift shows its Hevy routine's targets and goal, found from the task", () => {
  const c = startCard({ id: "t-upper-a", content: "Lifting: Upper A", description: "Hevy routine: Upper A" }, withRoutines)!;
  assert.deepEqual(c.chips, ["Arete · Sticking · strength 72%", "Goal: DB bench +10% by Jan 17 · on pace"], "the rowing program isn't a lifting chip");
  assert.equal(c.today?.label, "Today's targets in Hevy");
  assert.deepEqual(c.today?.rows?.map((r) => r.name), ["Bench Press (Dumbbell)", "Pull Up", "Dumbbell Row", "Dead Hang"]);
  assert.equal(c.today?.more, 1);
  assert.equal(c.syncs, "Hevy");
  assert.equal(routineFor({ content: "Lifting: upper a" }, withRoutines)?.title, "Upper A", "no description: the name after the colon");
  assert.equal(routineFor({ content: "Lifting: Upper A", description: "Notes\nHevy routine: Upper B" }, withRoutines)?.title, "Upper B", "the description wins");
  const unmatched = startCard({ id: "t-upper-a", content: "Lifting: Push day" }, withRoutines)!;
  assert.deepEqual(unmatched.today, { label: "Today in Arete", head: "Lifting · 60 minutes" }, "no routine found: the plain session, no last time");
});

test("when: yesterday, a weekday within the week, else the date", () => {
  const now = new Date(2026, 10, 28, 9);
  assert.equal(whenText("2026-11-27", now), "yesterday");
  assert.equal(whenText("2026-11-24", now), "Tue");
  assert.equal(whenText("2026-11-14", now), "Nov 14");
});

test("the desktop side keeps only a well-formed card, cut to size", () => {
  const c = startCard({ id: "t-upper-a", content: "Lifting: Upper A" }, withRoutines)!;
  assert.deepEqual(cleanCard(JSON.parse(JSON.stringify(c))), c);
  assert.equal(cleanCard({ chips: ["x"] }), undefined, "no minimum, no card");
  const odd = cleanCard({ minimum: " m ", chips: ["a".repeat(200), 5, "b", "c", "d"], syncs: "Strava", today: { label: "L", rows: [{ name: "n" }, { name: "n", target: "t", last: 3 }], more: -2 } })!;
  assert.equal(odd.minimum, "m");
  assert.equal(odd.chips.length, 3);
  assert.equal(odd.chips[0].length, 80);
  assert.equal(odd.syncs, undefined);
  assert.deepEqual(odd.today, { label: "L", rows: [{ name: "n", target: "t", last: null }] });
});

test("5.5: Arete's morning suggestion is read when it's well formed", () => {
  const ok = parseAreteToday(file({ readiness: { suggest: "low", why: "Low: 6 h 20 m of sleep.", hasSleep: true, extra: 1 } }), TODAY)!;
  assert.deepEqual(ok.readiness, { suggest: "low", why: "Low: 6 h 20 m of sleep.", hasSleep: true });
  assert.equal(parseAreteToday(file({ readiness: { suggest: "slammed", why: "x" } }), TODAY)!.readiness, null, "Arete never suggests Slammed");
  assert.equal(parseAreteToday(file({}), TODAY)!.readiness, null, "no Garmin, no suggestion");
});

// 5.12: the weekly review sees what to keep first and the body, from Arete.
import { bodyPhrases } from "../src/domain/arete";
test("Arete's week carries habits to keep first and the body; odd ones are dropped", () => {
  const week = { weekStart: "2026-11-23", keptRate: 0.8, slipped: null, habits: [], suggestions: [],
    keeping: [{ name: "Reading time", state: "lapsed", quietDays: 9 }, { name: "Odd", state: "fine" }, { state: "slipping" }],
    body: { partial: true, activeMinutes: 162, activeGoal: 150, workoutsDone: 3, workoutsPlanned: 4,
      sleep: { nights: 5, avgMinutes: 425, atGoal: 1, goal: 480 }, weight: { trend: 182.4, change: -0.6, units: "lb" }, food: { days: 5, kcal: 1880, proteinG: 128 } } };
  const a = parseAreteToday(file({ week }), TODAY)!;
  assert.deepEqual(a.week!.keeping, [{ name: "Reading time", state: "lapsed", quietDays: 9 }]);
  assert.deepEqual(bodyPhrases(a.week!.body!), ["162 of 150 active min", "workouts 3 of 4", "sleep 7h05 a night (1 of 5 at goal)", "weight 182.4 lb (−0.6)", "food 5 days logged, 128 g protein"]);
  const bare = parseAreteToday(file({ week: { ...week, keeping: undefined, body: { activeMinutes: 20, sleep: null, weight: null, food: null } } }), TODAY)!;
  assert.equal(bare.week!.keeping, undefined, "older Arete: no keeping list at all");
  assert.deepEqual(bodyPhrases(bare.week!.body!), ["20 of 150 active min"]);
});

// ---------- 5.13 one owner per habit ----------

test("5.13: Arete owns a habit's tick only while it's running a version that takes ticks, and only for its own tasks", () => {
  const now = Date.now();
  const live = parseAreteToday(file({ appVersion: "0.29.0", writtenAt: new Date(now - 60_000).toISOString() }), TODAY)!;
  assert.equal(areteOwner("t-walk", live, now)?.id, "h-walk");
  assert.equal(areteOwner("t-other", live, now), null, "not one of Arete's habits");
  assert.equal(areteOwner("t-walk", arete, now), null, "an older Arete doesn't take ticks: Praxis closes the task as before");
  assert.equal(areteOwner("t-walk", parseAreteToday(file({ appVersion: "1.0.0" }), TODAY), now)?.id, "h-walk");
  assert.equal(areteOwner("t-walk", parseAreteToday(file({ appVersion: "0.29.0", writtenAt: new Date(now - ARETE_LIVE_MS - 1000).toISOString() }), TODAY), now), null, "Arete closed: its file has gone stale");
  assert.equal(areteOwner("t-walk", null, now), null, "no Arete");
});

test("5.13: a handed-over task stays out of the lists until Arete moves it on; ticks Arete misses are found", () => {
  const now = at(12);
  const walk = task("t-walk", 9, 0, 30);
  const ticks = withTick(withTick(undefined, { taskId: "t-walk", how: "skip", at: at(11).toISOString() }), { taskId: "t-walk", how: "done", at: at(11, 30).toISOString() });
  assert.deepEqual(ticks.map((t) => t.how), ["done"], "one tick per task: the later one wins");
  assert.equal(awaitingArete(walk, ticks, now), true);
  assert.equal(awaitingArete(task("t-row", 9, 0, 30), ticks, now), false, "not handed over");
  const moved = { ...walk, due: { date: floating(new Date(+at(9) + 864e5)), is_recurring: true } };
  assert.equal(awaitingArete(moved, ticks, now), false, "Arete closed it, so it moved to tomorrow and shows again");
  assert.deepEqual(staleTicks(ticks, +at(11, 30) + HANDOVER_WAIT_MS - 1), []);
  assert.deepEqual(staleTicks(ticks, +at(11, 30) + HANDOVER_WAIT_MS).map((t) => t.taskId), ["t-walk"]);
});

test("5.13: Praxis's file carries today's habit ticks only when there are some", () => {
  const base = { appVersion: "5.13.0", date: TODAY, blocks: [], wantSync: null };
  assert.equal("habitTicks" in praxisToday(base), false);
  const p = praxisToday({ ...base, habitTicks: [{ taskId: "t-walk", how: "skip", at: "2026-12-01T09:00:00Z" }] });
  assert.deepEqual(p.habitTicks, [{ taskId: "t-walk", how: "skip", at: "2026-12-01T09:00:00Z" }]);
});

test("the combined app: a tick told to Arete's engine is tiny when its tiny version was done today", () => {
  assert.equal(engineTickOf("t1", "done", ["t1"]), "tiny");
  assert.equal(engineTickOf("t1", "done", ["t2"]), "done");
  assert.equal(engineTickOf("t1", "done", undefined), "done");
  assert.equal(engineTickOf("t1", "skip", ["t1"]), "skip", "a skip is a skip, tiny or not");
});
