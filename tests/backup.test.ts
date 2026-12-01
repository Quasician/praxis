// 5.14: nightly copies of your data to a folder you choose, and restoring one. The rules (names, which copies are kept,
// when one is due) are checked as properties; the copying and restoring against real files and a real database.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import fc from "fast-check";
import { backupDue, backupName, backupsToKeep, KEEP, MAX_KEPT, parseBackupName } from "../src/domain/backup";
import { BACKUP_DIR, checkBackupFolder, createBackups, listBackups, pruneBackups, verifyBackup, writeBackup } from "../server/backup";
import { createStore } from "../server/store";

const PROPS = { numRuns: 300 };
const moment = fc.date({ min: new Date("2020-01-01T00:00:00"), max: new Date("2035-12-31T23:59:59"), noInvalidDate: true });
const quiet = <T>(fn: () => T): T => { const w = console.warn; console.warn = () => undefined; try { return fn(); } finally { console.warn = w; } };
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

// ---------- the rules ----------

test("property: a copy's name gives back when it was made, to the second", () => {
  fc.assert(fc.property(moment, (d) => {
    const at = new Date(d); at.setMilliseconds(0);
    const back = parseBackupName(backupName(at));
    // A time in the hour clocks skip in spring has no name of its own; every other one comes back exactly.
    if (backupName(at) === backupName(new Date(+at))) assert.equal(back && backupName(back), backupName(at));
  }), PROPS);
  assert.equal(parseBackupName("2026-12-01 03.15.22")?.getHours(), 3);
  for (const n of ["notes", "2026-13-01 03.15.22", "2026-02-30 03.15.22", ".partial-2026-12-01 03.15.22", "2026-12-01"]) assert.equal(parseBackupName(n), null, n);
});

test("property: keeping always keeps the newest, never more than the limit, and keeping again changes nothing", () => {
  fc.assert(fc.property(fc.array(moment, { maxLength: 120 }), (ds) => {
    const times = ds.map((d) => +d);
    const kept = backupsToKeep(times);
    assert.ok(kept.size <= MAX_KEPT);
    for (const t of kept) assert.ok(times.includes(t));
    if (times.length) assert.ok(kept.has(Math.max(...times)));
    assert.deepEqual([...backupsToKeep([...kept])].sort(), [...kept].sort());
  }), PROPS);
});

test("property: one copy a day for a long time keeps the last 7 days, and copies reaching back months", () => {
  fc.assert(fc.property(moment, fc.integer({ min: 8, max: 400 }), (start, n) => {
    const times = Array.from({ length: n }, (_, i) => +new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 3));
    const kept = [...backupsToKeep(times)].sort((a, b) => b - a);
    for (const t of times.slice(-7)) assert.ok(kept.includes(t), "each of the last 7 days");
    const span = (kept[0] - kept[kept.length - 1]) / 864e5;
    if (n >= 28) assert.ok(span >= 14, `after ${n} days, kept copies reach back only ${span} days`);
    if (n >= 200) assert.ok(span >= 110, `after ${n} days, kept copies reach back only ${span} days`);
  }), PROPS);
});

test("property: a copy is due once a day, after 3 AM", () => {
  fc.assert(fc.property(moment, fc.integer({ min: 0, max: 72 * 60 }), (now, minsAgo) => {
    const last = +now - minsAgo * 60_000;
    const due = backupDue(last, now);
    if (minsAgo >= 24 * 60 + 60) assert.equal(due, true, "a day and more ago");   // (+60 for a day that is 25 hours long)
    const sameDayAfter3 = new Date(last).toDateString() === now.toDateString() && new Date(last).getHours() >= 3;
    if (sameDayAfter3) assert.equal(due, false, "already made since 3 AM today");
    assert.equal(backupDue(+now, now), false);
  }), PROPS);
  assert.equal(backupDue(null, new Date()), true);
  const at = (h: number, d = 2) => new Date(2026, 11, d, h);
  assert.equal(backupDue(+at(23, 1), at(2)), false, "11 PM, then 2 AM: not yet");
  assert.equal(backupDue(+at(23, 1), at(4)), true, "11 PM, then 4 AM: due");
  assert.equal(KEEP.days, 7);
});

// ---------- copying and restoring ----------

function setup() {
  const dataDir = tmp("praxis-data-");
  const folder = tmp("praxis-onedrive-");
  const store = createStore(dataDir);
  quiet(() => store.writeConfig({ configVersion: 1, areas: [{ id: "a", name: "Work" }], history: { "2026-11-30": { done: 3 } }, letters: { "2026-W48": { text: "Dear me" } } }));
  let t = +new Date(2026, 11, 1, 3, 0, 0);
  const backups = createBackups({ dataDir, configFile: store.configFile, historyFile: store.historyFile, hold: store.hold, now: () => new Date(t), log: () => undefined });
  return { dataDir, folder, store, backups, later: (ms: number) => { t += ms; } };
}

test("a copy holds the settings and a whole, consistent database, and lists itself", () => {
  const { folder, backups, store } = setup();
  backups.setFolder(folder);
  const r = backups.run();
  assert.ok(r.ok, !r.ok ? r.error : "");
  const root = path.join(folder, BACKUP_DIR);
  const list = listBackups(root);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].files.sort(), ["praxis.history.sqlite", "praxis.config.json"].sort());
  assert.equal(verifyBackup(path.join(root, list[0].name)), null);
  // The copy is a single file, readable on its own.
  assert.ok(!fs.existsSync(path.join(root, list[0].name, "praxis.history.sqlite-wal")));
  assert.equal(fs.readdirSync(root).filter((n) => n.startsWith(".partial-")).length, 0);
  // Writes after the copy don't change it.
  quiet(() => store.writeConfig({ ...store.readConfig(), history: { "2026-12-01": { done: 1 } } }));
  assert.equal(verifyBackup(path.join(root, list[0].name)), null);
  assert.equal(backups.tick(), null, "not due again the same night");
});

test("the token file is never copied", () => {
  const { folder, backups, store, dataDir } = setup();
  store.setToken("a".repeat(40));
  backups.setFolder(folder);
  backups.run();
  const root = path.join(folder, BACKUP_DIR);
  const all = fs.readdirSync(path.join(root, listBackups(root)[0].name));
  assert.ok(!all.some((n) => n.includes("env")), all.join(", "));
  assert.ok(fs.existsSync(path.join(dataDir, ".env")));
});

test("a damaged or changed copy is refused before anything is replaced", () => {
  const { folder, backups, store } = setup();
  backups.setFolder(folder);
  backups.run();
  const root = path.join(folder, BACKUP_DIR);
  const name = listBackups(root)[0].name;
  fs.appendFileSync(path.join(root, name, "praxis.config.json"), " ");
  const before = fs.readFileSync(store.configFile, "utf8");
  assert.throws(() => backups.restore(name), /changed since it was made/);
  assert.equal(fs.readFileSync(store.configFile, "utf8"), before);
  assert.throws(() => backups.restore("../../etc"), /No such backup/);
  // Still writable afterwards: a refused restore lets go of the store.
  quiet(() => store.writeConfig({ ...store.readConfig(), areas: [] }));
  assert.deepEqual(store.readConfig().areas, []);
});

test("restoring brings back the settings and history, keeps a safety copy, and holds writes until let go", () => {
  const { folder, backups, store, dataDir, later } = setup();
  backups.setFolder(folder);
  backups.run();
  later(864e5);
  quiet(() => store.writeConfig({ ...store.readConfig(), areas: [], history: { "2026-12-01": { done: 9 } } }));
  const name = listBackups(path.join(folder, BACKUP_DIR))[0].name;
  const r = backups.restore(name);
  // Held: nothing written until Praxis restarts (or, outside the desktop app, until it's let go).
  quiet(() => store.writeConfig({ areas: [{ id: "late" }] }));
  store.hold(false);
  const c = store.readConfig();
  assert.deepEqual(c.areas, [{ id: "a", name: "Work" }]);
  assert.deepEqual(c.history, { "2026-11-30": { done: 3 } });
  assert.deepEqual(c.letters, { "2026-W48": { text: "Dear me" } });
  // What was here before the restore is in the safety copy.
  assert.ok(r.safetyCopy.startsWith(path.join(dataDir, "before-restore")));
  assert.equal(verifyBackup(r.safetyCopy), null);
  // The backup folder setting isn't part of what's restored.
  assert.equal(backups.state().folder, path.resolve(folder));
});

test("old copies are removed by the rules, and nothing else in the folder is touched", () => {
  const root = path.join(tmp("praxis-prune-"), BACKUP_DIR);
  const dataDir = tmp("praxis-data-");
  fs.writeFileSync(path.join(dataDir, "praxis.config.json"), "{}");
  const files = { configFile: path.join(dataDir, "praxis.config.json"), historyFile: path.join(dataDir, "none.sqlite") };
  for (let i = 0; i < 60; i++) writeBackup(root, files, new Date(2026, 8, 1 + i, 3));
  fs.mkdirSync(path.join(root, "2026-01-01 03.00.00"));             // our name, but not our manifest
  fs.writeFileSync(path.join(root, "my notes.txt"), "keep me");
  const removed = pruneBackups(root);
  const left = listBackups(root);
  assert.equal(left.length + removed.length, 60);
  assert.ok(left.length <= MAX_KEPT && left.length >= KEEP.days);
  assert.ok(fs.existsSync(path.join(root, "my notes.txt")));
  assert.ok(fs.existsSync(path.join(root, "2026-01-01 03.00.00")));
});

test("a backup folder must exist, be a full path, and sit outside Praxis's data folder", () => {
  const dataDir = tmp("praxis-data-");
  assert.match(checkBackupFolder("relative/path", dataDir) || "", /full path/);
  assert.match(checkBackupFolder(path.join(dataDir, "missing"), dataDir) || "", /doesn't exist/);
  fs.mkdirSync(path.join(dataDir, "inside"));
  assert.match(checkBackupFolder(path.join(dataDir, "inside"), dataDir) || "", /outside/);
  assert.match(checkBackupFolder(dataDir, dataDir) || "", /outside/);
  assert.equal(checkBackupFolder(tmp("praxis-ok-"), dataDir), null);
});

test("a failing copy is recorded, not thrown", () => {
  const { folder, backups } = setup();
  backups.setFolder(folder);
  fs.rmSync(folder, { recursive: true });
  const r = backups.run();
  assert.equal(r.ok, false);
  assert.match(backups.state().lastError || "", /doesn't exist/);
});
