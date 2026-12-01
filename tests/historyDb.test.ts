// 5.13: history, weekly reviews and letters move out of the settings file into praxis.history.sqlite. The rest of Praxis
// still sees one settings object; these check that nothing is lost on the way in, on the way back, or when something goes wrong.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import fc from "fast-check";
import { CONFIG_VERSION } from "../server/migrate";
import { createStore } from "../server/store";
import { openHistoryDb } from "../server/historyDb";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "praxis-hist-"));
const quiet = <T>(fn: () => T): T => { const w = console.warn; console.warn = () => undefined; try { return fn(); } finally { console.warn = w; } };
const onDisk = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, "praxis.config.json"), "utf8"));
const backups = (dir: string) => fs.readdirSync(dir).filter((n) => n.startsWith("praxis.config.before-history-db-")).sort();

/** A settings file as Praxis 5.12 wrote it: settings and history together. */
const OLD = {
  configVersion: CONFIG_VERSION,
  planner: { commitCount: 3, fill: 70 },
  areas: [{ id: "a", name: "Body" }],
  history: {
    "2026-11-28": { planned: [{ id: "t1", committed: true }], energy: "low", actual: { t1: { minutes: 25 } } },
    "2026-11-29": { planned: [], shutdown: true },
    "2026-11-30": { planned: [{ id: "t2", star: true }], tinyDone: ["t3"], note: "naïve café ✓   line" },
  },
  reviews: { "2026-11-29": { week: "2026-11-29", at: "2026-11-29T18:00:00Z", decisions: { t9: "drop" } } },
  letters: { "2026-11-23": { week: "2026-11-23", text: "Dear me,\n\"quotes\" and \\ slashes", read: false } },
  samples: [{ wp: 2, est: 30, actual: 40, at: "2026-11-28T10:00:00Z" }],
};
const writeOld = (dir: string, cfg: unknown = OLD) => fs.writeFileSync(path.join(dir, "praxis.config.json"), JSON.stringify(cfg, null, 2) + "\n");

test("history db: the first start moves history, reviews and letters out of the settings file, and nothing is lost", () => {
  const dir = tmp(); writeOld(dir);
  const original = fs.readFileSync(path.join(dir, "praxis.config.json"), "utf8");
  const cfg = quiet(() => createStore(dir).readConfig());
  assert.deepEqual(cfg, OLD, "Praxis sees exactly what it saw before");
  const file = onDisk(dir);
  for (const k of ["history", "reviews", "letters"]) assert.equal(k in file, false, `${k} left the settings file`);
  assert.deepEqual(file.planner, OLD.planner); assert.deepEqual(file.samples, OLD.samples);
  assert.ok(fs.existsSync(path.join(dir, "praxis.history.sqlite")));
  const kept = backups(dir);
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), "utf8"), original, "the old file is kept byte for byte");
  // And after a restart (a new store, a new connection), it's all still there, with no second copy made.
  assert.deepEqual(createStore(dir).readConfig(), OLD);
  assert.equal(backups(dir).length, 1);
});

test("history db: a save changes only what changed, and a removed day is gone after a restart", () => {
  const dir = tmp(); writeOld(dir);
  const s = quiet(() => createStore(dir));
  const cfg = s.readConfig() as typeof OLD;
  const { "2026-11-29": _gone, ...rest } = cfg.history;
  const next = { ...cfg, history: { ...rest, "2026-12-01": { planned: [{ id: "t4" }] }, "2026-11-28": { ...rest["2026-11-28"], energy: "full" } }, planner: { ...cfg.planner, fill: 60 } };
  s.writeConfig(next);
  assert.deepEqual(s.readConfig(), next);
  assert.deepEqual(createStore(dir).readConfig(), next);
  assert.equal("history" in onDisk(dir), false, "the settings file stays small");
  assert.equal(onDisk(dir).planner.fill, 60);
});

test("history db: an empty map stays an empty map, a missing one stays missing, and null stays null", () => {
  const dir = tmp();
  const s = createStore(dir);
  const v = { configVersion: CONFIG_VERSION };
  s.writeConfig({ ...v, x: 1, history: {}, letters: null });
  assert.deepEqual(createStore(dir).readConfig(), { ...v, x: 1, history: {}, letters: null });
  s.writeConfig({ ...v, x: 2 });
  assert.deepEqual(createStore(dir).readConfig(), { ...v, x: 2 });
});

test("history db: going back to an older Praxis and forward again keeps the days written in between", () => {
  const dir = tmp(); writeOld(dir);
  quiet(() => createStore(dir).readConfig());
  // The older Praxis sees no history in the file and writes today's record (and one changed day) back into it.
  const older = { ...onDisk(dir), history: { "2026-11-30": { planned: [{ id: "changed" }] }, "2026-12-02": { planned: [] } } };
  writeOld(dir, older);
  const cfg = quiet(() => createStore(dir).readConfig()) as typeof OLD;
  assert.deepEqual(Object.keys(cfg.history).sort(), ["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-02"]);
  assert.deepEqual(cfg.history["2026-11-30"], { planned: [{ id: "changed" }] }, "the file's newer entry wins");
  assert.deepEqual(cfg.reviews, OLD.reviews); assert.deepEqual(cfg.letters, OLD.letters);
  assert.equal("history" in onDisk(dir), false);
  assert.equal(backups(dir).length, 2, "a second copy of the file, from before this move");
});

test("history db: a crash after the database took the history but before the settings file was rewritten loses nothing", () => {
  const dir = tmp(); writeOld(dir);
  quiet(() => createStore(dir).readConfig());
  writeOld(dir);   // as if the slim settings file was never written
  assert.deepEqual(quiet(() => createStore(dir).readConfig()), OLD);
  assert.equal("history" in onDisk(dir), false);
});

test("history db: two stores on the same folder see each other's saves", () => {
  const dir = tmp();
  const a = createStore(dir), b = createStore(dir);
  const v = { configVersion: CONFIG_VERSION };
  a.writeConfig({ ...v, history: { d1: { n: 1 } } });
  assert.deepEqual(b.readConfig(), { ...v, history: { d1: { n: 1 } } });
  b.writeConfig({ ...v, history: { d1: { n: 2 }, d2: {} } });
  assert.deepEqual(a.readConfig(), { ...v, history: { d1: { n: 2 }, d2: {} } });
});

test("history db: when the database can't be opened, everything stays in the settings file as before", () => {
  const dir = tmp(); writeOld(dir);
  fs.mkdirSync(path.join(dir, "praxis.history.sqlite"));   // a folder where the file should be: SQLite can't open it
  const s = createStore(dir);
  assert.deepEqual(quiet(() => s.readConfig()), OLD);
  assert.deepEqual(onDisk(dir).history, OLD.history, "the history wasn't moved anywhere");
  quiet(() => s.writeConfig({ ...OLD, history: { d: { planned: [] } } }));
  assert.deepEqual(onDisk(dir).history, { d: { planned: [] } });
  assert.equal(backups(dir).length, 0);
});

test("history db: a save that fails leaves the database as it was", () => {
  const dir = tmp(), file = path.join(dir, "h.sqlite");
  const db = openHistoryDb(file)!;
  db.write({ history: { a: 1 } });
  // history is written first, then reading a review throws halfway through the same save.
  const broken = Object.defineProperty({}, "b", { enumerable: true, get() { throw new Error("boom"); } }) as Record<string, unknown>;
  assert.throws(() => db.write({ history: { a: 2, c: 3 }, reviews: broken }), /boom/);
  assert.deepEqual(db.read(), { history: { a: 1 } });
  db.close();
  assert.deepEqual(openHistoryDb(file)!.read(), { history: { a: 1 } });
});

// Any settings object, with any days, reviews and letters (odd keys and values included), comes back exactly as saved,
// both from the same store and after a restart; and an old file moved in comes back exactly as it was.
const json = fc.jsonValue({ maxDepth: 3 }) as fc.Arbitrary<unknown>;
const map = fc.dictionary(fc.string({ maxLength: 12 }), json, { maxKeys: 8 });
const settings = fc.record({
  history: fc.option(map, { nil: undefined }), reviews: fc.option(map, { nil: undefined }), letters: fc.option(map, { nil: undefined }),
  planner: fc.option(fc.dictionary(fc.string({ maxLength: 6 }), json, { maxKeys: 4 }), { nil: undefined }),
}, { requiredKeys: [] }).map((c) => JSON.parse(JSON.stringify({ configVersion: CONFIG_VERSION, ...c })) as Record<string, unknown>);

test("property: whatever is saved is read back the same, before and after a restart", () => {
  fc.assert(fc.property(fc.array(settings, { minLength: 1, maxLength: 4 }), (saves) => {
    const dir = tmp(), s = createStore(dir);
    for (const c of saves) {
      s.writeConfig(c);
      assert.deepEqual(s.readConfig(), c);
    }
    assert.deepEqual(createStore(dir).readConfig(), saves[saves.length - 1]);
    fs.rmSync(dir, { recursive: true, force: true });
  }), { numRuns: 150 });
});

test("property: an old settings file is read back the same after its history moves into the database", () => {
  fc.assert(fc.property(settings, (c) => {
    const dir = tmp(), old = { configVersion: CONFIG_VERSION, ...c };
    writeOld(dir, old);
    assert.deepEqual(quiet(() => createStore(dir).readConfig()), old);
    assert.deepEqual(createStore(dir).readConfig(), old);
    fs.rmSync(dir, { recursive: true, force: true });
  }), { numRuns: 150 });
});
