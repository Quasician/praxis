// The atlas (domain/atlas.ts): proof is the only thing that lifts the mist, the plan reaches a little ahead, a gate
// ends each level and opens for one finished piece, and a change says what it uncovered. Every name here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { addProof, allPlaces, emptyAtlas, FADE_DAYS, findFor, hobbyCount, hobbyOf, isletFound, levelCount, lookAt, openGate, placeOf, placeOfTask, projectFor, readAtlas, removeProof,
  seasonOf, setGoal, setStart, setTonight, setTonightTask, stats, suggest, taskName, timeOfDay, toggleFocus, unlocks, yearProofs, type Atlas } from "../src/domain/atlas";
import { STARTER_CHART } from "../src/domain/atlasCharts";
import { MEASURED_PLACES, measuredProofs } from "../src/domain/atlasMeasures";

const C = STARTER_CHART, TODAY = "2027-03-10";
const at = (day: string, time = "19:00") => `${day}T${time}`;
const prove = (a: Atlas, place: string, day = TODAY, time = "19:00") => addProof(C, a, { place, at: at(day, time) });
const hobby = (id: string) => { const h = hobbyOf(C, id); assert.ok(h); return h; };
const states = (a: Atlas, h: string, line: number, today = TODAY) => Array.from({ length: levelCount(hobby(h)) }, (_, lv) => lookAt(C, a, today).state(`${h}-${line}-${lv}`));

test("the chart: every line of a hobby has one place per level, ids are unique, shared skills name real places", () => {
  for (const h of C.hobbies) {
    assert.ok(h.lines.length >= 3, h.id);
    for (const l of h.lines) assert.equal(l.places.length, levelCount(h), `${h.id} ${l.name}`);
    if (h.levels) assert.equal(h.levels.length, levelCount(h));
  }
  const ids = allPlaces(C).map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of C.spans) { assert.ok(placeOf(C, s.a), s.a); assert.ok(placeOf(C, s.b), s.b); }
  assert.equal(placeOf(C, "drawing-0-3")?.name, "Value");
  assert.equal(placeOf(C, "drawing-9-0"), null);
  assert.equal(placeOf(C, "nothing-0-0"), null);
});

test("a new map: the first place of each line is next, the plan reaches two places, the rest is uncharted", () => {
  const a = emptyAtlas(7);
  assert.deepEqual(states(a, "drawing", 0), ["next", "planned", "uncharted", "uncharted", "uncharted", "uncharted"]);
  // A set syllabus is charted to the end, and still under the mist.
  assert.deepEqual(states(a, "piano", 0), ["next", ...Array.from({ length: 8 }, () => "planned")]);
  assert.equal(stats(lookAt(C, a, TODAY)).places, 0);
});

test("proof clears a place; the place after waits behind the gate until one finished piece opens it", () => {
  let a = prove(emptyAtlas(7), "drawing-0-0");
  assert.deepEqual(states(a, "drawing", 0), ["proven", "planned", "uncharted", "uncharted", "uncharted", "uncharted"]);
  const look = lookAt(C, a, TODAY), h = hobby("drawing");
  assert.deepEqual(look.gate(h), { level: 0, reach: true });
  assert.ok(!look.canProve("drawing-0-1"), "past a closed gate nothing takes proof");
  assert.equal(prove(a, "drawing-0-1"), a);
  // A gate needs a piece that is named.
  assert.equal(openGate(C, a, "drawing", "  ", at(TODAY)), a);
  a = openGate(C, a, "drawing", "Still life with three pears", at(TODAY));
  assert.deepEqual(a.gates, [{ hobby: "drawing", level: 1, at: at(TODAY), piece: "Still life with three pears" }]);
  assert.deepEqual(states(a, "drawing", 0), ["proven", "next", "planned", "uncharted", "uncharted", "uncharted"]);
  assert.deepEqual(states(a, "drawing", 1), ["next", "planned", "uncharted", "uncharted", "uncharted", "uncharted"]);
  // The next gate isn't in reach until a line gets to its level.
  assert.deepEqual(lookAt(C, a, TODAY).gate(h), { level: 1, reach: false });
  assert.equal(openGate(C, a, "drawing", "Another", at(TODAY)), a);
});

test("a gate out of reach stays shut, and the last level has no gate", () => {
  const a = emptyAtlas(1);
  assert.deepEqual(lookAt(C, a, TODAY).gate(hobby("gaming")), { level: 0, reach: false });
  assert.equal(openGate(C, a, "gaming", "Finished it", at(TODAY)), a);
  const done = setStart(C, a, "gaming", 3);
  assert.equal(lookAt(C, done, TODAY).gate(hobby("gaming")), null);
});

test("a shared skill: proof at one end clears both", () => {
  const a = prove(emptyAtlas(7), "drawing-2-0");
  const look = lookAt(C, a, TODAY);
  assert.equal(look.state("photo-0-0"), "proven");
  assert.ok(look.spanBuilt(C.spans[0]!));
  assert.equal(stats(look).spans, 1);
  assert.equal(stats(look).places, 2);
});

test("where a hobby started: everything before is yours, its gates stand open, and it never fades", () => {
  const a = setStart(C, emptyAtlas(7), "piano", 4);
  assert.deepEqual(states(a, "piano", 0, "2030-01-01").slice(0, 6), ["proven", "proven", "proven", "proven", "next", "planned"]);
  assert.equal(lookAt(C, a, TODAY).open(hobby("piano")), 4);
  assert.deepEqual(setStart(C, a, "piano", 0).starts, {});
  assert.equal(setStart(C, a, "piano", 99), a);
});

test("fading: only the furthest proven place on a line, once its newest proof is old", () => {
  let a = setStart(C, emptyAtlas(7), "cooking", 2);
  a = prove(a, "cooking-0-2", "2027-01-01");
  const later = (days: number) => new Date(Date.UTC(2027, 0, 1 + days)).toISOString().slice(0, 10);
  assert.equal(lookAt(C, a, later(FADE_DAYS)).state("cooking-0-2"), "proven");
  assert.equal(lookAt(C, a, later(FADE_DAYS + 1)).state("cooking-0-2"), "fading");
  assert.equal(lookAt(C, a, later(FADE_DAYS + 1)).state("cooking-0-1"), "proven");
  // Fresh proof pushes the mist back, and says so.
  const again = prove(a, "cooking-0-2", later(FADE_DAYS + 1));
  assert.equal(lookAt(C, again, later(FADE_DAYS + 1)).state("cooking-0-2"), "proven");
  assert.deepEqual(unlocks(C, a, again, later(FADE_DAYS + 1)).map((u) => u.title), ["Clear again: Roasting and searing"]);
});

test("unlocks: new land, what was hidden, what is next, the gate reached", () => {
  const seed = 7, before = emptyAtlas(seed), after = prove(before, "drawing-0-0");
  const got = unlocks(C, before, after, TODAY);
  assert.equal(got[0]?.title, "New land: Confident lines");
  const find = findFor(seed, placeOf(C, "drawing-0-0")!);
  assert.equal(got.some((u) => u.kind === "find"), !!find);
  assert.ok(got.some((u) => u.kind === "gate" && u.title === "You reached the gate of level 2"));
  assert.ok(!got.some((u) => u.kind === "next"), "the place after is behind the gate");
  // Opening the gate lines up the next place and charts one more.
  const open = openGate(C, after, "drawing", "A finished page", at(TODAY));
  const opened = unlocks(C, after, open, TODAY);
  assert.deepEqual(opened.map((u) => u.title), ["Level 2 is open", "Next up: Boxes and forms", "Charted ahead: Perspective"]);
  assert.deepEqual(unlocks(C, open, open, TODAY), []);
});

test("unlocks: a crossing, a lookout when every line reaches a level, a wonder at the far end, the islet after three in a day", () => {
  const cross = unlocks(C, emptyAtlas(1), prove(emptyAtlas(1), "photo-0-0"), TODAY);
  assert.ok(cross.some((u) => u.kind === "crossing" && u.title === "A crossing: Composition" && u.text.startsWith("Composition in Drawing cleared too")));
  let a = setStart(C, emptyAtlas(1), "gaming", 3);
  a = prove(a, "gaming-0-3", TODAY, "18:00");
  a = prove(a, "gaming-1-3", TODAY, "18:30");
  assert.ok(!isletFound(a));
  const end = prove(a, "gaming-2-3", TODAY, "19:00");
  const got = unlocks(C, a, end, TODAY);
  assert.ok(got.some((u) => u.kind === "wonder" && u.title === "Wonder found: The Last Keep"));
  assert.ok(got.some((u) => u.kind === "rare"));
  assert.equal(stats(lookAt(C, end, TODAY)).wonders, 1);
  let b = setStart(C, emptyAtlas(1), "cooking", 1);
  b = prove(prove(b, "cooking-0-1"), "cooking-1-1", TODAY, "19:05");
  assert.ok(unlocks(C, b, prove(b, "cooking-2-1", TODAY, "19:10"), TODAY).some((u) => u.kind === "lookout" && u.text === "Every line in Cooking has reached level 2."));
});

test("focus holds two, goals are one per hobby and come down with proof, tonight's place lasts the day", () => {
  let a = toggleFocus(C, toggleFocus(C, toggleFocus(C, emptyAtlas(1), "drawing"), "piano"), "reading");
  assert.deepEqual(a.focus, ["piano", "reading"]);
  assert.deepEqual(toggleFocus(C, a, "piano").focus, ["reading"]);
  assert.equal(toggleFocus(C, a, "nothing"), a);
  a = setGoal(C, a, "drawing", "drawing-0-0");
  assert.equal(setGoal(C, a, "drawing", "piano-0-0"), a, "a flag stands in its own hobby");
  a = setTonight(C, a, "drawing-0-0", TODAY);
  assert.equal(lookAt(C, a, TODAY).state("drawing-0-0"), "tonight");
  assert.equal(lookAt(C, a, "2027-03-11").state("drawing-0-0"), "next");
  assert.equal(suggest(lookAt(C, a, TODAY))?.id, "drawing-0-0");
  a = prove(a, "drawing-0-0");
  assert.deepEqual(a.goals, {});
  assert.equal(a.tonight, undefined);
  // With nothing lit, the suggestion is the next place in a hobby in focus.
  assert.equal(suggest(lookAt(C, a, TODAY))?.hobby.id, "piano");
  assert.deepEqual(setGoal(C, setGoal(C, a, "piano", "piano-0-8"), "piano", null).goals, {});
});

test("proof can be taken back down, and the same proof isn't hung twice", () => {
  const a = prove(emptyAtlas(1), "reading-0-0");
  assert.equal(prove(a, "reading-0-0"), a);
  assert.deepEqual(removeProof(a, "reading-0-0", at(TODAY)).proofs, []);
  assert.equal(hobbyCount(lookAt(C, a, TODAY), hobby("reading")).found, 1);
  assert.equal(hobbyCount(lookAt(C, a, TODAY), hobby("reading"), 1).found, 0);
});

test("finds depend only on the seed and the place; the water hides water things", () => {
  const all = allPlaces(C);
  assert.deepEqual(all.map((p) => findFor(3, p)), all.map((p) => findFor(3, p)));
  assert.notDeepEqual(all.map((p) => findFor(3, p)?.name), all.map((p) => findFor(4, p)?.name));
  const share = all.filter((p) => findFor(3, p)).length / all.length;
  assert.ok(share > 0.45 && share < 0.75, `about six in ten hide something (${share.toFixed(2)})`);
  for (const p of all.filter((x) => x.hobby.water)) { const f = findFor(3, p); if (f) assert.ok(["jetty", "buoy", "boat"].includes(f.type)); }
});

test("readAtlas keeps what is the chart's and the right shape, and nothing else", () => {
  const raw = {
    seed: 12.9, proofs: [{ place: "drawing-0-0", at: "2027-01-02T10:00", note: "a page of lines", from: "someone" }, { place: "nowhere-0-0", at: "2027-01-02T10:00" }, { place: "drawing-0-0", at: "yesterday" }, 4],
    gates: [{ hobby: "drawing", level: 1, at: "2027-01-03T10:00", piece: "A page" }, { hobby: "drawing", level: 0, at: "2027-01-03T10:00" }, { hobby: "x", level: 1, at: "2027-01-03T10:00" }],
    focus: ["drawing", "x", "piano", "reading"], goals: { drawing: "drawing-0-4", piano: "drawing-0-1" }, starts: { piano: 3, cooking: 0, gaming: 40 },
    tonight: { place: "drawing-0-1", day: "2027-01-04" }, extra: true,
  };
  assert.deepEqual(readAtlas(C, raw, 5), {
    seed: 12, proofs: [{ place: "drawing-0-0", at: "2027-01-02T10:00", note: "a page of lines" }],
    gates: [{ hobby: "drawing", level: 1, at: "2027-01-03T10:00", piece: "A page" }],
    focus: ["piano", "reading"], goals: { drawing: "drawing-0-4" }, starts: { piano: 3 }, tonight: { place: "drawing-0-1", day: "2027-01-04" }, charts: {},
  });
  assert.deepEqual(readAtlas(C, null, 5), emptyAtlas(5));
  assert.deepEqual(readAtlas(C, [1], 5), emptyAtlas(5));
});

test("today's place carries its task: named for the hobby, kept for the day, and finishing it points back to the place", () => {
  const place = placeOf(C, "cooking-0-0");
  assert.ok(place);
  assert.equal(taskName(place), "Cooking: Knife work");
  let a = setTonight(C, emptyAtlas(1), "cooking-0-0", TODAY);
  assert.equal(setTonightTask(a, "cooking-0-1", TODAY, "t1"), a);                    // not today's place
  assert.equal(setTonightTask(a, "cooking-0-0", "2027-03-11", "t1"), a);             // not today
  a = setTonightTask(a, "cooking-0-0", TODAY, "t1");
  assert.deepEqual(a.tonight, { place: "cooking-0-0", day: TODAY, task: "t1" });
  assert.equal(setTonight(C, a, "cooking-0-0", TODAY).tonight?.task, "t1");           // picked again the same day: the task stays
  assert.equal(setTonight(C, a, "cooking-1-0", TODAY).tonight?.task, undefined);      // another place has none yet
  assert.equal(placeOfTask(C, a, "t1", TODAY)?.id, "cooking-0-0");
  assert.equal(placeOfTask(C, a, "t2", TODAY), null);
  assert.equal(placeOfTask(C, a, "t1", "2027-03-11"), null);                          // finished another day: nothing is asked
  assert.equal(placeOfTask(C, prove(a, "cooking-0-0"), "t1", TODAY), null);           // proof already hung: the lantern is out
  assert.deepEqual(readAtlas(C, { seed: 1, tonight: { place: "cooking-0-0", day: TODAY, task: "t1" } }, 1).tonight, { place: "cooking-0-0", day: TODAY, task: "t1" });
  assert.deepEqual(readAtlas(C, { seed: 1, tonight: { place: "cooking-0-0", day: TODAY, task: 7 } }, 1).tonight, { place: "cooking-0-0", day: TODAY });
});

test("a hobby's task goes to the project named for it, else one named Hobbies, else nowhere in particular", () => {
  const projects = [{ id: "1", name: "Inbox" }, { id: "2", name: "Hobbies" }, { id: "3", name: "🎹 Piano" }, { id: "4", name: "Rowing and exercise" }, { id: "5", name: "Music" }];
  assert.equal(projectFor(hobby("piano"), projects), "3");
  assert.equal(projectFor(hobby("rowing"), projects), "4");
  assert.equal(projectFor(hobby("music"), projects), "5");                           // "Music creation" by its first word
  assert.equal(projectFor(hobby("cooking"), projects), "2");
  assert.equal(projectFor(hobby("cooking"), projects.slice(0, 1)), null);
  assert.equal(projectFor(hobby("reading"), [{ id: "9", name: "Proofreading" }]), null);   // a word of its own, not part of one
});

test("the island's clock and calendar, and a year's proof in order", () => {
  assert.deepEqual([0, 2, 5, 8, 11].map(seasonOf), ["winter", "spring", "summer", "autumn", "winter"]);
  assert.deepEqual([4, 5, 7, 16, 17, 19, 20, 23].map(timeOfDay), ["night", "dawn", "day", "day", "dusk", "dusk", "night", "night"]);
  let a = prove(emptyAtlas(1), "reading-0-0", "2027-02-01");
  a = prove(a, "cooking-0-0", "2026-12-30");
  a = prove(a, "music-0-0", "2027-01-05");
  assert.deepEqual(yearProofs(a, 2027).map((p) => p.place), ["music-0-0", "reading-0-0"]);
});

// ---------- proof from workouts (domain/atlasMeasures.ts) ----------
const row = (date: string, distanceM: number, durationSec: number, strokeRate?: number) => ({ date, distanceM, durationSec, strokeRate });

test("measured places: every rule names a place on the water", () => {
  for (const id of MEASURED_PLACES) assert.equal(placeOf(C, id)?.hobby.id, "rowing", id);
  assert.equal(MEASURED_PLACES.length, 15);
  assert.deepEqual(measuredProofs({ rows: [], lifts: [], weights: [] }), []);
});

test("rows: the first day a time was beaten, a longer row counted at its pace, steady rows by length", () => {
  const got = measuredProofs({ lifts: [], weights: [], rows: [
    row("2027-01-04", 2000, 520), row("2027-01-11", 2000, 505), row("2027-01-18", 2000, 470),
    row("2027-01-20", 6000, 1500, 19), row("2027-01-27", 10_500, 2700), row("2027-02-03", 3000, 900),
  ] });
  const by = Object.fromEntries(got.map((p) => [p.place, p]));
  assert.deepEqual(by["rowing-0-1"], { place: "rowing-0-1", at: "2027-01-11T12:00", note: "2,000 m in 8:25", from: "rowing" });
  assert.equal(by["rowing-0-2"]?.at, "2027-01-18T12:00");
  assert.equal(by["rowing-0-4"], undefined);
  assert.equal(by["rowing-0-3"]?.note, "5,000 m in 20:50", "6 km in 25:00 is 5 km in 20:50");
  assert.equal(by["rowing-0-0"]?.note, "25 minutes at 19 strokes a minute");
  assert.equal(by["rowing-2-1"]?.note, "10.5 km in 45:00");
  assert.equal(by["rowing-2-0"]?.at, "2027-01-27T12:00");
  assert.equal(by["rowing-2-2"]?.at, "2027-01-27T12:00", "rows in four weeks running");
  assert.equal(by["rowing-2-3"], undefined);
});

test("a gap of a week starts the count of weeks again", () => {
  const rows = ["2027-01-04", "2027-01-11", "2027-01-25", "2027-02-01", "2027-02-08", "2027-02-15"].map((d) => row(d, 3000, 900));
  assert.equal(measuredProofs({ rows, lifts: [], weights: [] }).find((p) => p.place === "rowing-2-2")?.at, "2027-02-15T12:00");
});

test("lifts: against your weight on the day, with a bar, and not a variation", () => {
  const weights = [{ date: "2027-01-01", kg: 80 }, { date: "2027-02-01", kg: 78 }];
  const lift = (date: string, name: string, topKg: number | null) => ({ date, name, topKg });
  const got = measuredProofs({ rows: [], weights, lifts: [
    lift("2027-01-05", "Squat (Barbell)", 75), lift("2027-01-05", "Front Squat", 90), lift("2027-01-06", "Bench Press (Dumbbell)", 90),
    lift("2027-01-07", "Bench Press (Barbell)", 60), lift("2027-01-08", "Deadlift (Barbell)", 110), lift("2027-02-02", "Squat (Barbell)", 78),
    lift("2027-02-03", "Deadlift (Barbell)", 117), lift("2027-02-04", "Squat (Bodyweight)", null),
  ] });
  const by = Object.fromEntries(got.map((p) => [p.place, p]));
  assert.equal(by["rowing-1-0"]?.at, "2027-01-08T12:00", "all three lifts logged");
  assert.deepEqual(by["rowing-1-1"], { place: "rowing-1-1", at: "2027-02-02T12:00", note: "Squat (Barbell): 78 kg at 78.0 kg bodyweight", from: "lifting" });
  assert.equal(by["rowing-1-2"], undefined);
  assert.equal(by["rowing-1-3"]?.at, "2027-02-03T12:00");
  // No weigh-in, no claim.
  assert.equal(measuredProofs({ rows: [], weights: [], lifts: [lift("2027-01-05", "Squat (Barbell)", 200)] }).length, 0);
});

test("measured proof lands like any other: only where the map can take it", () => {
  let a = emptyAtlas(1);
  for (const p of measuredProofs({ lifts: [], weights: [], rows: [row("2027-01-11", 2000, 505), row("2027-01-12", 2400, 1900, 18)] })) a = addProof(C, a, p);
  assert.deepEqual(a.proofs.map((p) => p.place), ["rowing-0-0", "rowing-2-0"], "2,000 m under 8:30 waits behind the first gate");
});
