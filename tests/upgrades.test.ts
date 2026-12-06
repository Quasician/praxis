// Every upgrade path for what Praxis keeps on disk. A settings file from each older version (no version at all, 1, and the
// current one), still holding its history the way Praxis before 5.13 kept it, is opened by today's Praxis: the settings are
// upgraded step by step, the history moves into the database, and nothing is lost. The history database is checked at each
// of its own versions too, including a file from a newer Praxis. migrate.test.ts covers each settings step on its own and
// historyDb.test.ts the move itself (crashes, going back a version); these run the two together, from every starting point.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import type { DatabaseSync } from "node:sqlite";
import { CONFIG_VERSION, migrate } from "../server/migrate";
import { createStore } from "../server/store";
import { openHistoryDb } from "../server/historyDb";

const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "praxis-upgrade-"));
const quiet = <T>(fn: () => T): T => { const w = console.warn; console.warn = () => undefined; try { return fn(); } finally { console.warn = w; } };
const configPath = (dir: string) => path.join(dir, "praxis.config.json");
const onDisk = (dir: string) => JSON.parse(fs.readFileSync(configPath(dir), "utf8"));
const backups = (dir: string) => fs.readdirSync(dir).filter((n) => n.startsWith("praxis.config.before-history-db-"));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

// What a year of use leaves behind: days with plans, answers and notes; reviews; letters. Text has quotes, backslashes,
// newlines and non-ASCII on purpose, and one day key sorts oddly.
const HISTORY = {
  "2025-01-06": { planned: [{ id: "8123456789", committed: true, minutes: 45 }], energy: "full", actual: { "8123456789": { minutes: 50, done: true } } },
  "2025-06-30": { planned: [], shutdown: true, note: "Moved house — \"boxes\" everywhere\nback tomorrow" },
  "2025-11-29": { planned: [{ id: "t2", star: true, context: "@desk" }], tinyDone: ["t3"], areas: { body: 2, mind: 1 } },
  "2026-02-29": { planned: [{ id: "weird\\key", committed: false }] },
};
const REVIEWS = { "2025-11-23": { week: "2025-11-23", at: "2025-11-23T18:00:00Z", decisions: { t9: "drop", t10: "keep" }, wins: ["ran 3×"] } };
const LETTERS = { "2025-11-16": { week: "2025-11-16", text: "Dear me,\n\nYou did the hard thing. ✓", read: true } };
const SETTINGS = {
  planner: { commitCount: 3, fill: 70 },
  areas: [{ id: "body", name: "Body" }, { id: "mind", name: "Mind" }],
  calendars: [{ id: "c1", name: "Work", url: "https://example.invalid/cal.ics", color: "#4a8", enabled: true }],
  samples: [{ wp: 2, est: 30, actual: 40, at: "2025-11-28T10:00:00Z" }],
};

/** A settings file as each version of Praxis wrote it. */
const FILES: Record<number, Record<string, unknown>> = {
  // Before 4.3: no version, the old canvas switch off, and the valley wallpaper.
  0: { ...SETTINGS, ui: { theme: "dark", canvas: false }, wallpaper: { enabled: true, scene: "valley", live: true }, history: HISTORY, reviews: REVIEWS, letters: LETTERS },
  // 4.3: the same, now saying which version it is.
  1: { configVersion: 1, ...SETTINGS, ui: { theme: "light", canvas: false }, wallpaper: { enabled: false, scene: "valley" }, history: HISTORY, reviews: REVIEWS, letters: LETTERS },
  // From 4.4: history still in the file (until 5.12), the layout switches still there.
  2: { configVersion: 2, ...SETTINGS, ui: { theme: "dark", canvas: false, dayLayout: "classic" }, wallpaper: { enabled: true, scene: "city" }, history: HISTORY, reviews: REVIEWS, letters: LETTERS },
  // Since the four tabs went: the layout switches gone.
  3: { configVersion: 3, ...SETTINGS, ui: { theme: "dark" }, wallpaper: { enabled: true, scene: "city" }, history: HISTORY, reviews: REVIEWS, letters: LETTERS },
};

test("upgrades: there's a starting file for every settings version", () => {
  assert.deepEqual(Object.keys(FILES).map(Number), Array.from({ length: CONFIG_VERSION + 1 }, (_, v) => v),
    "a new settings version needs a file from just before it here");
});

for (const [v, file] of Object.entries(FILES)) {
  test(`upgrades: a settings file from version ${v} comes up to version ${CONFIG_VERSION} with its history in the database and nothing lost`, () => {
    const dir = tmp();
    const text = JSON.stringify(file, null, 2) + "\n";
    fs.writeFileSync(configPath(dir), text);
    const { history, reviews, letters, ...settings } = clone(file);
    const expected: Record<string, unknown> = { ...migrate(settings).config, history, reviews, letters };

    const cfg = quiet(() => createStore(dir).readConfig());
    assert.deepEqual(cfg, expected, "Praxis sees the upgraded settings and every day, review and letter");
    assert.equal(cfg.configVersion, CONFIG_VERSION);

    // On disk: a small, upgraded settings file; the history in the database; the old file kept byte for byte.
    const slim = onDisk(dir);
    assert.deepEqual(slim, migrate(settings).config);
    assert.deepEqual(openHistoryDb(path.join(dir, "praxis.history.sqlite"))!.read(), { history, reviews, letters });
    assert.deepEqual(backups(dir).map((n) => fs.readFileSync(path.join(dir, n), "utf8")), [text]);

    // A restart reads the same and does nothing more; a save after it keeps everything else.
    const again = createStore(dir);
    assert.deepEqual(again.readConfig(), expected);
    assert.equal(backups(dir).length, 1);
    const today = { ...expected, history: { ...(history as object), "2026-12-01": { planned: [{ id: "new" }] } } };
    again.writeConfig(today);
    assert.deepEqual(createStore(dir).readConfig(), today);
  });
}

test("upgrades: a settings file from a newer Praxis keeps its version and settings; its history still moves", () => {
  const dir = tmp();
  const newer = { configVersion: CONFIG_VERSION + 1, futureThing: { on: true }, ui: { canvas: false }, history: HISTORY };
  fs.writeFileSync(configPath(dir), JSON.stringify(newer));
  assert.deepEqual(quiet(() => createStore(dir).readConfig()), newer);
  assert.deepEqual(onDisk(dir), { configVersion: CONFIG_VERSION + 1, futureThing: { on: true }, ui: { canvas: false } });
});

// The history database's own versions. user_version 0 is a new (empty) file; 1 is the 5.13 schema.
function rawDb(file: string): DatabaseSync { return new sqlite.DatabaseSync(file); }
const userVersion = (db: DatabaseSync) => (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;

test("upgrades: an empty history database file is brought up to the current schema", () => {
  const dir = tmp(), file = path.join(dir, "praxis.history.sqlite");
  rawDb(file).close();   // a zero-length database, as a crash right after creating it would leave
  const db = openHistoryDb(file)!;
  db.write({ history: HISTORY });
  db.close();
  const raw = rawDb(file);
  assert.ok(userVersion(raw) >= 1);
  raw.close();
  assert.deepEqual(openHistoryDb(file)!.read(), { history: HISTORY });
});

test("upgrades: a history database as 5.13 wrote it is read as it is", () => {
  const dir = tmp(), file = path.join(dir, "praxis.history.sqlite");
  const raw = rawDb(file);
  raw.exec(`CREATE TABLE entries (map TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (map, key));
            CREATE TABLE maps (map TEXT PRIMARY KEY); PRAGMA user_version = 1;`);
  const put = raw.prepare("INSERT INTO entries (map, key, value) VALUES (?, ?, ?)");
  for (const [map, entries] of Object.entries({ history: HISTORY, reviews: REVIEWS })) {
    raw.prepare("INSERT INTO maps (map) VALUES (?)").run(map);
    for (const [k, v] of Object.entries(entries)) put.run(map, k, JSON.stringify(v));
  }
  raw.prepare("INSERT INTO maps (map) VALUES (?)").run("letters");   // letters: present but empty
  raw.close();
  assert.deepEqual(openHistoryDb(file)!.read(), { history: HISTORY, reviews: REVIEWS, letters: {} });
});

test("upgrades: a history database from a newer Praxis (an added column and table) is still read and written", () => {
  // ADR 0001: the database's schema only ever adds, so this Praxis, after going back a version, can use a newer file.
  const dir = tmp(), file = path.join(dir, "praxis.history.sqlite");
  const first = openHistoryDb(file)!;
  first.write({ history: HISTORY, letters: LETTERS });
  first.close();
  const raw = rawDb(file);
  raw.exec(`ALTER TABLE entries ADD COLUMN updated_at TEXT; CREATE TABLE later_things (id INTEGER PRIMARY KEY, x TEXT);
            INSERT INTO later_things (x) VALUES ('kept'); PRAGMA user_version = ${userVersion(raw) + 3};`);
  const newer = userVersion(raw);
  raw.close();

  const db = openHistoryDb(file)!;
  assert.deepEqual(db.read(), { history: HISTORY, letters: LETTERS });
  db.write({ history: { ...HISTORY, "2026-12-01": { planned: [] } }, letters: LETTERS });
  db.close();
  const after = rawDb(file);
  assert.equal(userVersion(after), newer, "the newer version number is left alone");
  assert.deepEqual((after.prepare("SELECT x FROM later_things").all() as { x: string }[]).map((r) => r.x), ["kept"]);
  after.close();
  assert.equal(Object.keys(openHistoryDb(file)!.read().history!).length, Object.keys(HISTORY).length + 1);
});

test("upgrades: going back to before 5.13 and forward again from every settings version keeps both sets of days", () => {
  for (const file of Object.values(FILES)) {
    const dir = tmp();
    fs.writeFileSync(configPath(dir), JSON.stringify(file));
    quiet(() => createStore(dir).readConfig());
    // The older Praxis writes its own settings file with only the days it saw (none of the moved ones) plus today.
    fs.writeFileSync(configPath(dir), JSON.stringify({ ...onDisk(dir), history: { "2026-12-01": { planned: [{ id: "old-app" }] } } }));
    const cfg = quiet(() => createStore(dir).readConfig());
    assert.deepEqual(cfg.history, { ...HISTORY, "2026-12-01": { planned: [{ id: "old-app" }] } });
    assert.deepEqual(cfg.reviews, REVIEWS); assert.deepEqual(cfg.letters, LETTERS);
    assert.equal(cfg.configVersion, CONFIG_VERSION);
  }
});
