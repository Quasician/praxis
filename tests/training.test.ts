// 5.14 Training in the weekly planner: Arete's last four weeks, its weekly plan and the program, read tolerantly and
// turned into each day's training and a few notes. Runs in Los Angeles time (see scripts/test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { likelyHard, parseAreteTraining, parseTraining, plannedKinds, programLine, shortNightPattern, trainingWeek, type AreteTraining, type TrainingDay } from "../src/domain/training";
import { exampleAreteToday } from "../arete/src/shared/bridgeContract";
import { addDays, fromYmd, ymd } from "../src/lib/dates";

const TODAY = "2026-11-27";   // a Friday: planning Saturday through Sunday Dec 6
const back = (n: number) => ymd(addDays(fromYmd(TODAY), -n));
const week = Array.from({ length: 9 }, (_, i) => ymd(addDays(fromYmd(TODAY), i + 1)));

/** 28 days up to today: lift Mon (lower body, hard) and Thu, row Tue and Sat, all done, eight hours a night. */
function history(edit: (d: TrainingDay) => void = () => {}): AreteTraining {
  const days: TrainingDay[] = Array.from({ length: 28 }, (_, i) => {
    const date = back(27 - i), wd = (fromYmd(date).getDay() + 6) % 7;
    const planned = wd === 0 || wd === 3 ? ["lift"] : wd === 1 || wd === 5 ? ["row"] : [];
    const d: TrainingDay = { date, sleepMinutes: 480, planned, sessions: planned.map((k) => ({ kind: k, minutes: 45, hard: wd === 0 })) };
    edit(d);
    return d;
  });
  return { plan: [["lift"], ["row"], [], ["lift"], [], ["row"], []], program: { name: "Base", kind: "row", start: "2026-11-09", weeks: 4 }, days };
}

test("training: read tolerantly, dropping odd days and sessions rather than the lot", () => {
  const t = parseTraining({
    plan: [["row", 3], null], program: { name: "Base", kind: "row", start: "Nov 9", weeks: 4 },
    days: [{ date: "2026-11-26", sleepMinutes: -1, planned: ["row"], sessions: [{ kind: "row", minutes: 0, hard: "yes" }, { minutes: 20 }] }, { date: "soon" }, null],
  })!;
  assert.deepEqual(t.plan, [["row"], [], [], [], [], [], []]);
  assert.equal(t.program, null);
  assert.deepEqual(t.days, [{ date: "2026-11-26", sleepMinutes: null, planned: ["row"], sessions: [{ kind: "row", minutes: null, hard: false }] }]);
  assert.equal(parseTraining(undefined), null);
  assert.equal(parseTraining({ plan: [] }), null);
});

test("training: still read from a file two days old, not from one older or from the future", () => {
  const file = (date: string) => JSON.parse(JSON.stringify(exampleAreteToday(date)));
  assert.ok(parseAreteTraining(file(TODAY), TODAY));
  assert.ok(parseAreteTraining(file(back(3)), TODAY));
  assert.equal(parseAreteTraining(file(back(4)), TODAY), null);
  assert.equal(parseAreteTraining(file(week[0]), TODAY), null);
  assert.equal(parseAreteTraining({ ...file(TODAY), app: "praxis" }, TODAY), null);
  const old = file(TODAY); delete old.training;
  assert.equal(parseAreteTraining(old, TODAY), null);   // Arete before 0.30
});

test("training: a day's sessions come from the plan and the habits scheduled that weekday, without counting a kind twice", () => {
  const t = history();
  assert.deepEqual(plannedKinds(t, week[2]), ["lift"]);   // Mon Nov 30
  t.plan[0] = ["lift", "walk"];
  assert.deepEqual(plannedKinds(t, week[2]), ["lift", "walk"]);
  t.plan[0] = [];
  assert.deepEqual(plannedKinds(t, week[2]), ["lift"], "the habit still counts with nothing in the plan");
  assert.equal(likelyHard(t, week[2], "lift"), true);
  assert.equal(likelyHard(t, week[5], "lift"), false);    // Thu
});

test("training: the program's week, its last week, and a program about to start", () => {
  const p = { name: "Base", kind: "row", start: "2026-11-09", weeks: 4 };
  assert.equal(programLine(p, week), "Base · week 4 of 4 (the last)");   // Mon Nov 30 is in week 4
  assert.equal(programLine({ ...p, weeks: 8 }, week), "Base · week 4 of 8");
  assert.equal(programLine({ ...p, start: "2026-12-02" }, week), "Base · week 1 of 4");
  assert.equal(programLine({ ...p, start: "2026-12-10" }, week), "Base starts Thu, Dec 10");
  assert.equal(programLine({ ...p, start: "2026-12-30" }, week), null);
  assert.equal(programLine({ ...p, start: "2026-10-01" }, week), null);   // long over
});

test("training: two hard days in a row get a note, and so does a hard day right after yesterday's", () => {
  const t = history();
  assert.deepEqual(trainingWeek(t, week)!.notes, []);
  // Tuesday's row turns into intervals: Monday then Tuesday.
  const hardTue = history((d) => { if ((fromYmd(d.date).getDay() + 6) % 7 === 1) d.sessions.forEach((s) => { s.hard = true; }); });
  const w = trainingWeek(hardTue, week)!;
  assert.deepEqual(w.days.find((d) => d.key === "2026-12-01")!.sessions, [{ kind: "row", hard: true }]);
  assert.match(w.notes[0], /^Tue's row is usually hard, and so was Mon: two hard days in a row/);
  // Planning from Saturday after a hard Friday: Friday was today, so it's in the history.
  const hardFri = history((d) => { if (d.date === TODAY) d.sessions = [{ kind: "hike", minutes: 180, hard: true }]; });
  hardFri.days.filter((d) => (fromYmd(d.date).getDay() + 6) % 7 === 5).forEach((d) => d.sessions.forEach((s) => { s.hard = true; }));
  assert.match(trainingWeek(hardFri, week)!.notes[0], /^Sat's row is usually hard, and so was Fri/);
});

test("training: the week's load against the last four weeks", () => {
  const t = history();
  t.plan = [["lift", "row"], ["row", "lift"], ["row"], ["lift", "row"], ["row"], ["row", "lift"], ["walk"]];
  assert.match(trainingWeek(t, week)!.notes.join(" "), /^\d+ sessions planned, and you've done about 4 a week lately/);
  const light = history((d) => { d.planned = []; });
  light.plan = [["lift"], [], [], [], [], [], []];
  assert.match(trainingWeek(light, week)!.notes.join(" "), /^1 session planned, fewer than the 4 a week/);
});

test("training: missed sessions after short nights, only when the difference is clear", () => {
  // Short nights before four of the eight Monday and Thursday lifts, and those four were missed.
  let shorts = 0;
  const t = history((d) => {
    if (d.planned[0] === "lift" && d.date !== TODAY && shorts < 4) { shorts++; d.sleepMinutes = 330; d.sessions = []; }
  });
  const p = shortNightPattern(t)!;
  assert.deepEqual([p.shortMissed, p.short, p.otherMissed], [4, 4, 0]);
  assert.match(trainingWeek(t, week)!.notes.at(-1)!, /^After a short night you missed 4 of 4 planned training days, against 0 of \d+ otherwise/);
  // Short nights that change nothing: no note.
  shorts = 0;
  const fine = history((d) => { if (d.planned.length && shorts < 4) { shorts++; d.sleepMinutes = 330; } });
  assert.equal(shortNightPattern(fine), null);
  // No watch: no pattern.
  assert.equal(shortNightPattern(history((d) => { d.sleepMinutes = null; })), null);
});

test("training: nothing to show without Arete's history", () => {
  assert.equal(trainingWeek(null, week), null);
  assert.equal(trainingWeek({ plan: [[], [], [], [], [], [], []], program: null, days: [] }, week), null);
});

test("training (property): every planned day gets its entry, notes stay few, and odd input never throws", () => {
  const session = fc.record({ kind: fc.constantFrom("lift", "row", "walk"), minutes: fc.option(fc.integer({ min: 1, max: 200 })), hard: fc.boolean() });
  const day = (i: number) => fc.record({ sleepMinutes: fc.option(fc.integer({ min: 200, max: 600 })), planned: fc.array(fc.constantFrom("lift", "row"), { maxLength: 2 }), sessions: fc.array(session, { maxLength: 3 }) })
    .map((d) => ({ ...d, date: back(27 - i) }));
  fc.assert(fc.property(
    fc.tuple(...Array.from({ length: 28 }, (_, i) => day(i))),
    fc.array(fc.array(fc.constantFrom("lift", "row", "walk"), { maxLength: 2 }), { minLength: 7, maxLength: 7 }),
    fc.anything(),
    (days, plan, junk) => {
      const t = parseTraining({ plan, program: null, days })!;
      const w = trainingWeek(t, week);
      if (w) {
        assert.deepEqual(w.days.map((d) => d.key), week);
        assert.ok(w.notes.length <= 3);
      }
      parseTraining(junk);
      parseAreteTraining(junk, TODAY);
    },
  ), { numRuns: 200 });
});
