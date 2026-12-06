// 6.7 The whole day on "Your day": sleep, meals, workouts and bedtime from Arete's side, placed on the strip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clockMin, dayLife, mealAt, MEAL_AT, type DayLifeInput } from "../src/domain/dayLife";

const DAY = "2026-12-05";
const empty: DayLifeInput = { meals: [], planned: [], sessions: [], night: null, bedtime: null };
const at = (h: number, m = 0) => new Date(2026, 11, 5, h, m).toISOString();

test("clock times read as minutes of the day, anything else as nothing", () => {
  assert.equal(clockMin("06:40"), 400);
  assert.equal(clockMin("0:05"), 5);
  assert.equal(clockMin("23:59"), 1439);
  assert.equal(clockMin("24:00"), null);
  assert.equal(clockMin("7:60"), null);
  assert.equal(clockMin("7"), null);
  assert.equal(clockMin(null), null);
  assert.equal(clockMin(undefined), null);
});

test("nothing from Arete draws nothing", () => {
  assert.deepEqual(dayLife(empty, DAY), { items: [], untimed: [] });
});

test("last night runs from the start of the strip to when you woke, with how long you slept", () => {
  const { items } = dayLife({ ...empty, night: { minutes: 432, start: "23:28", end: "06:40" } }, DAY);
  const [sleep] = items;
  assert.equal(sleep?.kind, "sleep");
  assert.equal(sleep?.start, 0);
  assert.equal(sleep?.end, 400);
  assert.equal(sleep?.label, "Slept 7h 12m · up 6:40 AM");
  assert.equal(sleep?.title, "Slept 7h 12m · asleep 11:28 PM · woke 6:40 AM");
});

test("a night with only its length, or only its wake time, still shows; one with neither doesn't", () => {
  assert.equal(dayLife({ ...empty, night: { minutes: 420 } }, DAY).items[0]?.label, "Slept 7h");
  assert.equal(dayLife({ ...empty, night: { minutes: null, end: "07:05" } }, DAY).items[0]?.label, "Slept · up 7:05 AM");
  assert.equal(dayLife({ ...empty, night: { minutes: null, start: null, end: null } }, DAY).items.length, 0);
});

test("a meal you logged shows as eaten; the menu's plan for a slot shows until you log one", () => {
  const { items } = dayLife({
    ...empty,
    meals: [{ slot: "breakfast", description: "Oatmeal with berries", kcal: 380 }],
    planned: [
      { slot: "breakfast", description: "Oat bowl", kcal: 400 },
      { slot: "dinner", description: "Lemon trout", kcal: 600 },
    ],
  }, DAY);
  const meals = items.filter((i) => i.kind === "meal");
  assert.deepEqual(meals.map((m) => [m.label, m.state, m.start]), [
    ["Breakfast · Oatmeal with berries", "done", MEAL_AT.breakfast],
    ["Dinner · Lemon trout", "planned", MEAL_AT.dinner],
  ]);
  assert.match(meals[0]?.title ?? "", /380 kcal/);
  assert.match(meals[1]?.title ?? "", /planned, not logged yet/);
});

test("two meals in one slot sit apart, and a long name is cut short on the strip but whole in the tooltip", () => {
  const long = "Roasted chicken thighs with lemon potatoes and greens";
  const { items } = dayLife({ ...empty, meals: [{ slot: "snack", description: "Apple", kcal: null }, { slot: "snack", description: long, kcal: null }] }, DAY);
  assert.deepEqual(items.map((i) => i.start), [MEAL_AT.snack, MEAL_AT.snack + 45]);
  assert.ok((items[1]?.label.length ?? 0) <= "Snack · ".length + 28);
  assert.ok(items[1]?.label.endsWith("…"));
  assert.ok(items[1]?.title.includes(long));
});

test("breakfast waits for a late morning, up to 10:30", () => {
  assert.equal(mealAt("breakfast", null), 8 * 60);
  assert.equal(mealAt("breakfast", 6 * 60), 8 * 60);
  assert.equal(mealAt("breakfast", 8 * 60 + 15), 8 * 60 + 45);
  assert.equal(mealAt("breakfast", 11 * 60), 10 * 60 + 30);
  assert.equal(mealAt("lunch", 11 * 60), MEAL_AT.lunch);
  const { items } = dayLife({ ...empty, night: { minutes: 480, end: "09:00" }, planned: [{ slot: "breakfast", description: "Eggs", kcal: null }] }, DAY);
  assert.equal(items.find((i) => i.kind === "meal")?.start, 9 * 60 + 30);
});

test("a workout sits at the time you did it, as long as it took, with where it came from", () => {
  const { items, untimed } = dayLife({ ...empty, sessions: [{ kind: "lift", source: "hevy", startedAt: at(17, 10), durationSec: 52 * 60, title: "Push A" }] }, DAY);
  assert.deepEqual(untimed, []);
  const [w] = items;
  assert.equal(w?.kind, "workout");
  assert.equal(w?.start, 17 * 60 + 10);
  assert.equal(w?.end, 18 * 60 + 2);
  assert.equal(w?.label, "Lift · Push A · 52m");
  assert.equal(w?.title, "Lift · Push A · 52m · started 5:10 PM (Hevy)");
});

test("a short workout is drawn at least half an hour long, and none runs past midnight", () => {
  const { items } = dayLife({ ...empty, sessions: [
    { kind: "walk", source: "garmin", startedAt: at(12), durationSec: 600, title: null },
    { kind: "row", source: "concept2", startedAt: at(23, 50), durationSec: 1800, title: "Row" },
  ] }, DAY);
  assert.deepEqual(items.map((i) => [i.label, i.start, i.end]), [["Walk · 10m", 720, 750], ["Row · 30m", 1430, 1440]]);
});

test("practices aren't workouts; a session with no time is listed beside the strip, a habit check-in isn't", () => {
  const { items, untimed } = dayLife({ ...empty, sessions: [
    { kind: "piano", source: "manual", startedAt: null, durationSec: 1200, title: null },
    { kind: "row", source: "manual", startedAt: null, durationSec: 3900, title: null },
    { kind: "lift", source: "habit", startedAt: null, durationSec: 1800, title: null },
    { kind: "run", source: "garmin", startedAt: "2026-12-04T15:00:00.000Z", durationSec: 1800, title: "Easy run" },
  ] }, DAY);
  assert.deepEqual(items, []);
  assert.deepEqual(untimed.map((u) => u.label), ["Row · 1h 5m", "Run · Easy run · 30m"]);
});

test("tonight's bedtime is a mark at its time; one after midnight sits at the end of the strip", () => {
  const bed = dayLife({ ...empty, bedtime: "22:30" }, DAY).items[0];
  assert.deepEqual([bed?.kind, bed?.start, bed?.end, bed?.label, bed?.state], ["bed", 1350, 1350, "Bed 10:30 PM", "planned"]);
  const late = dayLife({ ...empty, bedtime: "00:30" }, DAY).items[0];
  assert.deepEqual([late?.start, late?.label], [1439, "Bed 12:30 AM"]);
  assert.equal(dayLife({ ...empty, bedtime: "soon" }, DAY).items.length, 0);
});

test("everything comes out in time order", () => {
  const { items } = dayLife({
    meals: [{ slot: "dinner", description: "Chili", kcal: null }],
    planned: [{ slot: "lunch", description: "Salad", kcal: null }],
    sessions: [{ kind: "lift", source: "hevy", startedAt: at(16), durationSec: 3000, title: null }],
    night: { minutes: 450, end: "06:30" },
    bedtime: "22:30",
  }, DAY);
  assert.deepEqual(items.map((i) => i.kind), ["sleep", "meal", "workout", "meal", "bed"]);
});

test("every meal has its word and its usual time", () => {
  const slots = ["breakfast", "lunch", "snack", "dinner"];
  const { items } = dayLife({ ...empty, planned: slots.map((slot) => ({ slot, description: "X", kcal: null })) }, DAY);
  assert.deepEqual(items.map((i) => [i.label, i.start]), [["Breakfast · X", 480], ["Lunch · X", 750], ["Snack · X", 930], ["Dinner · X", 1110]]);
  assert.deepEqual(MEAL_AT, { breakfast: 480, lunch: 750, snack: 930, dinner: 1110 });
  assert.equal(dayLife({ ...empty, planned: [{ slot: "brunch", description: "X", kcal: null }] }, DAY).items.length, 0);
});

test("every training kind is a workout with its word; other practices aren't", () => {
  const kinds = ["lift", "row", "climb", "hike", "run", "walk", "other", "stretch", "meditate", "read"];
  const { items } = dayLife({ ...empty, sessions: kinds.map((kind, i) => ({ kind, source: "garmin", startedAt: at(7 + i), durationSec: 1800, title: null })) }, DAY);
  assert.deepEqual(items.map((i) => i.label), ["Lift · 30m", "Row · 30m", "Climb · 30m", "Hike · 30m", "Run · 30m", "Walk · 30m", "Workout · 30m"]);
});

test("clock times are whole times only, and noon reads PM", () => {
  assert.equal(clockMin("x07:30"), null);
  assert.equal(clockMin("07:30x"), null);
  assert.equal(clockMin(""), null);
  const { items } = dayLife({ ...empty, sessions: [{ kind: "lift", source: "hevy", startedAt: at(12, 5), durationSec: 1800, title: null }] }, DAY);
  assert.match(items[0]?.title ?? "", /started 12:05 PM/);
  const midnight = dayLife({ ...empty, night: { minutes: 30, start: "00:15", end: "00:45" } }, DAY).items[0];
  assert.equal(midnight?.title, "Slept 30m · asleep 12:15 AM · woke 12:45 AM");
});

test("a name exactly as long as the strip allows isn't cut; a longer one is cut at a word's end", () => {
  const just = "a".repeat(28);
  assert.equal(dayLife({ ...empty, meals: [{ slot: "lunch", description: just, kcal: null }] }, DAY).items[0]?.label, `Lunch · ${just}`);
  const cut = dayLife({ ...empty, meals: [{ slot: "lunch", description: `${"b".repeat(26)} cc`, kcal: null }] }, DAY).items[0]?.label;
  assert.equal(cut, `Lunch · ${"b".repeat(26)}…`);
});

test("a late wake doesn't move anything but breakfast", () => {
  const { items } = dayLife({ ...empty, night: { minutes: 480, end: "10:00" }, planned: [{ slot: "lunch", description: "Soup", kcal: null }] }, DAY);
  assert.equal(items.find((i) => i.kind === "meal")?.start, MEAL_AT.lunch);
});

test("each thing whole: keys, ends, states and tooltips", () => {
  const { items, untimed } = dayLife({
    meals: [{ slot: "snack", description: "Apple", kcal: null }, { slot: "snack", description: "Nuts", kcal: 200 }],
    planned: [],
    sessions: [
      { kind: "walk", source: "manual", startedAt: at(13), durationSec: 1200, title: null },
      { kind: "run", source: "manual", startedAt: null, durationSec: null, title: null },
    ],
    night: { minutes: 400, start: null, end: null },
    bedtime: "12:00",
  }, DAY);
  assert.deepEqual(items, [
    { key: "sleep", kind: "sleep", state: "done", start: 0, end: 0, label: "Slept 6h 40m", title: "Slept 6h 40m" },
    { key: "w0", kind: "workout", state: "done", start: 780, end: 810, label: "Walk · 20m", title: "Walk · 20m · started 1:00 PM" },
    { key: "meal:snack:0", kind: "meal", state: "done", start: 930, end: 960, label: "Snack · Apple", title: "Snack: Apple" },
    { key: "meal:snack:1", kind: "meal", state: "done", start: 975, end: 1005, label: "Snack · Nuts", title: "Snack: Nuts · 200 kcal" },
    { key: "bed", kind: "bed", state: "planned", start: 720, end: 720, label: "Bed 12:00 PM", title: "Tonight's bedtime: asleep by 12:00 PM" },
  ].sort((a, b) => a.start - b.start));
  assert.deepEqual(untimed, [{ key: "w1", label: "Run" }]);
});
