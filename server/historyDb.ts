// Your history lives in a database (praxis.history.sqlite, next to praxis.config.json), not in the settings file.
// The settings file used to hold every day's record, every weekly review and every letter, and the whole file (up to 20 MB)
// was rewritten on every change. Now each of those is one row: a change writes only the rows that changed.
//
// The rest of Praxis doesn't know: readConfig() still hands back one object with history, reviews and letters in it, and
// writeConfig() still takes one. The store (server/store.ts) splits them on the way to disk and joins them on the way back.
//
// SQLite comes from Node itself (node:sqlite): no native module to build, and unlike a WebAssembly copy it writes only the
// pages that changed. Where it isn't there (Node before 22.13 running `npm run serve`) Praxis keeps everything in the
// settings file, as before.
import fs from "fs";
import type { DatabaseSync } from "node:sqlite";
import type { ChangeLog } from "./changes";
import type { Change } from "../src/domain/changes";
import type { WaitingChange } from "../src/domain/waiting";

/** The parts of the settings that move into the database: each is an object keyed by a day or a week. */
export const MOVED_KEYS = ["history", "reviews", "letters"] as const;
export type MovedKey = (typeof MOVED_KEYS)[number];

/** The database's shape. Raise it with a step in SCHEMA, add-only, so an older Praxis can still read a newer file. */
const SCHEMA = [
  `CREATE TABLE entries (map TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (map, key));
   CREATE TABLE maps (map TEXT PRIMARY KEY);`,
  // Changes made to tasks in Todoist, for undo (server/changes.ts): the whole change as JSON.
  `CREATE TABLE changes (id TEXT PRIMARY KEY, at TEXT NOT NULL, value TEXT NOT NULL);
   CREATE INDEX changes_at ON changes (at);`,
  // Changes waiting for Todoist to answer again, in the order they were made (server/changes.ts), as JSON.
  `CREATE TABLE waiting (seq INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, value TEXT NOT NULL);`,
];

export const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

type Sqlite = typeof import("node:sqlite");
function loadSqlite(): Sqlite | null {
  try {
    const get = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
    const m = get?.("node:sqlite") as Sqlite | undefined;
    return m?.DatabaseSync ? m : null;
  } catch { return null; }
}

export interface HistoryDb {
  /** history, reviews and letters as last written: only the ones that exist (a map with no entries is still there, empty). */
  read(): Partial<Record<MovedKey, Record<string, unknown>>>;
  /** Makes the database hold exactly these maps. A key that isn't given is removed. Writes only what changed, in one transaction. */
  write(maps: Partial<Record<MovedKey, Record<string, unknown>>>): void;
  /** Adds or replaces entries without removing any (moving an old settings file's history in). */
  merge(maps: Partial<Record<MovedKey, Record<string, unknown>>>): void;
  /** The changes made to tasks, for undo. */
  changes: ChangeLog;
  close(): void;
}

/** Opens (or creates) the history database. Null if this Node has no SQLite or the file can't be opened; the caller then
 *  keeps everything in the settings file, as before. The file is never deleted or replaced here. */
export function openHistoryDb(file: string, warn: (msg: string) => void = console.warn): HistoryDb | null {
  const sqlite = loadSqlite();
  if (!sqlite) { warn("This Node has no SQLite (node:sqlite); your history stays in the settings file."); return null; }
  let db: DatabaseSync;
  try {
    db = new sqlite.DatabaseSync(file);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    const version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version) || 0;
    for (let v = version; v < SCHEMA.length; v++) {
      db.exec("BEGIN");
      try { db.exec(SCHEMA[v]); db.exec(`PRAGMA user_version = ${v + 1}`); db.exec("COMMIT"); }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    }
  } catch (e) {
    warn(`Couldn't open the history database ${file} (${(e as Error).message}); your history stays in the settings file for now.`);
    return null;
  }

  const q = {
    dataVersion: db.prepare("PRAGMA data_version"),
    allEntries: db.prepare("SELECT map, key, value FROM entries ORDER BY rowid"),
    allMaps: db.prepare("SELECT map FROM maps"),
    upsert: db.prepare("INSERT INTO entries (map, key, value) VALUES (?, ?, ?) ON CONFLICT (map, key) DO UPDATE SET value = excluded.value"),
    remove: db.prepare("DELETE FROM entries WHERE map = ? AND key = ?"),
    removeMap: db.prepare("DELETE FROM entries WHERE map = ?"),
    addMap: db.prepare("INSERT OR IGNORE INTO maps (map) VALUES (?)"),
    dropMap: db.prepare("DELETE FROM maps WHERE map = ?"),
    change: db.prepare("SELECT value FROM changes WHERE id = ?"),
    recentChanges: db.prepare("SELECT value FROM changes ORDER BY at DESC, rowid DESC LIMIT ?"),
    saveChange: db.prepare("INSERT INTO changes (id, at, value) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET at = excluded.at, value = excluded.value"),
    waiting: db.prepare("SELECT value FROM waiting ORDER BY seq"),
    hold: db.prepare("INSERT INTO waiting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value"),
    release: db.prepare("DELETE FROM waiting WHERE key = ?"),
    pruneChanges: db.prepare("DELETE FROM changes WHERE at < ?"),
  };

  // What's on disk, as JSON text per entry, so a write can tell what changed without reading the file again. Another
  // connection's commit (a second Praxis process) bumps data_version, and the copy is read again.
  let rows = new Map<string, Map<string, string>>();
  let present = new Set<string>();
  let seen = -1;
  const dataVersion = () => Number((q.dataVersion.get() as { data_version: number }).data_version);
  function load() {
    const v = dataVersion();
    if (v === seen) return;
    rows = new Map(MOVED_KEYS.map((k) => [k, new Map()]));
    for (const r of q.allEntries.all() as { map: string; key: string; value: string }[]) rows.get(r.map)?.set(r.key, r.value);
    present = new Set((q.allMaps.all() as { map: string }[]).map((r) => r.map));
    seen = v;
  }

  function tx(fn: () => void) {
    db.exec("BEGIN IMMEDIATE");
    try { fn(); db.exec("COMMIT"); }
    catch (e) { db.exec("ROLLBACK"); seen = -1; throw e; }   // the copy may be ahead of the file: read it again next time
  }
  function put(map: string, entries: Record<string, unknown>, removeMissing: boolean) {
    const cur = rows.get(map)!;
    const next = new Map<string, string>();
    for (const [k, v] of Object.entries(entries)) {
      if (v === undefined) continue;                     // as JSON would: a key whose value is undefined isn't saved
      const text = JSON.stringify(v);
      next.set(k, text);
      if (cur.get(k) !== text) { q.upsert.run(map, k, text); cur.set(k, text); }
    }
    if (removeMissing) for (const k of [...cur.keys()]) if (!next.has(k)) { q.remove.run(map, k); cur.delete(k); }
    if (!present.has(map)) { q.addMap.run(map); present.add(map); }
  }

  return {
    read() {
      load();
      const out: Partial<Record<MovedKey, Record<string, unknown>>> = {};
      for (const k of MOVED_KEYS) {
        if (!present.has(k)) continue;
        const r = rows.get(k)!;
        // One parse of the whole map is much faster than one per row, and gives each caller its own copy.
        out[k] = JSON.parse("{" + [...r].map(([key, text]) => JSON.stringify(key) + ":" + text).join(",") + "}");
      }
      return out;
    },
    write(maps) {
      load();
      tx(() => {
        for (const k of MOVED_KEYS) {
          const m = maps[k];
          if (isPlainObject(m)) put(k, m, true);
          else if (present.has(k)) { q.removeMap.run(k); q.dropMap.run(k); rows.set(k, new Map()); present.delete(k); }
        }
      });
    },
    merge(maps) {
      load();
      tx(() => { for (const k of MOVED_KEYS) { const m = maps[k]; if (isPlainObject(m)) put(k, m, false); } });
    },
    changes: {
      get(id) { const r = q.change.get(id) as { value: string } | undefined; return r ? JSON.parse(r.value) as Change : null; },
      save(c) { q.saveChange.run(c.id, c.at, JSON.stringify(c)); },
      recent(most) { return (q.recentChanges.all(most) as { value: string }[]).map((r) => JSON.parse(r.value) as Change); },
      prune(before) { q.pruneChanges.run(before); },
      waiting() { return (q.waiting.all() as { value: string }[]).map((r) => JSON.parse(r.value) as WaitingChange); },
      hold(w) { q.hold.run(w.key, JSON.stringify(w)); },
      release(key) { q.release.run(key); },
    },
    close() { try { db.close(); } catch { /* already closed */ } },
  };
}

/** A copy of the settings file from before its history moved out, kept next to it. Never overwrites an earlier copy. */
export function backupSettings(configFile: string, stamp = new Date()) {
  const base = configFile.replace(/\.json$/, "");
  let name = `${base}.before-history-db-${stamp.toISOString().replace(/[:.]/g, "-")}.json`;
  for (let i = 2; fs.existsSync(name); i++) name = `${base}.before-history-db-${stamp.toISOString().replace(/[:.]/g, "-")}-${i}.json`;
  fs.copyFileSync(configFile, name, fs.constants.COPYFILE_EXCL);
  return name;
}
