// 5.14: a nightly copy of your data to a folder you choose (a OneDrive folder works), and a way back from one.
//
// What's copied: praxis.config.json (your settings, areas, calendars) and praxis.history.sqlite (every day's record, your
// weekly reviews and letters). Not .env: your Todoist token and Claude key stay on this computer, and a restore keeps the
// ones you have now. Each copy is a folder in "<your folder>/Praxis backups", named by when it was made, with a
// backup.json that lists its files and their checksums.
//
// The database is copied with SQLite's VACUUM INTO from a read-only connection, which gives one consistent snapshot even
// while Praxis is writing, as a single file (no -wal) that's safe to sync. A copy is written under a ".partial-" name and
// renamed only once it's whole, so a half-made copy never looks like a real one.
//
// Which copies are kept, and when one is due, are pure rules in src/domain/backup.ts.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { DatabaseSync } from "node:sqlite";
import { backupDue, backupName, backupsToKeep, parseBackupName } from "../src/domain/backup";

export const BACKUP_DIR = "Praxis backups";
const MANIFEST = "backup.json";
const CONFIG = "praxis.config.json";
const HISTORY = "praxis.history.sqlite";
/** Safety copies made just before a restore, in Praxis's own data folder; the newest few are kept. */
const BEFORE_RESTORE = "before-restore";
const KEEP_BEFORE_RESTORE = 3;

export interface BackupSettings { folder: string | null; lastAt: number | null; lastError: string | null }
export interface BackupInfo { name: string; at: number; bytes: number; files: string[] }
interface Manifest { app: "praxis"; made: string; files: Record<string, { bytes: number; sha256: string }> }

type Sqlite = typeof import("node:sqlite");
function sqlite(): Sqlite | null {
  try {
    const get = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
    const m = get?.("node:sqlite") as Sqlite | undefined;
    return m?.DatabaseSync ? m : null;
  } catch { return null; }
}

const sha256 = (file: string) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Whether a folder can take backups: an existing folder, given as a full path, outside Praxis's own data folder. */
export function checkBackupFolder(folder: string, dataDir: string): string | null {
  if (!folder || folder.length > 500) return "Choose a folder.";
  if (!path.isAbsolute(folder)) return "Give the folder's full path (like C:\\Users\\you\\OneDrive\\Backups).";
  let st: fs.Stats;
  try { st = fs.statSync(folder); } catch { return "That folder doesn't exist. Create it first (or check OneDrive has finished setting up)."; }
  if (!st.isDirectory()) return "That's a file, not a folder.";
  const rel = path.relative(path.resolve(dataDir), path.resolve(folder));
  if (!rel || (!rel.startsWith("..") && !path.isAbsolute(rel))) return "Choose a folder outside Praxis's own data folder.";
  return null;
}

/** Writes one copy of the data in `dataDir` into `root` (made if needed). Returns what was written. */
export function writeBackup(root: string, files: { configFile: string; historyFile: string }, at: Date): BackupInfo {
  fs.mkdirSync(root, { recursive: true });
  const name = backupName(at);
  const final = path.join(root, name);
  if (fs.existsSync(final)) throw new Error("A copy was made a moment ago.");
  const tmp = path.join(root, `.partial-${name}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp);
  try {
    const manifest: Manifest = { app: "praxis", made: at.toISOString(), files: {} };
    if (fs.existsSync(files.configFile)) fs.copyFileSync(files.configFile, path.join(tmp, CONFIG));
    if (fs.existsSync(files.historyFile)) {
      const sql = sqlite();
      if (!sql) throw new Error("This Praxis can't read its history database, so it can't copy it.");
      const db: DatabaseSync = new sql.DatabaseSync(files.historyFile, { readOnly: true });
      try {
        db.exec("PRAGMA busy_timeout = 5000");
        db.prepare("VACUUM INTO ?").run(path.join(tmp, HISTORY));
      } finally { db.close(); }
    }
    for (const f of [CONFIG, HISTORY]) {
      const p = path.join(tmp, f);
      if (fs.existsSync(p)) manifest.files[f] = { bytes: fs.statSync(p).size, sha256: sha256(p) };
    }
    if (!Object.keys(manifest.files).length) throw new Error("There's nothing to copy yet.");
    fs.writeFileSync(path.join(tmp, MANIFEST), JSON.stringify(manifest, null, 2) + "\n");
    fs.renameSync(tmp, final);
    return { name, at: +at, bytes: Object.values(manifest.files).reduce((s, f) => s + f.bytes, 0), files: Object.keys(manifest.files) };
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

function readManifest(dir: string): Manifest | null {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), "utf8")) as Manifest;
    if (m?.app !== "praxis" || !m.files || typeof m.files !== "object") return null;
    for (const f of Object.keys(m.files)) if (f !== CONFIG && f !== HISTORY) return null;
    return m;
  } catch { return null; }
}

/** The copies in `root`, newest first. Only folders Praxis made (a backup name and a Praxis backup.json) count. */
export function listBackups(root: string): BackupInfo[] {
  let names: string[] = [];
  try { names = fs.readdirSync(root); } catch { return []; }
  const out: BackupInfo[] = [];
  for (const name of names) {
    const at = parseBackupName(name);
    if (!at) continue;
    const m = readManifest(path.join(root, name));
    if (!m) continue;
    out.push({ name, at: +at, bytes: Object.values(m.files).reduce((s, f) => s + (Number(f.bytes) || 0), 0), files: Object.keys(m.files) });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Removes the copies the rules don't keep, and leftovers of copies that never finished. Touches nothing else in `root`. */
export function pruneBackups(root: string, keep: (times: number[]) => Set<number> = backupsToKeep, now = Date.now()): string[] {
  const all = listBackups(root);
  const kept = keep(all.map((b) => b.at));
  const removed: string[] = [];
  for (const b of all) if (!kept.has(b.at)) { fs.rmSync(path.join(root, b.name), { recursive: true, force: true }); removed.push(b.name); }
  try {
    for (const n of fs.readdirSync(root)) {
      if (!n.startsWith(".partial-") || !parseBackupName(n.slice(9))) continue;
      const p = path.join(root, n);
      if (now - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch { /* nothing to tidy */ }
  return removed;
}

/** Checks a copy is whole before anything is replaced: every file matches its checksum, the settings are readable, and
 *  the database passes SQLite's own check. Returns the problem, or null. */
export function verifyBackup(dir: string): string | null {
  const m = readManifest(dir);
  if (!m) return "That isn't a Praxis backup.";
  if (!m.files[CONFIG] && !m.files[HISTORY]) return "That backup is empty.";
  for (const [f, info] of Object.entries(m.files)) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) return `That backup is missing ${f} (if it's in OneDrive, it may not have downloaded yet).`;
    if (sha256(p) !== info.sha256) return `${f} in that backup has changed since it was made, so it isn't safe to restore.`;
  }
  if (m.files[CONFIG]) {
    try {
      const c = JSON.parse(fs.readFileSync(path.join(dir, CONFIG), "utf8"));
      if (!c || typeof c !== "object" || Array.isArray(c)) return "The settings in that backup can't be read.";
    } catch { return "The settings in that backup can't be read."; }
  }
  if (m.files[HISTORY]) {
    const sql = sqlite();
    if (!sql) return "This Praxis can't read history databases.";
    try {
      const db = new sql.DatabaseSync(path.join(dir, HISTORY), { readOnly: true });
      try {
        const r = db.prepare("PRAGMA integrity_check").get() as { integrity_check?: string } | undefined;
        if (r?.integrity_check !== "ok") return "The history database in that backup is damaged.";
      } finally { db.close(); }
    } catch (e) { return `The history database in that backup can't be opened (${errText(e)}).`; }
  }
  return null;
}

export interface BackupDeps {
  dataDir: string;
  configFile: string;
  historyFile: string;
  /** Stops the store writing (and closes its database) while files are swapped; `false` lets it write again. */
  hold(on: boolean): void;
  now?: () => Date;
  log?: (msg: string) => void;
}

export function createBackups(deps: BackupDeps) {
  const now = deps.now || (() => new Date());
  const log = deps.log || ((m: string) => console.warn(m));
  const stateFile = path.join(deps.dataDir, "praxis.backup.json");
  const files = { configFile: deps.configFile, historyFile: deps.historyFile };

  // Kept in its own file, not the settings: a restore brings back old settings, and it mustn't bring back an old folder.
  function read(): BackupSettings {
    try {
      const s = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      return { folder: typeof s.folder === "string" && s.folder ? s.folder : null, lastAt: Number.isFinite(s.lastAt) ? s.lastAt : null, lastError: typeof s.lastError === "string" ? s.lastError : null };
    } catch { return { folder: null, lastAt: null, lastError: null }; }
  }
  function write(s: BackupSettings) {
    const tmp = stateFile + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2) + "\n");
    fs.renameSync(tmp, stateFile);
  }
  const root = (s = read()) => (s.folder ? path.join(s.folder, BACKUP_DIR) : null);

  let busy = false;
  /** Makes a copy now and tidies old ones. Failures are recorded (shown in Settings) and returned, never thrown. */
  function run(): { ok: true; backup: BackupInfo; removed: string[] } | { ok: false; error: string } {
    const s = read();
    const r = root(s);
    if (!r || !s.folder) return { ok: false, error: "Choose a backup folder first." };
    if (busy) return { ok: false, error: "A copy is being made right now." };
    busy = true;
    try {
      const bad = checkBackupFolder(s.folder, deps.dataDir);
      if (bad) throw new Error(bad);
      const backup = writeBackup(r, files, now());
      const removed = pruneBackups(r, backupsToKeep, +now());
      write({ ...read(), lastAt: backup.at, lastError: null });
      log(`backup made (${backup.bytes} bytes, ${removed.length} old ${removed.length === 1 ? "copy" : "copies"} removed)`);
      return { ok: true, backup, removed };
    } catch (e) {
      const error = errText(e);
      try { write({ ...read(), lastError: error }); } catch { /* the data folder itself is failing; nothing more to do */ }
      log(`backup FAILED: ${error}`);
      return { ok: false, error };
    } finally { busy = false; }
  }

  /** Makes the nightly copy if one is due. Called every so often; does nothing without a folder. */
  function tick() {
    const s = read();
    if (!s.folder || !backupDue(s.lastAt, now())) return null;
    return run();
  }

  return {
    stateFile,
    state() {
      const s = read();
      const r = root(s);
      return { ...s, backupDir: r, backups: r ? listBackups(r) : [] };
    },
    setFolder(folder: string | null) {
      if (folder !== null) {
        const bad = checkBackupFolder(folder, deps.dataDir);
        if (bad) throw new Error(bad);
      }
      write({ folder: folder === null ? null : path.resolve(folder), lastAt: null, lastError: null });
    },
    run,
    tick,
    /** Replaces your data with a copy's. Checks the copy first and saves what's here now to before-restore/ in Praxis's
     *  data folder. The store is held (no writes) from before the safety copy until `hold(false)`; the desktop app restarts
     *  instead, so no window can save its older view of your data over the restored one. */
    restore(name: string): { safetyCopy: string } {
      const r = root();
      if (!r) throw new Error("Choose a backup folder first.");
      if (!parseBackupName(name) || path.basename(name) !== name) throw new Error("No such backup.");
      const dir = path.join(r, name);
      const bad = verifyBackup(dir);
      if (bad) throw new Error(bad);
      const m = readManifest(dir)!;
      deps.hold(true);
      try { return swapIn(dir, m); }
      catch (e) { deps.hold(false); throw e; }
    },
  };

  function swapIn(dir: string, m: Manifest) {
    const name = path.basename(dir);
    const safetyRoot = path.join(deps.dataDir, BEFORE_RESTORE);
    let safety: BackupInfo | null = null;
    if (fs.existsSync(deps.configFile) || fs.existsSync(deps.historyFile)) {
      safety = writeBackup(safetyRoot, files, now());
      pruneBackups(safetyRoot, (t) => new Set([...t].sort((a, b) => b - a).slice(0, KEEP_BEFORE_RESTORE)));
    }
    // The settings: written whole, then swapped in.
    if (m.files[CONFIG]) {
      fs.copyFileSync(path.join(dir, CONFIG), deps.configFile + ".restoring");
      fs.renameSync(deps.configFile + ".restoring", deps.configFile);
    }
    // The database: the store has closed it; its -wal and -shm belong to the file being replaced, so they go too.
    for (const ext of ["-wal", "-shm"]) fs.rmSync(deps.historyFile + ext, { force: true });
    if (m.files[HISTORY]) {
      fs.copyFileSync(path.join(dir, HISTORY), deps.historyFile + ".restoring");
      fs.renameSync(deps.historyFile + ".restoring", deps.historyFile);
    } else fs.rmSync(deps.historyFile, { force: true });   // a copy made where there was no database: history is in its settings
    log(`restored a backup from ${new Date(+parseBackupName(name)!).toISOString()}`);
    return { safetyCopy: safety ? path.join(safetyRoot, safety.name) : "" };
  }
}
export type Backups = ReturnType<typeof createBackups>;
