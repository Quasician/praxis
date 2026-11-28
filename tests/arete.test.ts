// 5.3 The bridge to Arete: reading Arete's file, matching real workouts to habit blocks, asking Arete to sync, what Praxis
// writes, and the server's side (reading and writing the two files).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { areteTiny, matchWorkouts, parseAreteToday, praxisToday, todaysBlocks, wantSync, type AreteToday } from "../src/domain/arete";
import { bridgePaths, readArete, writePraxis } from "../server/bridge";
import { ymd } from "../src/lib/dates";
import type { Task } from "../src/lib/types";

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
  assert.deepEqual(matchWorkouts([row, walk, other], arete, {}, now), [{ id: "t-row", minutes: 31, why: "From Concept2: Zone 2" }]);
  assert.deepEqual(matchWorkouts([row], arete, { "t-row": { o: "partly", at: "" } }, now), [], "your own answer stands");
  assert.deepEqual(matchWorkouts([row], arete, {}, at(6, 50).getTime()), [], "not before the block ends");
  const evening = { ...row, start: at(18).getTime(), end: at(18, 30).getTime() };
  assert.deepEqual(matchWorkouts([evening], arete, {}, at(20).getTime()), [], "a morning row doesn't answer an evening block");
  const twice = { ...row, id: "t-row-2" };
  const two = { ...arete, habits: [{ ...arete.habits[0], taskIds: ["t-row", "t-row-2"] }] };
  assert.equal(matchWorkouts([row, twice], two, {}, now).length, 1, "one workout, one block");
  const untimed = { ...arete, sessions: [{ ...arete.sessions[0], startedAt: null, minutes: null, source: "manual", title: null }] };
  assert.deepEqual(matchWorkouts([row], untimed, {}, now), [{ id: "t-row", minutes: 30, why: "From Arete" }], "no start time: the only one that day, at the planned length");
});

test("Praxis asks Arete to sync while a habit block waits for its workout, every 10 minutes for an hour", () => {
  const walk = { id: "t-walk", start: at(7, 0).getTime(), end: at(7, 30).getTime(), min: 30 };
  const a = wantSync([walk], arete, {}, at(7, 34).getTime()), b = wantSync([walk], arete, {}, at(7, 38).getTime()), c = wantSync([walk], arete, {}, at(7, 41).getTime());
  assert.ok(a);
  assert.equal(a, b, "the same request inside one 10-minute step");
  assert.notEqual(b, c, "a new one the next step, so Arete tries again");
  assert.equal(wantSync([walk], arete, {}, at(8, 45).getTime()), null, "gives up after an hour");
  assert.equal(wantSync([walk], arete, { "t-walk": { o: "done", at: "" } }, at(7, 34).getTime()), null, "already answered");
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
