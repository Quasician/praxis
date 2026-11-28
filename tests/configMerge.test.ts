// 5.1.6: a window's settings save never rolls back what the desktop keeps (the wallpaper's weather above all).
import test from "node:test";
import assert from "node:assert/strict";
import { mergeIncomingConfig } from "../server/configMerge";

test("settings save: the wallpaper's fresh weather survives a save from a window that loaded it hours ago", () => {
  const cur = { lastOpen: "2026-11-28", wallpaper: { enabled: true, weather: { kind: "clear", tempC: 12, at: "2026-11-28T17:25:00Z" } } };
  const fromWindow = { lastOpen: "2026-11-28", areas: [], wallpaper: { enabled: true, weather: { kind: "clear", tempC: 13, at: "2026-11-28T07:50:00Z" } } };
  const out = mergeIncomingConfig(cur, fromWindow) as typeof cur & { areas: unknown[] };
  assert.equal(out.wallpaper.weather.at, "2026-11-28T17:25:00Z");
  assert.deepEqual(out.areas, [], "the window's own changes still go through");
});

test("settings save: the Claude choice is kept when an older window leaves it out; no wallpaper yet stays as sent", () => {
  assert.deepEqual(mergeIncomingConfig({ ai: { provider: "code" } }, { x: 1 }), { x: 1, ai: { provider: "code" } });
  assert.deepEqual(mergeIncomingConfig({}, { x: 1 }), { x: 1 });
});

test("settings save: context playlists set outside the window survive a window that loaded before them", () => {
  const music = { body: "https://open.spotify.com/playlist/x" };
  assert.deepEqual((mergeIncomingConfig({ contextMusic: music }, { x: 1 }) as { contextMusic: unknown }).contextMusic, music);
  assert.deepEqual((mergeIncomingConfig({ contextMusic: music }, { contextMusic: {} }) as { contextMusic: unknown }).contextMusic, {}, "clearing them in the settings still works");
});

test("settings save: activity playlists set outside the window survive too", () => {
  const rules = [{ match: "walk", link: "spotify:playlist:x" }];
  assert.deepEqual((mergeIncomingConfig({ activityMusic: rules }, { x: 1 }) as { activityMusic: unknown }).activityMusic, rules);
});
