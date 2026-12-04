// 5.19 Moving your data between a Windows PC and a Mac with the backups: which copy is offered, which can be restored,
// and folders from the other computer emptied. The rules, then two real data folders sharing one backup folder.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { clearMissingPaths, machineKind, machineName, newerCopyElsewhere, readMadeBy, versionProblem, type CopyInfo } from "../src/domain/backupMove";
import { BACKUP_DIR, createBackups, listBackups } from "../server/backup";
import { createStore } from "../server/store";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const copy = (at: number, machine?: string, kind?: CopyInfo["kind"]): CopyInfo => ({ name: String(at), at, ...(machine ? { machine } : {}), ...(kind ? { kind } : {}) });
function quiet<T>(fn: () => T): T { const w = console.warn; console.warn = () => undefined; try { return fn(); } finally { console.warn = w; } }

// ---------- the rules ----------

test("the kind of computer, and how it is named", () => {
  assert.equal(machineKind("win32"), "windows");
  assert.equal(machineKind("darwin"), "mac");
  assert.equal(machineKind("linux"), "other");
  assert.equal(machineName("windows"), "your Windows PC");
  assert.equal(machineName("mac"), "your Mac");
  assert.equal(machineName("other"), "your other computer");
  assert.equal(machineName(undefined), "your other computer");
});

test("which computer made a copy is read tolerantly, and a bad field is left out", () => {
  assert.deepEqual(readMadeBy({ machine: "abcdef0123456789", kind: "mac", version: "5.20.0", app: "praxis" }), { machine: "abcdef0123456789", kind: "mac", version: "5.20.0" });
  assert.deepEqual(readMadeBy({ app: "praxis" }), {});
  assert.deepEqual(readMadeBy({ machine: "Thomas-PC", kind: "linux", version: "v1" }), {});
  assert.deepEqual(readMadeBy({ machine: "abcdef0", kind: "other", version: "1.2" }), { kind: "other" });
  assert.deepEqual(readMadeBy({ machine: "ABCDEF01", version: "x1.2.3" }), {});
  assert.deepEqual(readMadeBy({ machine: "abcdef01!", version: "1.2.3x" }), {});
  assert.deepEqual(readMadeBy({ machine: "abcdef01", version: "1.2.3.4" }), { machine: "abcdef01" });
  assert.deepEqual(readMadeBy(null), {});
  assert.deepEqual(readMadeBy("x"), {});
});

test("the newest copy is offered only when the other computer made it after this one last had its data saved", () => {
  const pc = "aaaaaaaa", mac = "bbbbbbbb";
  assert.equal(newerCopyElsewhere([copy(10, pc, "windows"), copy(20, pc, "windows")], mac, null)?.at, 20, "a Mac just set up");
  assert.equal(newerCopyElsewhere([copy(20, pc)], mac, 20), null, "restored it");
  assert.equal(newerCopyElsewhere([copy(20, pc)], mac, 25), null);
  assert.equal(newerCopyElsewhere([copy(20, pc), copy(90, mac)], pc, 20)?.at, 90, "home again");
  assert.equal(newerCopyElsewhere([copy(20, pc), copy(90, mac), copy(95, pc)], pc, 95), null, "this computer made the newest");
  assert.equal(newerCopyElsewhere([copy(20, pc), copy(95, pc), copy(90, mac)], pc, null), null);
  assert.equal(newerCopyElsewhere([copy(99)], mac, null), null, "older copies never");
  assert.equal(newerCopyElsewhere([], mac, null), null);
});

test("a copy from a newer Praxis is refused, with what to do", () => {
  assert.match(versionProblem("5.21.0", "5.20.0") ?? "", /made by Praxis 5\.21\.0, newer than this one \(5\.20\.0\)\. Update Praxis first/);
  assert.equal(versionProblem("5.20.0", "5.20.0"), null);
  assert.equal(versionProblem("5.19.3", "5.20.0"), null);
  assert.equal(versionProblem(undefined, "5.20.0"), null);
});

test("folders the other computer had are emptied, in nested settings; folders here and the rest are kept", () => {
  const exists = (p: string) => p === "/Users/me/Atelier";
  const input = { vault: { path: "G:\\Atelier", notes: [{ file: "Art.md" }] }, ui: { theme: "dark" } };
  const r = clearMissingPaths(input, ["vault.path"], exists);
  assert.deepEqual(r, { settings: { vault: { path: "", notes: [{ file: "Art.md" }] }, ui: { theme: "dark" } }, cleared: ["vault.path"] });
  assert.equal(input.vault.path, "G:\\Atelier", "the input is untouched");
  assert.deepEqual(clearMissingPaths({ vault: { path: "/Users/me/Atelier" } }, ["vault.path"], exists).cleared, []);
  assert.deepEqual(clearMissingPaths({ vault: { path: "" } }, ["vault.path"], exists).cleared, []);
  assert.deepEqual(clearMissingPaths({ vault: { path: 5 } }, ["vault.path"], () => false).cleared, []);
  assert.deepEqual(clearMissingPaths({ vault: null }, ["vault.path"], exists).cleared, []);
  assert.deepEqual(clearMissingPaths({ vault: ["G:\\"] }, ["vault.path"], exists).cleared, []);
  assert.deepEqual(clearMissingPaths({}, ["vault.path"], exists), { settings: {}, cleared: [] });
  assert.deepEqual(clearMissingPaths({ a: { b: { c: "G:\\x" } } }, ["a.b.c"], exists).cleared, ["a.b.c"]);
  assert.deepEqual(clearMissingPaths({ top: "G:\\x" }, ["top", ""], exists), { settings: { top: "" }, cleared: ["top"] });
});

// ---------- a PC and a Mac sharing one backup folder ----------

function computer(folder: string, platform: string, appVersion: string, clock: { t: number }, vault: string) {
  const dataDir = tmp(`praxis-${platform}-`);
  const store = createStore(dataDir);
  quiet(() => store.writeConfig({ configVersion: 1, areas: [{ id: platform, name: `Made on ${platform}` }], vault: { path: vault, notes: [] } }));
  const backups = createBackups({ dataDir, configFile: store.configFile, historyFile: store.historyFile, hold: store.hold, platform, appVersion,
    exists: (p) => p === vault, now: () => new Date(clock.t), log: () => undefined });
  backups.setFolder(folder);
  return { dataDir, store, backups };
}

test("to the Mac and home again: the newer copy is offered, restored, and offered back", () => {
  const folder = tmp("praxis-cloud-");
  const clock = { t: +new Date(2026, 11, 18, 3) };
  const pc = computer(folder, "win32", "5.20.0", clock, "G:\\Atelier");
  assert.ok(pc.backups.run().ok);
  const [fromPc] = listBackups(path.join(folder, BACKUP_DIR));
  assert.equal(fromPc?.kind, "windows");
  assert.equal(fromPc?.version, "5.20.0");
  assert.match(fromPc?.machine ?? "", /^[a-f0-9]{16}$/);
  assert.equal(pc.backups.state().newerCopy, null);

  clock.t += 864e5;
  const mac = computer(folder, "darwin", "5.20.0", clock, "/Users/me/Atelier");
  assert.equal(mac.backups.state().here, "mac");
  assert.equal(mac.backups.state().newerCopy?.name, fromPc?.name);
  assert.equal(mac.backups.tick(), null, "no nightly copy of the Mac's empty settings over the PC's");

  quiet(() => mac.backups.restore(fromPc?.name ?? ""));
  mac.store.hold(false);
  const cfg = JSON.parse(fs.readFileSync(mac.store.configFile, "utf8"));
  assert.equal(cfg.areas[0].name, "Made on win32", "the PC's settings came over");
  assert.equal(cfg.vault.path, "", "the PC's G:\\ vault is emptied on the Mac");
  assert.equal(mac.backups.state().newerCopy, null, "restored: up to date");

  clock.t += 14 * 864e5;
  assert.ok(mac.backups.run().ok);
  assert.equal(pc.backups.state().newerCopy?.kind, "mac", "home again: the PC is offered the Mac's copy");
  assert.equal(pc.backups.tick(), null);
});

test("keeping what is here sets the newer copy aside and starts nightly copies again", () => {
  const folder = tmp("praxis-cloud-");
  const clock = { t: +new Date(2026, 11, 18, 3) };
  const pc = computer(folder, "win32", "5.20.0", clock, "");
  assert.ok(pc.backups.run().ok);
  clock.t += 864e5;
  const mac = computer(folder, "darwin", "5.20.0", clock, "");
  assert.ok(mac.backups.state().newerCopy);
  mac.backups.keepThisData();
  assert.equal(mac.backups.state().newerCopy, null);
  assert.ok(mac.backups.tick()?.ok);
});

test("a copy from a newer Praxis is refused before anything changes", () => {
  const folder = tmp("praxis-cloud-");
  const clock = { t: +new Date(2026, 11, 18, 3) };
  const mac = computer(folder, "darwin", "5.21.0", clock, "");
  assert.ok(mac.backups.run().ok);
  clock.t += 864e5;
  const pc = computer(folder, "win32", "5.20.0", clock, "");
  const name = pc.backups.state().newerCopy?.name ?? "";
  assert.throws(() => pc.backups.restore(name), /Update Praxis first/);
  assert.equal(fs.existsSync(path.join(pc.dataDir, "before-restore")), false, "nothing was touched");
});
