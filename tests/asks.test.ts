// 5.0 one thing asking at a time, and the short what's-new card.
import test from "node:test";
import assert from "node:assert/strict";
import { needLabel, needsYou, pickAsk, pickNudge, GENTLE_GAP, ASK_ORDER } from "../src/domain/asks";
import { NEWS, newer, newsSince } from "../src/data/news";

test("in the app: the most important ask shows, the rest wait; nothing while a ritual is open", () => {
  assert.deepEqual(pickAsk({ "whats-new": true, "check-in": true, "catch-up": true }), { now: "check-in", waiting: 2 });
  assert.deepEqual(pickAsk({ overload: true, "catch-up": true, stale: true }), { now: "catch-up", waiting: 2 }, "what was left behind is sorted first");
  assert.deepEqual(pickAsk({ "whats-new": true }), { now: "whats-new", waiting: 0 });
  assert.deepEqual(pickAsk({ "check-in": true }, true), { now: null, waiting: 1 });
  assert.deepEqual(pickAsk({}), { now: null, waiting: 0 });
});

test("one list for what needs you: everything due, most important first, the one you picked open", () => {
  assert.deepEqual(needsYou({ "whats-new": true, decide: true, "check-in": true }), { list: ["check-in", "decide", "whats-new"], open: "check-in" });
  assert.deepEqual(needsYou({ "whats-new": true, decide: true, "check-in": true }, "decide"), { list: ["check-in", "decide", "whats-new"], open: "decide" });
  assert.deepEqual(needsYou({ "check-in": true }, "decide"), { list: ["check-in"], open: "check-in" }, "a pick that's answered falls back to the first");
  assert.deepEqual(needsYou({ "check-in": true, stale: true }, null, true), { list: [], open: null }, "nothing while a routine is open");
  assert.deepEqual(needsYou({}), { list: [], open: null });
});

test("what needs you is said in plain words, with no app jargon", () => {
  const words = ASK_ORDER.flatMap((k) => [needLabel(k, 1, "6.15.0"), needLabel(k, 3, "6.15.0")]);
  assert.deepEqual(Object.fromEntries(ASK_ORDER.map((k) => [k, [needLabel(k), needLabel(k, 2, "6.15.0")]])), {
    "check-in": ["How did it go?", "How did 2 tasks go?"],
    "catch-up": ["What Praxis moved while you were behind", "What Praxis moved while you were behind"],
    overload: ["Today was too full", "Today was too full"],
    stale: ["A task keeps getting pushed back", "2 tasks keep getting pushed back"],
    decide: ["1 task to decide on", "2 tasks to decide on"],
    "whats-new": ["What's new", "What's new in 6.15.0"],
  });
  assert.equal(needLabel("decide", 1), "1 task to decide on");
  assert.equal(needLabel("decide", 4), "4 tasks to decide on");
  assert.equal(needLabel("check-in", 2), "How did 2 tasks go?");
  assert.equal(needLabel("whats-new", 1, "6.15.0"), "What's new in 6.15.0");
  for (const w of words) assert.doesNotMatch(w, /\b(block|commit|star|record|gate|ritual|triage|overload|stale)/i, w);
});

test("on the desktop: one reminder at a time, gentle ones spaced out, nothing while the gate is up", () => {
  const start = { kind: "start" }, ended = { kind: "block-end" }, heads = { kind: "heads-up" };
  assert.equal(pickNudge([heads, start], { looking: false, gateOpen: false, sinceLast: 1e9 }).show, start);   // tied to a moment: first
  assert.equal(pickNudge([ended], { looking: false, gateOpen: false, sinceLast: GENTLE_GAP - 1 }).show, null);   // too soon after the last
  assert.equal(pickNudge([ended], { looking: false, gateOpen: false, sinceLast: GENTLE_GAP }).show, ended);
  const r = pickNudge([ended, start], { looking: true, gateOpen: false, sinceLast: 1e9 });
  assert.equal(r.show, start); assert.deepEqual(r.settle, [ended]);   // looking at Praxis: the check-in asks there
  assert.equal(pickNudge([start], { looking: false, gateOpen: true, sinceLast: 1e9 }).show, null);
});

test("what's new: the versions since the one you saw, newest first, at most three", () => {
  assert.equal(newer("5.0.0", "4.7.0"), true); assert.equal(newer("4.10.0", "4.9.1"), true); assert.equal(newer("4.7.0", "4.7.0"), false);
  assert.deepEqual(newsSince("4.6.0", "5.0.0").map((n) => n.v), ["5.0.0", "4.7.0"]);
  assert.deepEqual(newsSince("5.0.0", "5.0.0"), []);
  assert.deepEqual(newsSince(undefined, "5.0.0"), []);   // a fresh install has nothing to announce
  assert.ok(NEWS.every((n) => n.lines.length >= 1 && n.lines.every((l) => l.length < 160)), "keep each line short");
});
