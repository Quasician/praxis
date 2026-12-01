// 5.2 Where you left off: a one-line note per task, pruned by age and count.
import test from "node:test";
import assert from "node:assert/strict";
import { resumeOf, withResume } from "../src/domain/resume";
import type { Config } from "../src/lib/types";

const now = new Date("2026-11-30T20:00:00.000Z");
const daysAgo = (n: number) => new Date(+now - n * 864e5).toISOString();

test("resume: a note is saved trimmed, with when it was written", () => {
  const c = withResume({} as Config, "t1", "  Next: write the intro  ", now);
  assert.deepEqual(c.resume, { t1: { text: "Next: write the intro", at: now.toISOString() } });
  assert.equal(resumeOf(c, "t1"), "Next: write the intro");
});

test("resume: empty, blank or null text clears the note", () => {
  const c = { resume: { t1: { text: "x", at: daysAgo(1) }, t2: { text: "y", at: daysAgo(1) } } } as Config;
  assert.deepEqual(Object.keys(withResume(c, "t1", "", now).resume!), ["t2"]);
  assert.deepEqual(Object.keys(withResume(c, "t1", "   ", now).resume!), ["t2"]);
  assert.deepEqual(Object.keys(withResume(c, "t1", null, now).resume!), ["t2"]);
});

test("resume: a new note replaces the old one for that task", () => {
  const c = withResume(withResume({} as Config, "t1", "first", new Date(+now - 1000)), "t1", "second", now);
  assert.equal(resumeOf(c, "t1"), "second");
});

test("resume: a note is cut to 280 characters", () => {
  assert.equal(resumeOf(withResume({} as Config, "t", "a".repeat(400), now), "t").length, 280);
});

test("resume: notes older than 60 days are dropped", () => {
  const c = { resume: { old: { text: "o", at: daysAgo(61) }, edge: { text: "e", at: daysAgo(60) }, fresh: { text: "f", at: daysAgo(2) } } } as Config;
  const r = withResume(c, "new", "n", now).resume!;
  assert.deepEqual(Object.keys(r).sort(), ["edge", "fresh", "new"]);
});

test("resume: at most 200 notes, the newest kept, newest first", () => {
  const resume: NonNullable<Config["resume"]> = {};
  for (let i = 0; i < 210; i++) resume[`t${i}`] = { text: String(i), at: new Date(+now - (i + 1) * 60_000).toISOString() };
  const r = withResume({ resume } as Config, "latest", "hi", now).resume!;
  const keys = Object.keys(r);
  assert.equal(keys.length, 200);
  assert.equal(keys[0], "latest");
  assert.equal(keys[199], "t198");
  assert.equal(r.t199, undefined);
});

test("resume: the rest of the config and the input are left as they were", () => {
  const c = { lastOpen: "2026-11-29", resume: { a: { text: "x", at: daysAgo(1) } } } as Config;
  const out = withResume(c, "b", "y", now);
  assert.equal(out.lastOpen, "2026-11-29");
  assert.notEqual(out, c);
  assert.deepEqual(Object.keys(c.resume!), ["a"]);
});

test("resumeOf: nothing saved reads as empty", () => {
  assert.equal(resumeOf(null, "t"), "");
  assert.equal(resumeOf(undefined, "t"), "");
  assert.equal(resumeOf({} as Config, "t"), "");
  assert.equal(resumeOf({ resume: {} } as Config, "t"), "");
});
