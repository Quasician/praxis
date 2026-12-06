// The body in the record: what sleep and training do to how much of the plan gets done, and the short-night capacity.
import test from "node:test";
import assert from "node:assert/strict";
import { bodyDays, bodyInsights, insights, shortNightCapacity, type RecordDay } from "../src/domain/record";
import type { TrainingDay } from "../src/domain/training";
import { addDays, startOfToday, ymd } from "../src/lib/dates";

const ago = (n: number) => ymd(addDays(startOfToday(), -n));
const TODAY = ago(0);
const rec = (n: number, plannedMin: number, doneMin: number): RecordDay => ({ day: ago(n), weekday: addDays(startOfToday(), -n).getDay(), planned: 3, done: 2, plannedMin, doneMin, committed: 0, committedDone: 0 });
const night = (n: number, sleepMinutes: number | null, trained = false): TrainingDay => ({ date: ago(n), sleepMinutes, planned: [], sessions: trained ? [{ kind: "lift", minutes: 50, hard: false }] : [] });

/** 12 past days: every third one after a short night (5h) and half done; the rest after 7h30 and nearly all done. */
function fortnight() {
  const days: RecordDay[] = [], body: TrainingDay[] = [];
  for (let i = 12; i >= 1; i--) {
    const short = i % 3 === 0;
    days.push(rec(i, 240, short ? 120 : 225));
    body.push(night(i, short ? 300 : 450, i % 2 === 0));
  }
  return { days, body };
}

test("bodyDays pairs each planned day with that morning's sleep, short against your usual, and whether you trained", () => {
  const { days, body } = fortnight();
  const bd = bodyDays(days, body);
  assert.equal(bd.length, 11, "the last day of the history may not be over, so it's left out");
  assert.equal(bd.filter((d) => d.short).length, 4);
  assert.equal(bd.find((d) => d.day.day === ago(6))?.trained, true);
  // 6h50m is short when you usually sleep 8h30 (under 85%), not when you usually sleep 7h.
  const usual = (m: number) => Array.from({ length: 8 }, (_, i) => night(i + 3, m));
  const one = [rec(2, 60, 60)];
  assert.equal(bodyDays(one, [night(2, 410), ...usual(510), night(1, 500)])[0]?.short, true);
  assert.equal(bodyDays(one, [night(2, 410), ...usual(420), night(1, 420)])[0]?.short, false);
  assert.equal(bodyDays(one, [night(2, null), night(1, 420)])[0]?.short, null);
});

test("a short night that costs you is said, with the numbers behind it", () => {
  const { days, body } = fortnight();
  const says = bodyInsights(days, body);
  const sleep = says.find((s) => s.id === "sleep");
  assert.ok(sleep);
  assert.equal(sleep.text, "After a short night you finish 50% of the plan; after a good one, 94%.");
  assert.match(sleep.detail, /^4 days after under 6h/);
  // Training here makes no difference worth saying.
  assert.equal(says.find((s) => s.id === "trained"), undefined);
  // And it leads what the record says.
  assert.equal(insights(days, null, undefined, body)[0]?.id, "sleep");
});

test("nothing is said with too few days on a side, or too small a gap", () => {
  const { days, body } = fortnight();
  assert.deepEqual(bodyInsights(days.slice(-5), body), []);
  assert.deepEqual(bodyInsights(days.map((d) => ({ ...d, doneMin: 200 })), body), []);
  assert.deepEqual(bodyInsights(days, []), []);
  assert.deepEqual(insights(days, null, undefined).filter((s) => s.id === "sleep" || s.id === "trained"), []);
});

test("training days that go better, or worse, are said either way", () => {
  const days: RecordDay[] = [], body: TrainingDay[] = [];
  for (let i = 10; i >= 1; i--) { days.push(rec(i, 200, i % 2 ? 190 : 100)); body.push(night(i, 450, i % 2 === 1)); }
  body.push(night(0, 450));
  const t = bodyInsights(days, body).find((s) => s.id === "trained");
  assert.equal(t?.text, "On days you train you finish 95% of the plan; on days you don't, 50%.");
  const worse = bodyInsights(days, body.map((b) => ({ ...b, sessions: b.sessions.length || b.date === TODAY ? [] : [{ kind: "row", minutes: 30, hard: false }] }))).find((s) => s.id === "trained");
  assert.match(worse?.text ?? "", /plan lighter around a session/);
});

test("after a short night that the record says costs you, today's capacity is what you finish on those days", () => {
  const { days, body } = fortnight();
  const cap = shortNightCapacity(days, [...body, night(0, 320)], TODAY);
  assert.deepEqual(cap, { min: 120, days: 4, slept: 320 });
  assert.equal(shortNightCapacity(days, [...body, night(0, 450)], TODAY), null, "a good night: the usual capacity stands");
  assert.equal(shortNightCapacity(days, [...body, night(0, null)], TODAY), null, "no sleep reading");
  assert.equal(shortNightCapacity(days.map((d) => ({ ...d, doneMin: 220 })), [...body, night(0, 320)], TODAY), null, "short nights don't cost you");
});

test("the edges: exactly four days a side and a 15-point gap are enough; a night well under your usual is short", () => {
  // 4 short days at 60% and 4 good ones at 75%: a gap of exactly 15 points. Training only on the good days.
  const days: RecordDay[] = [], body: TrainingDay[] = [];
  for (let i = 8; i >= 1; i--) { const short = i <= 4; days.push(rec(i, 100, short ? 60 : 75)); body.push(night(i, short ? 300 : 480, !short)); }
  const says = bodyInsights(days, [...body, night(0, 330)]);
  assert.deepEqual(says.map((s) => s.id), ["sleep", "trained"]);
  assert.equal(says[1]?.detail, "4 planned days with a session, 4 without.");
  assert.deepEqual(bodyInsights(days.map((d, i) => (i === 0 ? { ...d, doneMin: 74 } : d)), [...body, night(0, 330)]).map((s) => s.id), [], "a gap just under 15 points");
  assert.deepEqual(bodyInsights(days, body).map((s) => s.id), [], "without today's night the last day is left out: three short days");
  // 6h40 is not under six hours, but is under 85% of an 8-hour usual (6h48): short, so the capacity drops.
  const usual = [...body.map((b) => ({ ...b, sleepMinutes: b.sleepMinutes === 300 ? 300 : 480 })), night(10, 480), night(11, 480), night(12, 480)];
  assert.equal(shortNightCapacity(days, [...usual, night(0, 400)], TODAY)?.slept, 400);
  assert.equal(shortNightCapacity(days, [...usual, night(0, 420)], TODAY), null, "7h of an 8h usual is fine");
});
