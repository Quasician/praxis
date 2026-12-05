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
// 5.21 (the combined app): Arete's data that Praxis keeps (<data folder>/arete/: arete.sqlite and settings.json, never
// its keys) goes in the same copy, under arete/, so one backup holds both. A copy without it (an older Praxis's) restores
// Praxis's side and leaves Arete's as it is; restoring one with it keeps this computer's Arete keys.
//
// Which copies are kept, and when one is due, are pure rules in src/domain/backup.ts.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { DatabaseSync } from "node:sqlite";
import { backupDue, backupName, backupsToKeep, parseBackupName } from "../src/domain/backup";
import { clearMissingPaths, machineKind, newerCopyElsewhere, readMadeBy, versionProblem, type MachineKind, type MadeBy } from "../src/domain/backupMove";

export const BACKUP_DIR = "Praxis backups";
const MANIFEST = "backup.json";
const CONFIG = "praxis.config.json";
const HISTORY = "praxis.history.sqlite";
/** Arete's database and settings (without keys), in the combined app; inside a copy they sit in arete/. */
const AR_DB = "arete/arete.sqlite";
const AR_SETTINGS = "arete/settings.json";
const FILES = [CONFIG, HISTORY, AR_DB, AR_SETTINGS];
/** Arete's settings that hold a folder on this computer (emptied after a restore when it isn't here). */
const ARETE_PATH_SETTINGS = ["vaultPath"] as const;
/** Safety copies made just before a restore, in Praxis's own data folder; the newest few are kept. */
const BEFORE_RESTORE = "before-restore";
const KEEP_BEFORE_RESTORE = 3;

export interface BackupSettings {
  folder: string | null; lastAt: number | null; lastError: string | null;
  /** 5.19: this computer's random id; when the copy last restored here was made; a newer copy you kept your data over. */
  machine?: string; restoredAt?: number | null; keptOver?: number | null;
}
/** 5.19: `machine`, `kind` and `version` say which computer and Praxis made it; missing on older copies. */
export interface BackupInfo extends MadeBy { name: string; at: number; bytes: number; files: string[] }
interface Manifest extends MadeBy { app: "praxis"; made: string; files: Record<string, { bytes: number; sha256: string }> }
/** 5.19: settings that hold a folder on this computer; emptied after a restore when the folder isn't here. (The wallpaper's
 *  mottos folder is left alone: the wallpaper is Windows only, and clearing it on a Mac would lose it on the way home.) */
const PATH_SETTINGS = ["vault.path"] as const;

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

/** Arete's settings as they go into a copy: everything but the keys. Null if the text isn't readable settings. */
export function areteSettingsForBackup(text: string): string | null {
  try {
    const s: unknown = JSON.parse(text);
    if (!s || typeof s !== "object" || Array.isArray(s)) return null;
    const { secrets: _keys, ...rest } = s as Record<string, unknown>;
    return JSON.stringify(rest, null, 2);
  } catch { return null; }
}

/** Writes one copy of the data in `dataDir` into `root` (made if needed). Returns what was written. `areteDir` is where
 *  the combined app keeps Arete's data; its database and settings (without keys) are copied too when they're there. */
export function writeBackup(root: string, files: { configFile: string; historyFile: string; areteDir?: string | undefined }, at: Date, madeBy: MadeBy = {}): BackupInfo {
  fs.mkdirSync(root, { recursive: true });
  const name = backupName(at);
  const final = path.join(root, name);
  if (fs.existsSync(final)) throw new Error("A copy was made a moment ago.");
  const tmp = path.join(root, `.partial-${name}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp);
  try {
    const manifest: Manifest = { app: "praxis", made: at.toISOString(), ...madeBy, files: {} };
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
    if (files.areteDir && fs.existsSync(path.join(files.areteDir, "arete.sqlite"))) {
      fs.mkdirSync(path.join(tmp, "arete"));
      // Arete saves its database whole, through a temporary file and a rename, so the file is always one whole save.
      fs.copyFileSync(path.join(files.areteDir, "arete.sqlite"), path.join(tmp, AR_DB));
      let text: string | null = null;
      try { text = fs.readFileSync(path.join(files.areteDir, "settings.json"), "utf8"); } catch { /* no settings yet */ }
      const kept = text === null ? null : areteSettingsForBackup(text);
      if (kept !== null) fs.writeFileSync(path.join(tmp, AR_SETTINGS), kept);
    }
    for (const f of FILES) {
      const p = path.join(tmp, f);
      if (fs.existsSync(p)) manifest.files[f] = { bytes: fs.statSync(p).size, sha256: sha256(p) };
    }
    if (!Object.keys(manifest.files).length) throw new Error("There's nothing to copy yet.");
    fs.writeFileSync(path.join(tmp, MANIFEST), JSON.stringify(manifest, null, 2) + "\n");
    fs.renameSync(tmp, final);
    return { name, at: +at, bytes: Object.values(manifest.files).reduce((s, f) => s + f.bytes, 0), files: Object.keys(manifest.files), ...madeBy };
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

function readManifest(dir: string): Manifest | null {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), "utf8")) as Manifest;
    if (m?.app !== "praxis" || !m.files || typeof m.files !== "object") return null;
    for (const f of Object.keys(m.files)) if (!FILES.includes(f)) return null;
    return { app: m.app, made: m.made, files: m.files, ...readMadeBy(m) };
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
    out.push({ name, at: +at, bytes: Object.values(m.files).reduce((s, f) => s + (Number(f.bytes) || 0), 0), files: Object.keys(m.files), ...readMadeBy(m) });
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
  if (m.files[AR_SETTINGS]) {
    try {
      const c: unknown = JSON.parse(fs.readFileSync(path.join(dir, AR_SETTINGS), "utf8"));
      if (!c || typeof c !== "object" || Array.isArray(c)) return "Arete's settings in that backup can't be read.";
    } catch { return "Arete's settings in that backup can't be read."; }
  }
  if (m.files[AR_DB]) {
    const head = Buffer.alloc(16);
    const fd = fs.openSync(path.join(dir, AR_DB), "r");
    try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
    if (head.toString("latin1") !== "SQLite format 3\0") return "Arete's database in that backup is damaged.";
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
  /** 5.21, the combined app: where Arete's data lives that Praxis keeps; saving the open engine before a copy, and closing
   *  it without saving before a restore puts a copy's files in its place (it opens again on its next call). */
  arete?: { dir: string; save(): void; drop(): void };
  /** 5.19: this Praxis's version (the desktop app passes it) and the computer's platform, written into each copy. */
  appVersion?: string;
  platform?: string;
  /** Whether a folder exists here (a restore empties settings that name one that doesn't). */
  exists?: (p: string) => boolean;
  now?: () => Date;
  log?: (msg: string) => void;
}

export function createBackups(deps: BackupDeps) {
  const now = deps.now || (() => new Date());
  const log = deps.log || ((m: string) => console.warn(m));
  const stateFile = path.join(deps.dataDir, "praxis.backup.json");
  const files = { configFile: deps.configFile, historyFile: deps.historyFile, areteDir: deps.arete?.dir };

  const appVersion = deps.appVersion || "";
  const here: MachineKind = machineKind(deps.platform || process.platform);
  const exists = deps.exists || ((p: string) => fs.existsSync(p));

  // Kept in its own file, not the settings: a restore brings back old settings, and it mustn't bring back an old folder,
  // nor (5.19) this computer's id or when it last restored.
  function read(): BackupSettings {
    try {
      const s = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
      return {
        folder: typeof s.folder === "string" && s.folder ? s.folder : null, lastAt: num(s.lastAt), lastError: typeof s.lastError === "string" ? s.lastError : null,
        ...(typeof s.machine === "string" && /^[a-f0-9]{8,64}$/.test(s.machine) ? { machine: s.machine } : {}),
        restoredAt: num(s.restoredAt), keptOver: num(s.keptOver),
      };
    } catch { return { folder: null, lastAt: null, lastError: null }; }
  }
  function write(s: BackupSettings) {
    const tmp = stateFile + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ ...s, machine: s.machine ?? read().machine }, null, 2) + "\n");
    fs.renameSync(tmp, stateFile);
  }
  /** This computer's id, made the first time it's needed. */
  function machine(): string {
    const s = read();
    if (s.machine) return s.machine;
    const id = crypto.randomBytes(8).toString("hex");
    write({ ...s, machine: id });
    return id;
  }
  const madeBy = (): MadeBy => ({ machine: machine(), kind: here, ...(appVersion ? { version: appVersion } : {}) });
  const root = (s = read()) => (s.folder ? path.join(s.folder, BACKUP_DIR) : null);
  /** 5.19: the copy your other computer made after anything this one has done: restore it, or keep what's here. */
  function pending(s = read()): BackupInfo | null {
    const r = root(s);
    if (!r) return null;
    const since = Math.max(s.lastAt ?? -Infinity, s.restoredAt ?? -Infinity, s.keptOver ?? -Infinity);
    return newerCopyElsewhere(listBackups(r), machine(), Number.isFinite(since) ? since : null);
  }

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
      try { deps.arete?.save(); } catch (e) { log(`backup: Arete's engine couldn't save first (${errText(e)})`); }
      const backup = writeBackup(r, files, now(), madeBy());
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

  /** Makes the nightly copy if one is due. Called every so often; does nothing without a folder. 5.19: nor while your
   *  other computer's newer copy waits to be restored or set aside: a copy of this computer's older data, made after it,
   *  would bury it (a Mac just set up would otherwise copy its empty settings over your PC's). */
  function tick() {
    const s = read();
    if (!s.folder || !backupDue(s.lastAt, now()) || pending(s)) return null;
    return run();
  }

  return {
    stateFile,
    state() {
      const s = read();
      const r = root(s);
      return { folder: s.folder, lastAt: s.lastAt, lastError: s.lastError, backupDir: r, backups: r ? listBackups(r) : [], here, newerCopy: pending(s) };
    },
    pending: () => pending(),
    /** 5.19: keep this computer's data: the newer copy stops being offered, and nightly copies start again. */
    keepThisData() {
      const s = read();
      const copy = pending(s);
      if (copy) write({ ...s, keptOver: copy.at });
    },
    setFolder(folder: string | null) {
      if (folder !== null) {
        const bad = checkBackupFolder(folder, deps.dataDir);
        if (bad) throw new Error(bad);
      }
      write({ ...read(), folder: folder === null ? null : path.resolve(folder), lastAt: null, lastError: null });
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
      const m = readManifest(dir);
      const tooNew = appVersion ? versionProblem(m?.version, appVersion) : null;
      if (tooNew) throw new Error(tooNew);
      const bad = verifyBackup(dir);
      if (bad || !m) throw new Error(bad || "That isn't a Praxis backup.");
      deps.hold(true);
      try { return swapIn(dir, m); }
      catch (e) { deps.hold(false); throw e; }
    },
  };

  function swapIn(dir: string, m: Manifest) {
    const name = path.basename(dir);
    const safetyRoot = path.join(deps.dataDir, BEFORE_RESTORE);
    let safety: BackupInfo | null = null;
    try { deps.arete?.save(); } catch { /* the safety copy takes what's on disk */ }
    if (fs.existsSync(deps.configFile) || fs.existsSync(deps.historyFile)) {
      safety = writeBackup(safetyRoot, files, now());
      pruneBackups(safetyRoot, (t) => new Set([...t].sort((a, b) => b - a).slice(0, KEEP_BEFORE_RESTORE)));
    }
    // The settings: written whole, then swapped in.
    if (m.files[CONFIG]) {
      // 5.19: a folder the other computer had (a G:\ vault on a Mac) is emptied, to be asked for again.
      const text = fs.readFileSync(path.join(dir, CONFIG), "utf8");
      let out = text;
      try {
        const parsed: unknown = JSON.parse(text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const { settings, cleared } = clearMissingPaths(parsed as Record<string, unknown>, PATH_SETTINGS, exists);
          if (cleared.length) { out = JSON.stringify(settings, null, 2); log(`restore: folders not on this computer cleared (${cleared.join(", ")})`); }
        }
      } catch { /* verifyBackup has read it; leave it exactly as it was */ }
      fs.writeFileSync(deps.configFile + ".restoring", out);
      fs.renameSync(deps.configFile + ".restoring", deps.configFile);
    }
    // The database: the store has closed it; its -wal and -shm belong to the file being replaced, so they go too.
    for (const ext of ["-wal", "-shm"]) fs.rmSync(deps.historyFile + ext, { force: true });
    if (m.files[HISTORY]) {
      fs.copyFileSync(path.join(dir, HISTORY), deps.historyFile + ".restoring");
      fs.renameSync(deps.historyFile + ".restoring", deps.historyFile);
    } else fs.rmSync(deps.historyFile, { force: true });   // a copy made where there was no database: history is in its settings
    // Arete's side, when the copy has it: the engine closes without saving, the keys on this computer stay.
    if (m.files[AR_DB] && deps.arete) {
      const dirA = deps.arete.dir;
      deps.arete.drop();
      fs.mkdirSync(dirA, { recursive: true });
      if (m.files[AR_SETTINGS]) {
        let keys: unknown;
        try { keys = (JSON.parse(fs.readFileSync(path.join(dirA, "settings.json"), "utf8")) as Record<string, unknown>).secrets; } catch { keys = undefined; }
        const fromCopy = JSON.parse(fs.readFileSync(path.join(dir, AR_SETTINGS), "utf8")) as Record<string, unknown>;
        const { settings: restored, cleared } = clearMissingPaths(fromCopy, ARETE_PATH_SETTINGS, exists);
        if (cleared.length) log(`restore: Arete's folders not on this computer cleared (${cleared.join(", ")})`);
        const out = path.join(dirA, "settings.json");
        fs.writeFileSync(out + ".restoring", JSON.stringify(keys === undefined ? restored : { ...restored, secrets: keys }, null, 2));
        fs.renameSync(out + ".restoring", out);
      }
      const db = path.join(dirA, "arete.sqlite");
      fs.copyFileSync(path.join(dir, AR_DB), db + ".restoring");
      fs.renameSync(db + ".restoring", db);
    }
    write({ ...read(), restoredAt: Date.parse(m.made) || parseBackupName(name)?.getTime() || null });
    log(`restored a backup from ${new Date(+parseBackupName(name)!).toISOString()}${m.kind ? ` made on ${m.kind}` : ""}`);
    return { safetyCopy: safety ? path.join(safetyRoot, safety.name) : "" };
  }
}
export type Backups = ReturnType<typeof createBackups>;
