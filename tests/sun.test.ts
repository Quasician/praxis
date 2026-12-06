// Sunrise and sunset for the Horizon's sky, and the colour stops drawn from them.
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LAT, DEFAULT_LNG, herePlace, placeFor, skyStops, sunTimes } from "../src/domain/sun";

// The test runner pins TZ to America/Los_Angeles, so times are Pacific (PDT in summer, PST in winter).
const close = (got: number, want: number, tol = 10) => assert.ok(Math.abs(got - want) <= tol, `${got} vs ${want} (±${tol} min)`);
const hm = (h: number, m: number) => h * 60 + m;

test("sun: Bay Area summer solstice is about 5:48 to 8:33 (PDT)", () => {
  const s = sunTimes(new Date(2026, 5, 21, 12));
  close(s.rise, hm(5, 48));
  close(s.set, hm(20, 33));
});

test("sun: Bay Area winter solstice is about 7:20 to 4:55 (PST)", () => {
  const s = sunTimes(new Date(2026, 11, 21, 12));
  close(s.rise, hm(7, 20));
  close(s.set, hm(16, 55));
});

test("place: Pacific time (the test runner's zone) is the Bay Area, and that's the default", () => {
  assert.deepEqual(herePlace(new Date(2026, 5, 1)), { lat: DEFAULT_LAT, lng: DEFAULT_LNG });
  assert.deepEqual(placeFor("America/Los_Angeles", -480), { lat: DEFAULT_LAT, lng: DEFAULT_LNG });
});

test("place: a known zone is its city", () => {
  assert.deepEqual(placeFor("Asia/Kolkata", 330), { lat: 19.1, lng: 72.9 });
  assert.deepEqual(placeFor("Australia/Sydney", 600), { lat: -33.9, lng: 151.2 });
  assert.deepEqual(placeFor("America/New_York", -300), { lat: 40.7, lng: -74 });
});

test("place: an unknown zone is guessed from its offset, on the right side of the equator", () => {
  assert.deepEqual(placeFor("Asia/Yekaterinburg", 300), { lat: 40, lng: 75 });
  assert.deepEqual(placeFor("Australia/Darwin", 570), { lat: -30, lng: 142.5 });
  assert.deepEqual(placeFor("Pacific/Kiritimati", 840), { lat: 40, lng: 180 });
});

test("place: no zone and no offset is the Bay Area", () => {
  assert.deepEqual(placeFor(undefined), { lat: DEFAULT_LAT, lng: DEFAULT_LNG });
  assert.deepEqual(placeFor("UTC"), { lat: DEFAULT_LAT, lng: DEFAULT_LNG });
});

test("sun: a place's solar noon sits near clock noon in its own zone", () => {
  // In Pacific time, Pacific's own place has its sunrise and sunset centred near 12:00-13:00 (PDT in June).
  const s = sunTimes(new Date(2026, 5, 21, 12)), mid = (s.rise + s.set) / 2;
  assert.ok(mid > hm(12, 30) && mid < hm(13, 30), `solar noon at ${mid}`);
});

test("sun: the defaults are this computer's place (the Bay Area here)", () => {
  const d = new Date(2026, 2, 20, 12);
  assert.deepEqual(sunTimes(d), sunTimes(d, DEFAULT_LAT, DEFAULT_LNG));
});

test("sun: the time of day doesn't matter, only the date", () => {
  assert.deepEqual(sunTimes(new Date(2026, 8, 1, 0, 5)), sunTimes(new Date(2026, 8, 1, 23, 55)));
});

test("sun: summer days are longer than winter days, and the equinox is about 12 hours", () => {
  const len = (d: Date) => { const s = sunTimes(d); return s.set - s.rise; };
  assert.ok(len(new Date(2026, 5, 21)) > len(new Date(2026, 11, 21)));
  close(len(new Date(2026, 2, 20, 12)), 12 * 60 + 8, 15);   // a few minutes over 12h from refraction
});

test("sun: the midnight sun and polar night stay finite (clamped to a full or empty day)", () => {
  const summer = sunTimes(new Date(2026, 5, 21, 12), 80, 15), winter = sunTimes(new Date(2026, 11, 21, 12), 80, 15);
  for (const v of [summer.rise, summer.set, winter.rise, winter.set]) assert.ok(Number.isFinite(v));
  close(summer.set - summer.rise, 24 * 60, 1);
  close(winter.set - winter.rise, 0, 1);
});

test("sky: seven stops in order, kept within the timeline", () => {
  const stops = skyStops(hm(7, 0), hm(17, 0), hm(6, 0), hm(22, 0));
  assert.deepEqual(stops.map((s) => s[0]), ["--sky-night", "--sky-dawn", "--sky-day", "--sky-day", "--sky-gold", "--sky-dusk", "--sky-night"]);
  const pcts = stops.map((s) => s[1]);
  for (let i = 1; i < pcts.length; i++) assert.ok(pcts[i] >= pcts[i - 1]);
  assert.ok(pcts.every((p) => p >= 0 && p <= 100));
  assert.equal(pcts[0], 0, "night before 6am is clamped to the start");
  assert.equal(pcts[1], 6.25, "sunrise at 7 is an hour into a 16-hour span");
});

test("sky: a timeline that ends before sunset clamps the evening to 100%", () => {
  const stops = skyStops(hm(7, 0), hm(17, 0), hm(8, 0), hm(16, 0));
  assert.deepEqual(stops.slice(-2).map((s) => s[1]), [100, 100]);
  assert.equal(stops[1][1], 0);
});
