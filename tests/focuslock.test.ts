// 4.7 the block gate and the focus lock: what counts as locked, when the lock is on, and when the gate opens.
import test from "node:test";
import assert from "node:assert/strict";
import { blockedBy, gates, lockCfg, lockedUntil, movedAway, moveChoices, splitList } from "../src/domain/focuslock";
import { withGate, withUnlock } from "../src/domain/actuals";
import { lockFor } from "../src/lib/tasks";
import { dueNudges } from "../src/domain/nudges";

const cfg = lockCfg(undefined);
const f = (exe: string, title = "") => blockedBy({ exe, title }, cfg);

test("defaults: the gate and the lock on, Firefox, Steam and Reddit locked", () => {
  assert.deepEqual(cfg, { gate: true, committedOnly: false, lock: true, apps: ["firefox", "steam"], sites: ["reddit"] });
  assert.deepEqual(splitList(" Firefox.exe, steam ,\nreddit.com,, "), ["firefox", "steam", "reddit.com"]);
  assert.deepEqual(lockCfg({ apps: [] }).apps, []);   // you can lock nothing
});

test("apps: by program name; Steam covers its other windows and its games", () => {
  assert.equal(f("C:\\Program Files\\Mozilla Firefox\\firefox.exe", "Todoist — Mozilla Firefox"), "Firefox");
  assert.equal(f("C:\\Program Files (x86)\\Steam\\steam.exe"), "Steam");
  assert.equal(f("C:\\Program Files (x86)\\Steam\\bin\\cef\\cef.win7x64\\steamwebhelper.exe", "Steam"), "Steam");
  assert.equal(f("D:\\SteamLibrary\\steamapps\\common\\Hades\\Hades.exe", "Hades"), "Steam");
  assert.equal(f("C:\\Program Files\\Microsoft VS Code\\Code.exe", "praxis — Visual Studio Code"), null);
  assert.equal(f("C:\\Users\\t\\AppData\\Local\\Programs\\Praxis\\Praxis.exe", "Praxis"), null);
});

test("sites: a word in a browser tab's title, in any browser, not in other programs", () => {
  assert.equal(f("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "Reddit - Dive into anything - Google Chrome"), "Reddit");
  assert.equal(f("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "r/MechanicalKeyboards on Reddit — Microsoft Edge"), "Reddit");
  assert.equal(f("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "Todoist - Google Chrome"), null);
  assert.equal(f("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "Shredditor docs - Google Chrome"), null);   // whole words only
  assert.equal(f("C:\\Windows\\notepad.exe", "reddit notes.txt - Notepad"), null);
  assert.equal(blockedBy({ exe: "C:\\x\\chrome.exe", title: "youtube.com/watch - Chrome" }, { apps: [], sites: ["youtube.com"] }), "YouTube");
});

test("the lock is on while a locked focus timer runs, off once it ends, once unlocked, or with the setting off", () => {
  const start = Date.parse("2026-11-26T15:00:00"), focus = { taskId: "a", content: "Write", startedAt: new Date(start).toISOString(), minutes: 60, lock: true };
  assert.equal(lockedUntil(focus, start + 10 * 60_000, cfg), start + 60 * 60_000);
  assert.equal(lockedUntil(focus, start + 61 * 60_000, cfg), null);
  assert.equal(lockedUntil({ ...focus, unlockedAt: new Date(start).toISOString() }, start + 60_000, cfg), null);
  assert.equal(lockedUntil({ ...focus, lock: false }, start + 60_000, cfg), null);
  assert.equal(lockedUntil(focus, start + 60_000, { lock: false }), null);
  assert.equal(lockedUntil(null, start, cfg), null);
});

test("the gate: every block, or only committed ones; moves stay today, rounded to 5 minutes", () => {
  assert.equal(gates(cfg, false), true);
  assert.equal(gates({ ...cfg, committedOnly: true }, false), false);
  assert.equal(gates({ ...cfg, committedOnly: true }, true), true);
  assert.equal(gates({ ...cfg, gate: false }, true), false);
  const at = (h: number, m: number) => { const d = new Date(); d.setHours(h, m, 0, 0); return d; };
  assert.deepEqual(moveChoices(at(15, 2)), [15 * 60 + 20, 15 * 60 + 35, 16 * 60 + 5]);
  assert.deepEqual(moveChoices(at(23, 30)), [23 * 60 + 45]);
});

test("the record keeps gate choices and early unlocks; unlocking marks the running timer", () => {
  const day = "2026-11-26";
  let c = withGate({}, day, "a", "skip");
  c = withGate(c, day, "b", "start");
  assert.deepEqual(c.history?.[day]?.gate?.map((g) => [g.id, g.choice]), [["a", "skip"], ["b", "start"]]);
  c = { ...c, focus: { taskId: "b", content: "b", startedAt: "2026-11-26T15:00:00Z", minutes: 30, lock: true } };
  c = withUnlock(c, day, "b", "Firefox");
  assert.ok(c.focus?.unlockedAt);
  assert.deepEqual(c.history?.[day]?.unlocked?.map((u) => [u.id, u.what]), [["b", "Firefox"]]);
});

// 5.1.8: only deep work locks.

test("lock: only a deep task's focus timer locks; chores, light and unlabelled tasks don't", () => {
  const t = (labels: string[]) => ({ id: "x", content: "x", labels } as never);
  assert.equal(lockFor(t(["deep"])), true);
  assert.equal(lockFor(t(["chores"])), false);
  assert.equal(lockFor(t(["light"])), false);
  assert.equal(lockFor(t([])), false);
  assert.equal(lockFor(t(["Focus"]), { deepLabel: "focus", lightLabel: "light" }), true);
});

test("lock: a deep block's start reminder says so (the gate then offers Needs the browser)", () => {
  const now = new Date("2026-11-28T10:00:30");
  const r = { blocks: true, headsUp: 0, blockEnd: false } as never;
  const base = { now, r, shutdownAt: "21:00", windDownAt: "21:30", shutdownDone: false, lastNudgeAt: 0, activeSince: +now };
  const at = +new Date("2026-11-28T10:00:00");
  const deep = dueNudges({ ...base, slots: [{ id: "a", title: "Write", start: at, end: at + 3600e3, deep: true }] } as never, new Set()).find((n) => n.kind === "start");
  const light = dueNudges({ ...base, slots: [{ id: "b", title: "Laundry", start: at, end: at + 3600e3 }] } as never, new Set()).find((n) => n.kind === "start");
  assert.equal(deep?.deep, true);
  assert.equal(light?.deep, undefined);
});

test("lock: moving the block to later stops its timer; an early start on a later block keeps going", () => {
  const now = +new Date("2026-11-28T10:33:00");
  const f = { taskId: "r", content: "Review renewal email", startedAt: "2026-11-28T18:15:00.000Z", minutes: 30, lock: true };
  const due = (s: string) => ({ due: { date: s.slice(0, 10), ...(s.length > 10 ? { datetime: s } : {}), is_recurring: false, string: "" } as never });
  // Started at 10:15 with the block due 10:15, then moved to 1 PM: stops.
  assert.equal(movedAway({ ...f, due: "2026-11-28T10:15:00" }, due("2026-11-28T13:00:00"), now), true);
  // Unchanged: keeps going.
  assert.equal(movedAway({ ...f, due: "2026-11-28T10:15:00" }, due("2026-11-28T10:15:00"), now), false);
  // Moved to a time that's already here (10:30): keeps going.
  assert.equal(movedAway({ ...f, due: "2026-11-28T10:15:00" }, due("2026-11-28T10:30:00"), now), false);
  // Moved to tomorrow (no time): stops.
  assert.equal(movedAway({ ...f, due: "2026-11-28T10:15:00" }, due("2026-11-29"), now), true);
  // Started early on purpose on a 1 PM block: its due didn't change, so it keeps going.
  assert.equal(movedAway({ ...f, due: "2026-11-28T13:00:00" }, due("2026-11-28T13:00:00"), now), false);
  // A timer from before 5.1.8 (no due noted) on a block now at 1 PM, after the timer would end: stops.
  assert.equal(movedAway(f, due("2026-11-28T13:00:00"), now), true);
});
