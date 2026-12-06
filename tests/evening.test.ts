// The body at shutdown: habits still open, food against its targets, bedtime and tomorrow's training.
import test from "node:test";
import assert from "node:assert/strict";
import { evening, type EveningInput } from "../src/domain/evening";
import type { AreteHabit } from "../src/domain/arete";

const habit = (id: string, over: Partial<AreteHabit> = {}): AreteHabit => ({
  id, name: id, kind: "row", context: "body", taskIds: [`t-${id}`], scheduledToday: true, doneToday: "none",
  fullMinutes: 30, minimumMinutes: 5, minimum: `Just 5 minutes: ${id}`, stage: "forming", strength: 0.4, dontMissTwice: false, last: null, ...over,
});
const base: EveningInput = { now: 21 * 60, habits: [], food: null, bedtime: "22:30", wake: "06:15", sleepGoal: 450, tomorrow: [] };

test("habits: the ones still open today, a don't-miss-twice one first; none scheduled says nothing", () => {
  const e = evening({ ...base, habits: [habit("Read"), habit("Row", { dontMissTwice: true }), habit("Stretch", { doneToday: "minimum" }), habit("Rest", { scheduledToday: false })] });
  assert.deepEqual(e.habits && { due: e.habits.due, done: e.habits.done, open: e.habits.open.map((h) => h.name) }, { due: 3, done: 1, open: ["Row", "Read"] });
  assert.equal(e.habits?.open[0]?.taskId, "t-Row");
  assert.equal(evening({ ...base, habits: [habit("Rest", { scheduledToday: false })] }).habits, null);
});

test("food against the targets: under, over, or nothing logged", () => {
  const targets = { kcal: 2200, proteinG: 150 };
  const under = evening({ ...base, food: { eaten: { kcal: 1500, proteinG: 90, meals: 3 }, targets } }).food;
  assert.equal(under?.text, "1,500 kcal and 90 g protein logged: 700 kcal under your 2,200 target, 60 g of protein short. A protein-heavy snack would close both.");
  assert.equal(under?.tone, null);
  const over = evening({ ...base, food: { eaten: { kcal: 2600, proteinG: 160, meals: 4 }, targets } }).food;
  assert.equal(over?.text, "2,600 kcal and 160 g protein logged: 400 kcal over your 2,200 target, protein covered.");
  assert.equal(over?.tone, "warn");
  const on = evening({ ...base, food: { eaten: { kcal: 2150, proteinG: 145, meals: 3 }, targets } }).food;
  assert.equal(on?.tone, "ok");
  assert.match(on?.text ?? "", /right on your 2,200 kcal target, protein covered/);
  assert.match(evening({ ...base, food: { eaten: { kcal: 0, proteinG: 0, meals: 0 }, targets } }).food?.text ?? "", /^No meals logged today\. .*target 2,200 kcal, 150 g protein/);
  assert.equal(evening({ ...base, food: { eaten: { kcal: 1800, proteinG: 100, meals: 2 }, targets: null } }).food?.text, "2 meals logged today: 1,800 kcal, 100 g protein.");
  assert.equal(evening(base).food, null);
});

test("bedtime: the earlier of the bedtime goal and enough time before the wake goal", () => {
  // 7h30 before 6:15 is 10:45, so the 10:30 goal wins.
  assert.equal(evening(base).bed?.text, "Asleep by 10:30 PM for 7h 45m before 6:15 AM: start winding down in 1h.");
  // An 8-hour goal moves it to 10:15.
  assert.match(evening({ ...base, sleepGoal: 480 }).bed?.text ?? "", /^Asleep by 10:15 PM for 8h before 6:15 AM/);
  const soon = evening({ ...base, now: 22 * 60 }).bed;
  assert.equal(soon?.tone, "warn");
  assert.match(soon?.text ?? "", /time to wind down now/);
  const late = evening({ ...base, now: 30 }).bed;   // half past midnight is still tonight
  assert.match(late?.text ?? "", /^It's past 10:30 PM/);
  assert.equal(evening({ ...base, bedtime: null, wake: null }).bed, null);
  assert.equal(evening({ ...base, now: 10 * 60 }).bed?.text, "Asleep by 10:30 PM for 7h 45m before 6:15 AM.", "in the morning, no countdown");
  assert.match(evening({ ...base, bedtime: "00:30", wake: null, sleepGoal: null }).bed?.text ?? "", /^Asleep by 12:30 AM\.$/);
});

test("tomorrow's training, or a rest day when you have body habits", () => {
  assert.equal(evening({ ...base, tomorrow: ["lift", "row", "lift"] }).training?.text, "Tomorrow: Lift and Row. Lay out what you need tonight.");
  assert.equal(evening({ ...base, habits: [habit("Row", { scheduledToday: false })] }).training?.text, "Tomorrow is a rest day for training.");
  assert.equal(evening(base).training, null);
});
