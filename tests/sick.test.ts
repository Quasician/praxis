// 5.18 Sick days (domain/sick.ts): taking one clears the plan and keeps it for taking it back, Arete's mark is followed
// only when it's newer and different, what moves off today, and streaks stepping over a sick day.
import test from "node:test";
import assert from "node:assert/strict";
import { isSick, sickDays, sickFromArete, sickMark, sickMoves, sickOn, sickTell, sickToTell, withSick } from "../src/domain/sick";
import { habitStreak, streak } from "../src/domain/progress";
import { parseAreteToday, praxisToday } from "../src/domain/arete";
import type { Config, DayRecord, PlannedItem, Task } from "../src/lib/types";

const NOW = new Date(2026, 10, 28, 9, 0);   // Saturday 28 November 2026, 9 AM, Los Angeles
const clock = (t: import("node:test").TestContext) => t.mock.timers.enable({ apis: ["Date"], now: NOW });
const day = (n: number) => { const d = new Date(2026, 10, 28 - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const TODAY = day(0);
const at = (h: number) => `${TODAY}T${String(h).padStart(2, "0")}:00:00.000Z`;
const item = (id: string): PlannedItem => ({ id, content: id, wp: 2, project: "p", committed: true });
const config = (history: Record<string, DayRecord>) => ({ history } as unknown as Config);
const task = (id: string, date: string | null, recurring = false): Task =>
  ({ id, content: id, project_id: "p", priority: 1, labels: [], due: date ? { date, string: date, is_recurring: recurring } : null } as Task);

test("withSick: taking a sick day clears the plan and keeps it; taking it back brings it back", () => {
  const c = config({ [TODAY]: { planned: [item("a"), item("b")], energy: "low" } });
  const sick = withSick(c, TODAY, true, at(8));
  assert.ok(sickOn(sick, TODAY));
  assert.deepEqual(sick.history?.[TODAY]?.planned, []);
  assert.equal(sick.history?.[TODAY]?.energy, "low", "the rest of the day's record stays");
  const back = withSick(sick, TODAY, false, at(9));
  assert.ok(!sickOn(back, TODAY));
  assert.deepEqual(back.history?.[TODAY]?.planned.map((p) => p.id), ["a", "b"]);
  assert.deepEqual(back.history?.[TODAY]?.sick, { on: false, at: at(9) });
  // A plan made meanwhile wins over the old one.
  const replanned = withSick({ ...sick, history: { [TODAY]: { ...sick.history![TODAY]!, planned: [item("c")] } } }, TODAY, false, at(9));
  assert.deepEqual(replanned.history?.[TODAY]?.planned.map((p) => p.id), ["c"]);
  // Taking it twice keeps the first plan and only moves the time.
  const twice = withSick(sick, TODAY, true, at(10));
  assert.deepEqual(twice.history?.[TODAY]?.sick?.planned?.map((p) => p.id), ["a", "b"]);
  assert.equal(twice.history?.[TODAY]?.sick?.at, at(10));
  // A day with no record yet.
  assert.deepEqual(withSick(config({}), TODAY, true, at(8)).history?.[TODAY], { planned: [], sick: { on: true, at: at(8) } });
  assert.ok(!isSick(undefined));
});

test("sickFromArete: follows Arete only when its mark is newer and says something different", () => {
  const rec = (on: boolean, h: number): DayRecord => ({ planned: [], sick: { on, at: at(h) } });
  assert.deepEqual(sickFromArete(undefined, { on: true, at: at(8) }), { on: true, at: at(8) });
  assert.equal(sickFromArete(undefined, { on: false, at: at(8) }), null, "nothing to take back");
  assert.equal(sickFromArete(rec(true, 8), { on: true, at: at(9) }), null, "already sick");
  assert.equal(sickFromArete(rec(true, 9), { on: false, at: at(8) }), null, "older than ours");
  assert.deepEqual(sickFromArete(rec(true, 8), { on: false, at: at(9) }), { on: false, at: at(9) });
  assert.equal(sickFromArete(rec(false, 8), { on: true, at: at(8) }), null, "a tie keeps ours");
  assert.equal(sickFromArete(rec(true, 8), undefined), null);
});

test("sickMoves: one-off tasks due today or overdue move; repeating, undated and later ones stay", (t) => {
  clock(t);
  const moving = sickMoves([
    task("today", TODAY), task("timed", `${TODAY}T15:00:00`), task("overdue", day(2)),
    task("habit", TODAY, true), task("later", day(-1)), task("undated", null),
  ], new Date(2026, 10, 28));
  assert.deepEqual(moving.map((x) => x.id), ["today", "timed", "overdue"]);
});

test("streaks step over a sick day: it neither counts nor is a miss", (t) => {
  clock(t);
  const sickRec: DayRecord = { planned: [], sick: { on: true, at: at(8) } };
  // Shutdowns three and four days ago, then sick two days running: two misses in a row would end the run, sick days don't.
  const h: Record<string, DayRecord> = { [day(1)]: sickRec, [day(2)]: sickRec, [day(3)]: { planned: [], shutdown: true }, [day(4)]: { planned: [], shutdown: true } };
  assert.equal(streak(config(h), "shutdown"), 2, "two sick days in a row don't end it");
  const missed = { ...h, [day(1)]: { planned: [] }, [day(2)]: { planned: [] } };
  assert.equal(streak(config(missed), "shutdown"), 0, "two plain misses do");
  const s = habitStreak(config(h), []);
  assert.deepEqual(s, { days: 2, todayDone: false, atRisk: false }, "and the habit streak isn't at risk after them");
  const sickToday = habitStreak(config({ ...h, [day(0)]: sickRec, [day(1)]: { planned: [] } }), []);
  assert.equal(sickToday.atRisk, false, "a sick day asks nothing, even after a miss");
  assert.deepEqual([...sickDays(config(h))].sort(), [day(2), day(1)]);
  // Taken back: an ordinary day again.
  assert.equal(streak(config({ ...h, [day(1)]: { planned: [], sick: { on: false, at: at(9) } }, [day(2)]: { planned: [] } }), "shutdown"), 0);
});

test("the bridge: Praxis writes today's mark, and reads Arete's", () => {
  const rec: DayRecord = { planned: [], sick: { on: true, at: at(8), planned: [item("a")] } };
  assert.deepEqual(sickMark(rec), { on: true, at: at(8) }, "the cleared plan stays out of the file");
  const file = praxisToday({ appVersion: "5.18.0", date: TODAY, blocks: [], wantSync: null, sick: sickMark(rec) });
  assert.deepEqual(file.sick, { on: true, at: at(8) });
  assert.equal("sick" in praxisToday({ appVersion: "5.18.0", date: TODAY, blocks: [], wantSync: null, sick: sickMark({ planned: [] }) }), false);
  const base = { app: "arete", version: 1, date: TODAY };
  assert.deepEqual(parseAreteToday({ ...base, sick: { on: false, at: at(9) } }, TODAY)?.sick, { on: false, at: at(9) });
  assert.equal(parseAreteToday({ ...base, sick: { on: "yes", at: at(9) } }, TODAY)?.sick, undefined);
  assert.equal(parseAreteToday({ ...base, sick: { on: true, at: "soon" } }, TODAY)?.sick, undefined);
});

test("the combined app: Praxis's record leads, and Arete's engine is told only when its mark says otherwise", () => {
  const at = "2026-11-28T17:00:00.000Z";
  assert.equal(sickToTell(undefined, undefined), null, "neither sick: nothing to tell");
  assert.equal(sickToTell({ planned: [], sick: { on: true, at } } as DayRecord, undefined), true);
  assert.equal(sickToTell({ planned: [], sick: { on: true, at } } as DayRecord, { on: true, at: "earlier" }), null, "agreeing marks, whatever their times");
  assert.equal(sickToTell({ planned: [], sick: { on: false, at } } as DayRecord, { on: true, at: "later" }), false, "the engine never leads, even when newer");
  assert.equal(sickToTell(undefined, { on: true, at }), false);
  assert.equal(sickToTell({ planned: [] } as DayRecord, { on: false, at }), null);
});

test("the combined app: a tell goes again when the engine's mark changes again, even unseen agreement in between", () => {
  const notSick = { planned: [], sick: { on: false, at: "2026-11-28T17:00:00.000Z" } } as DayRecord;
  const first = sickTell(TODAY, notSick, { on: true, at: "2026-11-28T16:00:00.000Z" });
  assert.deepEqual(first?.on, false);
  // The engine was told, then marked sick again before the window saw it agree: a new key, so it is told again.
  const again = sickTell(TODAY, notSick, { on: true, at: "2026-11-28T18:00:00.000Z" });
  assert.equal(again?.on, false);
  assert.notEqual(again?.key, first?.key);
  assert.equal(sickTell(TODAY, notSick, { on: true, at: "2026-11-28T16:00:00.000Z" })?.key, first?.key, "the same difference: told once");
  assert.equal(sickTell(TODAY, notSick, { on: false, at: "2026-11-28T18:00:00.000Z" }), null);
});
