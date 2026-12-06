// 3.7 rewards: the kept streak, the aurora, the shooting star, completion notes and the Sunday letter.
import test from "node:test";
import assert from "node:assert/strict";
import { auroraEarned, auroraOn, keptStreak, letterWeek, meteorAge, noteFor, plainLetter, type Rewards } from "../src/domain/rewards";
import type { DayStat } from "../src/domain/progress";

const stat = (day: string, committed: number, committedDone: number): DayStat => ({ day, planned: committed, plannedDone: committedDone, committed, committedDone, extra: 0 });
const kept = (day: string) => stat(day, 2, 2);
const missed = (day: string) => stat(day, 2, 1);
const free = (day: string) => stat(day, 0, 0);

// ---------- keptStreak ----------

test("streak: counts kept days back from yesterday until one wasn't kept", () => {
  assert.equal(keptStreak([kept("d1"), missed("d2"), kept("d3"), kept("d4"), stat("d5", 1, 0)], "d5"), 2);
});

test("streak: days with no commitments neither count nor break it", () => {
  assert.equal(keptStreak([kept("d1"), free("d2"), kept("d3"), free("d4")], "d5"), 2);
});

test("streak: today adds once it's kept but never breaks it", () => {
  assert.equal(keptStreak([kept("d1"), kept("d2")], "d3"), 2);
  assert.equal(keptStreak([kept("d1"), kept("d2"), stat("d3", 3, 1)], "d3"), 2);
  assert.equal(keptStreak([kept("d1"), kept("d2"), stat("d3", 3, 3)], "d3"), 3);
});

test("streak: doing more than you committed still counts as kept", () => {
  assert.equal(keptStreak([stat("d1", 1, 2)], "d2"), 1);
});

test("streak: nothing to go on is zero", () => {
  assert.equal(keptStreak([], "d1"), 0);
  assert.equal(keptStreak([missed("d1")], "d2"), 0);
});

// ---------- aurora ----------

const evening = new Date(2026, 10, 30, 20, 0);

test("aurora: earned at 7, 14, 21… and stays until 10am tomorrow", () => {
  const a = auroraEarned(7, undefined, "2026-11-30", evening);
  assert.deepEqual(a, { earned: "2026-11-30", until: new Date(2026, 11, 1, 10, 0).toISOString(), streak: 7 });
  assert.equal(auroraEarned(14, undefined, "2026-11-30", evening)?.streak, 14);
  for (const s of [0, 6, 8, 13]) assert.equal(auroraEarned(s, undefined, "2026-11-30", evening), null, `streak ${s}`);
});

test("aurora: not earned twice on the same day", () => {
  const prev: Rewards = { aurora: { earned: "2026-11-30", until: "2026-12-01T18:00:00.000Z", streak: 7 } };
  assert.equal(auroraEarned(7, prev, "2026-11-30", evening), null);
});

test("aurora: not earned again for the same streak while the last one is recent", () => {
  const prev: Rewards = { aurora: { earned: "2026-11-29", until: new Date(2026, 10, 30, 10).toISOString(), streak: 7 } };
  assert.equal(auroraEarned(7, prev, "2026-11-30", evening), null);
});

test("aurora: a longer streak earns it again; so does an old one long gone", () => {
  const recent: Rewards = { aurora: { earned: "2026-11-23", until: new Date(2026, 10, 29, 10).toISOString(), streak: 7 } };
  assert.equal(auroraEarned(14, recent, "2026-11-30", evening)?.streak, 14);
  const old: Rewards = { aurora: { earned: "2026-10-01", until: new Date(2026, 9, 2, 10).toISOString(), streak: 14 } };
  assert.equal(auroraEarned(7, old, "2026-11-30", evening)?.streak, 7);
});

test("aurora: shows until its time is up", () => {
  const r: Rewards = { aurora: { earned: "2026-11-30", until: "2026-12-01T18:00:00.000Z", streak: 7 } };
  assert.equal(auroraOn(r, Date.parse("2026-12-01T17:59:00Z")), true);
  assert.equal(auroraOn(r, Date.parse("2026-12-01T18:00:00Z")), false);
  assert.equal(auroraOn(undefined), false);
  assert.equal(auroraOn({ aurora: null }), false);
});

// ---------- shooting star ----------

test("meteor: its age in seconds for three hours, then gone", () => {
  const r: Rewards = { meteorAt: "2026-11-30T12:00:00.000Z" };
  const t0 = Date.parse(r.meteorAt!);
  assert.equal(meteorAge(r, t0), 0);
  assert.equal(meteorAge(r, t0 + 90_000), 90);
  assert.equal(meteorAge(r, t0 + 3 * 3600_000 - 1000), 3 * 3600 - 1);
  assert.equal(meteorAge(r, t0 + 3 * 3600_000), null);
  assert.equal(meteorAge(r, t0 - 1000), null, "a star from the future (clock skew) isn't shown");
  assert.equal(meteorAge({}, t0), null);
  assert.equal(meteorAge(undefined, t0), null);
});

// ---------- notes ----------

const C4 = 261.6256;
const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 0.01, `${a} ≈ ${b}`);

test("notes: off is silent", () => {
  assert.equal(noteFor("off", 3), null);
});

test("notes: the first completion is middle C, then the scale climbs", () => {
  near(noteFor("pentatonic", 0), C4);
  near(noteFor("pentatonic", 1), C4 * Math.pow(2, 2 / 12));
  near(noteFor("major", 3), C4 * Math.pow(2, 5 / 12));
  near(noteFor("minor", 2), C4 * Math.pow(2, 3 / 12));
  near(noteFor("lydian", 3), C4 * Math.pow(2, 6 / 12));
});

test("notes: the second time through the scale is an octave up, and after two octaves it starts again", () => {
  near(noteFor("pentatonic", 5), C4 * 2);
  near(noteFor("pentatonic", 10), C4);
  near(noteFor("major", 14), C4);
  near(noteFor("major", 7), C4 * 2);
});

test("notes: every note climbs within the two octaves", () => {
  for (const s of ["pentatonic", "major", "minor", "dorian", "lydian"] as const) {
    const ns = Array.from({ length: 30 }, (_, i) => noteFor(s, i)!);
    for (let i = 1; i < ns.length; i++) if (ns[i] < ns[i - 1]) near(ns[i], C4);
    assert.ok(Math.max(...ns) < C4 * 4, s);
  }
});

test("notes: a negative count wraps rather than breaking", () => {
  const n = noteFor("pentatonic", -1);
  assert.ok(n !== null && Number.isFinite(n));
  near(n, noteFor("pentatonic", 9)!);
});

// ---------- the Sunday letter ----------

test("letterWeek: the Sunday that starts the week", () => {
  assert.equal(letterWeek(new Date(2026, 10, 29, 18)), "2026-11-29");       // Sunday
  assert.equal(letterWeek(new Date(2026, 11, 5, 23, 59)), "2026-11-29");    // Saturday
  assert.equal(letterWeek(new Date(2026, 11, 1, 0, 1)), "2026-11-29");      // Tuesday, new month
  assert.equal(letterWeek(new Date(2027, 0, 2, 12)), "2026-12-27");         // across the year
});

test("plainLetter: what happened, in plain words", () => {
  const l = plainLetter({ done: [], total: 5, busiest: "Tuesday", kept: 3, committedDays: 4, projects: [{ name: "Garden", lit: 2 }, { name: "Taxes", lit: 1, finished: true }, { name: "Idle", lit: 0 }] });
  assert.deepEqual(l.paragraphs, [
    "You finished 5 things this week, most of them on Tuesday.",
    "You did all your must-dos on 3 of the 4 days you picked them.",
    "Garden: 2 stars lit. Taxes is finished.",
  ]);
  assert.equal(l.suggestion, undefined);
});

test("plainLetter: one thing, one star, no busiest day", () => {
  const l = plainLetter({ done: [], total: 1, kept: 0, committedDays: 0, projects: [{ name: "Garden", lit: 1 }] });
  assert.deepEqual(l.paragraphs, ["You finished 1 thing this week.", "Garden: 1 star lit."]);
});

test("plainLetter: a quiet week says so and nothing more", () => {
  assert.deepEqual(plainLetter({ done: [], total: 0, kept: 0, committedDays: 0, projects: [] }).paragraphs, ["A quiet week. That happens; the sky keeps."]);
});
