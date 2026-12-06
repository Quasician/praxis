// 5.6 the connections panel.
import test from "node:test";
import assert from "node:assert/strict";
import { connections, syncSaid, worst } from "../src/domain/health";

const now = Date.parse("2026-11-28T21:00:00Z");
const iso = (minAgo: number) => new Date(now - minAgo * 60e3).toISOString();

test("connections: a weather reading older than 3 hours is red, with what it means", () => {
  const rows = connections({ now, todoist: { connected: true, at: now - 60e3 }, wallpaper: { enabled: true, weather: { at: iso(200) } } });
  const w = rows.find((r) => r.id === "weather")!;
  assert.equal(w.state, "error");
  assert.match(w.detail, /weather box is hidden/);
  assert.equal(worst(rows), "error");
});

test("connections: Arete's own syncs show up, a failed one in red with Arete's message", () => {
  const arete = { bridge: true, arete: { version: 1, appVersion: "0.13.0", writtenAt: iso(5), date: "2026-11-28", habits: [], sessions: [], food: { meals: 0 }, program: null, routines: [], readiness: null,
    sync: { withings: { ok: false, at: iso(10), message: "Withings signed Praxis out. Press Connect Withings in Connections again." }, hevy: { ok: true, at: iso(30), message: "1 new workout" } } } };
  const rows = connections({ now, todoist: { connected: true }, arete });
  assert.equal(rows.some((r) => r.id === "arete"), false, "no row for Arete itself: it is part of Praxis");
  assert.equal(rows.find((r) => r.id === "arete-withings")!.state, "error");
  assert.match(rows.find((r) => r.id === "arete-withings")!.detail, /signed Praxis out/);
  assert.equal(rows.find((r) => r.id === "arete-hevy")!.state, "ok");
});

test("connections: Todoist not connected is red; Claude missing is only 'off'; no Arete, no Arete rows", () => {
  const rows = connections({ now, todoist: { connected: false }, claude: false, arete: { bridge: false, arete: null } });
  assert.equal(rows.find((r) => r.id === "todoist")!.state, "error");
  assert.equal(rows.find((r) => r.id === "claude")!.state, "off");
  assert.equal(rows.some((r) => r.id.startsWith("arete")), false);
});

test("syncSaid: Sync now says what synced, and each failure with its own message", () => {
  assert.equal(syncSaid(null), "Todoist and calendars are up to date.");
  assert.equal(syncSaid({}), "Todoist and calendars are up to date.");
  assert.equal(syncSaid({ hevy: { ok: true, message: "0 new" }, concept2: { ok: true, message: "" }, garmin: { ok: true } }), "Synced Garmin, Hevy and Concept2.");
  const said = syncSaid({ hevy: { ok: true }, withings: { ok: false, message: "Withings signed Praxis out." } });
  assert.equal(said, "Synced Hevy. Withings didn't sync: Withings signed Praxis out.");
  assert.equal(syncSaid({ garmin: { ok: false } }), "Garmin didn't sync: it failed");
});
