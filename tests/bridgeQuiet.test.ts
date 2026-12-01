// 5.14 when Arete's bridge file has gone quiet.
import test from "node:test";
import assert from "node:assert/strict";
import { ARETE_QUIET_MS, QUIET_GRACE_MS, bridgeQuiet, quietFor, writtenAtOf } from "../src/domain/bridgeQuiet";
import { connections } from "../src/domain/health";

const now = Date.parse("2026-12-01T12:00:00Z");
const longOpen = now - 3600e3;
const hoursAgo = (h: number) => new Date(now - h * 3600e3).toISOString();

test("bridgeQuiet: no file is Arete never installed here, nothing to say", () => {
  assert.deepEqual(bridgeQuiet(null, now, longOpen), { state: "never" });
  assert.deepEqual(bridgeQuiet(undefined, now, longOpen), { state: "never" });
});

test("bridgeQuiet: Arete writes every few minutes, so a day without a write is quiet", () => {
  assert.equal(bridgeQuiet(hoursAgo(0.1), now, longOpen).state, "live");
  assert.equal(bridgeQuiet(hoursAgo(20), now, longOpen).state, "live");
  assert.equal(bridgeQuiet(new Date(now - ARETE_QUIET_MS).toISOString(), now, longOpen).state, "live");
  const q = bridgeQuiet(hoursAgo(72), now, longOpen);
  assert.deepEqual(q, { state: "quiet", at: now - 72 * 3600e3 });
});

test("bridgeQuiet: just after the window opens, an old file gets time before it counts", () => {
  assert.equal(bridgeQuiet(hoursAgo(72), now, now - 60e3).state, "live");
  assert.equal(bridgeQuiet(hoursAgo(72), now, now - QUIET_GRACE_MS - 1).state, "quiet");
});

test("bridgeQuiet: a file with no readable date is quiet after the grace, never taken for missing", () => {
  assert.equal(bridgeQuiet("", now, longOpen).state, "quiet");
  assert.equal(bridgeQuiet("", now, now).state, "live");
});

test("quietFor: hours under two days, then days", () => {
  assert.equal(quietFor(now - 30 * 3600e3, now), "30 hours");
  assert.equal(quietFor(now - 3 * 24 * 3600e3, now), "3 days");
  assert.equal(quietFor(NaN, now), "a while");
});

test("writtenAtOf: Arete's writtenAt from a file of any day", () => {
  assert.equal(writtenAtOf({ app: "arete", version: 1, date: "2026-11-20", writtenAt: "2026-11-20T08:00:00.000Z" }), "2026-11-20T08:00:00.000Z");
  assert.equal(writtenAtOf({ app: "arete", version: 1 }), "");
  assert.equal(writtenAtOf({ app: "praxis", writtenAt: "x" }), null);
  assert.equal(writtenAtOf(null), null);
});

test("connections: no Arete file is 'off' (optional), an old one says how long ago", () => {
  const never = connections({ now, todoist: { connected: true }, arete: { bridge: true, arete: null, writtenAt: null } }).find((r) => r.id === "arete")!;
  assert.equal(never.state, "off");
  const old = connections({ now, todoist: { connected: true }, arete: { bridge: true, arete: null, writtenAt: hoursAgo(72) } }).find((r) => r.id === "arete")!;
  assert.equal(old.state, "warn");
  assert.match(old.detail, /Last heard from 3 days ago/);
});
