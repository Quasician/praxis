// "+ Log" in the combined app: the meal a time of day is, and weigh-ins and session lengths as typed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { minutesOf, slotAt, weightOf } from "../src/domain/logEntry";

const at = (h: number, m = 0) => new Date(2026, 11, 5, h, m);

test("the meal is the time of day's", () => {
  assert.equal(slotAt(at(7)), "breakfast");
  assert.equal(slotAt(at(10, 59)), "breakfast");
  assert.equal(slotAt(at(11)), "lunch");
  assert.equal(slotAt(at(14, 59)), "lunch");
  assert.equal(slotAt(at(15)), "snack");
  assert.equal(slotAt(at(17)), "dinner");
  assert.equal(slotAt(at(20, 59)), "dinner");
  assert.equal(slotAt(at(21)), "snack");
  assert.equal(slotAt(at(3)), "snack");
  assert.equal(slotAt(at(4)), "breakfast");
});

test("a weigh-in is a believable number for the units", () => {
  assert.equal(weightOf("181.4", "lb"), 181.4);
  assert.equal(weightOf(" 181,4 lb ", "lb"), 181.4);
  assert.equal(weightOf("82.35kg", "kg"), 82.35);
  assert.equal(weightOf("82", "lb"), 82);
  assert.equal(weightOf("59", "lb"), null);
  assert.equal(weightOf("701", "lb"), null);
  assert.equal(weightOf("26", "kg"), null);
  assert.equal(weightOf("321", "kg"), null);
  assert.equal(weightOf("heavy", "lb"), null);
  assert.equal(weightOf("", "kg"), null);
});

test("a session's length in minutes, hours and minutes, or h:mm", () => {
  assert.equal(minutesOf("45"), 45);
  assert.equal(minutesOf("45 min"), 45);
  assert.equal(minutesOf("45m"), 45);
  assert.equal(minutesOf("1h 10m"), 70);
  assert.equal(minutesOf("1:10"), 70);
  assert.equal(minutesOf("2h"), 120);
  assert.equal(minutesOf("0"), null);
  assert.equal(minutesOf("601"), null);
  assert.equal(minutesOf("a while"), null);
});
