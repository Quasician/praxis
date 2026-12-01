// The calendar reader takes text from the internet (a calendar's secret address), so it must never crash on it:
// a broken event is skipped and the rest of the calendar still shows. Examples first, then fuzzing.
import test from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { eventsBetween, parseDuration, parseRRule } from "../server/ics";

const cal = (...events: string[][]) =>
  ["BEGIN:VCALENDAR", "X-WR-CALNAME:Test", "X-WR-TIMEZONE:America/Los_Angeles", ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
const from = Date.UTC(2026, 2, 1), to = Date.UTC(2026, 2, 31);

test("a plain event, an all-day event and a weekly one", () => {
  const { name, events } = eventsBetween(cal(
    ["UID:a", "SUMMARY:Dentist", "DTSTART;TZID=America/Los_Angeles:20260310T090000", "DTEND;TZID=America/Los_Angeles:20260310T100000"],
    ["UID:b", "SUMMARY:Holiday", "DTSTART;VALUE=DATE:20260320", "DTEND;VALUE=DATE:20260321"],
    ["UID:c", "SUMMARY:Standup", "DTSTART:20260302T170000Z", "DURATION:PT15M", "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3"],
  ), from, to);
  assert.equal(name, "Test");
  assert.deepEqual(events.map((e) => [e.title, e.start, e.end, e.allDay]), [
    ["Standup", "2026-03-02T17:00:00.000Z", "2026-03-02T17:15:00.000Z", false],
    ["Dentist", "2026-03-10T16:00:00.000Z", "2026-03-10T17:00:00.000Z", false],   // PDT from March 8
    ["Standup", "2026-03-09T17:00:00.000Z", "2026-03-09T17:15:00.000Z", false],
    ["Standup", "2026-03-16T17:00:00.000Z", "2026-03-16T17:15:00.000Z", false],
    ["Holiday", "2026-03-20T00:00:00.000Z", "2026-03-21T00:00:00.000Z", true],
  ].sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
});

test("a broken event is skipped and the rest of the calendar still shows", () => {
  const { events } = eventsBetween(cal(
    ["UID:huge", "SUMMARY:Forever", "DTSTART:20260305T100000Z", "DURATION:P99999999999W"],
    ["UID:bad", "SUMMARY:No start", "DTSTART:tomorrow"],
    ["UID:ok", "SUMMARY:Fine", "DTSTART:20260305T100000Z", "DTEND:20260305T110000Z"],
  ), from, to);
  assert.deepEqual(events.map((e) => e.title), ["Fine"]);
});

test("odd repeat rules don't run away", () => {
  for (const rule of ["FREQ=DAILY;INTERVAL=0", "FREQ=DAILY;INTERVAL=abc", "FREQ=WEEKLY;COUNT=abc", "FREQ=MONTHLY;BYMONTHDAY=x,99", "FREQ=SECONDLY", "", "FREQ"]) {
    const { events } = eventsBetween(cal(["UID:r", "SUMMARY:R", "DTSTART:20260301T100000Z", "DTEND:20260301T110000Z", `RRULE:${rule}`]), from, to);
    assert.ok(events.length <= 31, `${rule}: ${events.length}`);
  }
  assert.equal(parseRRule("FREQ=DAILY;INTERVAL=0").interval, 1);
  assert.equal(parseRRule("FREQ=DAILY;INTERVAL=abc").interval, 1);
  assert.equal(parseRRule("FREQ=DAILY;COUNT=-4").count, null);
  assert.equal(parseDuration("PT1H30M"), 90 * 60000);
  assert.equal(parseDuration("soon"), null);
});

// ---------- fuzzing ----------
const digits = (n: number) => fc.stringMatching(new RegExp(`^\\d{${n}}$`));
const stamp = fc.oneof(
  fc.tuple(digits(4), digits(2), digits(2)).map(([y, m, d]) => `${y}${m}${d}`),
  fc.tuple(digits(4), digits(2), digits(2), digits(6), fc.boolean()).map(([y, m, d, t, z]) => `${y}${m}${d}T${t}${z ? "Z" : ""}`),
  fc.tuple(fc.integer({ min: 2025, max: 2027 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 28 }), fc.integer({ min: 0, max: 23 }))
    .map(([y, m, d, h]) => `${y}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}0000Z`),
  fc.string({ maxLength: 20 }),
);
const tzParam = fc.constantFrom("", ";TZID=America/Los_Angeles", ";TZID=Europe/London", ";TZID=Nowhere/Land", ";VALUE=DATE", ';TZID="Asia/Tokyo"');
const rrule = fc.tuple(
  fc.constantFrom("DAILY", "WEEKLY", "MONTHLY", "YEARLY", "HOURLY", ""),
  fc.option(fc.oneof(fc.integer({ min: -2, max: 400 }).map(String), fc.string({ maxLength: 4 }))),
  fc.option(fc.oneof(fc.integer({ min: -2, max: 50 }).map(String), fc.string({ maxLength: 4 }))),
  fc.option(fc.constantFrom("MO", "TU,TH", "2TU", "-1FR", "XX", "9SU", "")),
  fc.option(fc.constantFrom("1", "31", "-1", "0", "15,30", "x")),
  fc.option(fc.constantFrom("1", "12", "13", "0", "2,8")),
  fc.option(stamp),
).map(([f, i, c, d, md, m, u]) => [`FREQ=${f}`, i !== null && `INTERVAL=${i}`, c !== null && `COUNT=${c}`, d !== null && `BYDAY=${d}`, md !== null && `BYMONTHDAY=${md}`, m !== null && `BYMONTH=${m}`, u !== null && `UNTIL=${u}`].filter(Boolean).join(";"));
const duration = fc.oneof(fc.constantFrom("PT1H", "P1D", "-PT30M", "P99999999999W", "PT", "P", "1H"), fc.string({ maxLength: 10 }));
const line = fc.oneof(
  fc.tuple(tzParam, stamp).map(([p, s]) => `DTSTART${p}:${s}`),
  fc.tuple(tzParam, stamp).map(([p, s]) => `DTEND${p}:${s}`),
  fc.tuple(tzParam, stamp).map(([p, s]) => `RECURRENCE-ID${p}:${s}`),
  fc.tuple(tzParam, fc.array(stamp, { maxLength: 3 })).map(([p, s]) => `EXDATE${p}:${s.join(",")}`),
  duration.map((d) => `DURATION:${d}`),
  rrule.map((r) => `RRULE:${r}`),
  fc.constantFrom("UID:a", "UID:b", "STATUS:CANCELLED", "TRANSP:TRANSPARENT", "SUMMARY:x\\, y\\nz", "LOCATION:\\", "BEGIN:VALARM", "END:VALARM", "END:VEVENT", "BEGIN:VEVENT", "END:VCALENDAR", " folded", ":", ";;;=", "X-WR-TIMEZONE:Bad/Zone"),
  fc.string({ maxLength: 30 }),
);
const icsText = fc.tuple(fc.array(fc.array(line, { maxLength: 10 }), { maxLength: 6 }), fc.constantFrom("\r\n", "\n"))
  .map(([evs, nl]) => ["BEGIN:VCALENDAR", ...evs.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR"].join(nl));
const window = fc.tuple(fc.integer({ min: Date.UTC(2024, 0, 1), max: Date.UTC(2028, 0, 1) }), fc.integer({ min: 1, max: 62 }))
  .map(([f, days]) => [f, f + days * 86400000] as const);

test("a negative DURATION gives an event with no length, never one that ends before it starts", () => {
  const text = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20260801T000000Z\r\nDURATION:-PT30M\r\nEND:VEVENT\r\nEND:VCALENDAR";
  const { events } = eventsBetween(text, Date.UTC(2026, 6, 1), Date.UTC(2026, 8, 1), "America/Los_Angeles");
  assert.equal(events.length, 1);
  assert.equal(events[0].start, events[0].end);
});

test("property: any calendar text gives a list of well-formed events in the window, never a crash", () => {
  fc.assert(fc.property(fc.oneof(icsText, fc.string(), fc.string({ unit: "binary" })), window, (text, [f, t]) => {
    const { events } = eventsBetween(text, f, t, "America/Los_Angeles");
    for (const e of events) {
      const s = Date.parse(e.start), en = Date.parse(e.end);
      assert.ok(Number.isFinite(s) && Number.isFinite(en), `${e.start} – ${e.end}`);
      assert.ok(s <= en, "starts before it ends");
      assert.ok(en > f && s < t, "overlaps the window");
      assert.equal(typeof e.title, "string");
      if (e.allDay) assert.match(e.date || "", /^\d{4}-\d{2}-\d{2}$/);
    }
    for (let i = 1; i < events.length; i++) assert.ok(events[i - 1].start <= events[i].start, "sorted by start");
  }), { numRuns: 1500 });
});
