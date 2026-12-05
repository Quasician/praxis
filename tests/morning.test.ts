// "This morning" on Day in the combined app: last night, the scale, the plate and the readiness line, from Arete's side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { morningOf } from "../src/domain/morning";

const base = { today: "2026-12-05", nights: [], meals: [], weight: null, readiness: null };

test("nothing to say: no block at all", () => {
  assert.equal(morningOf(base), null);
});

test("last night is the latest night that ended today or yesterday, with its HRV", () => {
  const m = morningOf({ ...base, nights: [
    { date: "2026-12-03", minutes: 300, hrvAvg: 30 },
    { date: "2026-12-05", minutes: 444, hrvAvg: 47.6 },
    { date: "2026-12-04", minutes: 400, hrvAvg: null },
  ] });
  assert.deepEqual(m?.stats, [{ value: "7h 24m", label: "slept · HRV 48" }]);
  assert.deepEqual(morningOf({ ...base, nights: [{ date: "2026-12-04", minutes: 425, hrvAvg: null }] })?.stats, [{ value: "7h 05m", label: "slept" }]);
  assert.equal(morningOf({ ...base, nights: [{ date: "2026-12-03", minutes: 425, hrvAvg: 40 }] }), null, "an older night isn't last night");
  assert.equal(morningOf({ ...base, nights: [{ date: "2026-12-05", minutes: null, hrvAvg: 40 }] }), null, "a night with no sleep time says nothing");
});

test("the weight trend and today's calories, counting only meals with a number", () => {
  const m = morningOf({ ...base, weight: { trend: 181.44, units: "lb" }, meals: [{ kcal: 640 }, { kcal: null }, { kcal: 1510.4 }] });
  assert.deepEqual(m?.stats, [{ value: "181.4", label: "lb, trend" }, { value: "2,150", label: "kcal today" }]);
  assert.equal(morningOf({ ...base, meals: [{ kcal: null }] }), null);
});

test("the readiness line only when it comes from a real night", () => {
  assert.deepEqual(morningOf({ ...base, readiness: { suggest: "low", why: "Short night: 5 h 10 m.", hasSleep: true } })?.ready, { full: false, text: "Short night: 5 h 10 m." });
  assert.deepEqual(morningOf({ ...base, readiness: { suggest: "full", why: "Rested.", hasSleep: true } })?.ready, { full: true, text: "Rested." });
  assert.equal(morningOf({ ...base, readiness: { suggest: "full", why: "No sleep data.", hasSleep: false } }), null);
});
