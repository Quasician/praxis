// Where Praxis keeps your data on disk:
//   .env                → your Todoist API token (and Anthropic API key, if you added one)
//   praxis.config.json  → areas, planner settings, calendars and the rest of your settings
//   praxis.history.sqlite → every day's record, your weekly reviews and your letters (server/historyDb.ts)
// In the desktop app this folder is %APPDATA%/Praxis; when run from source it's the project folder.
import fs from "fs";
import path from "path";
import { migrate } from "./migrate";
import { MOVED_KEYS, backupSettings, isPlainObject, openHistoryDb, type HistoryDb, type MovedKey } from "./historyDb";

export type Config = Record<string, unknown> & { calendars?: CalendarConfig[] };
export interface CalendarConfig { id: string; name: string; url: string; color: string; enabled?: boolean }

export function createStore(dataDir: string) {
  fs.mkdirSync(dataDir, { recursive: true });
  const envFile = path.join(dataDir, ".env");
  const configFile = process.env.PRAXIS_CONFIG || path.join(dataDir, "praxis.config.json");

  function readEnv(): Record<string, string> {
    const out: Record<string, string> = {};
    try {
      for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
      }
    } catch { /* no file yet */ }
    return out;
  }
  function writeEnv(values: Record<string, string | undefined>) {
    const lines = Object.entries(values).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`);
    fs.writeFileSync(envFile, lines.join("\n") + "\n", { mode: 0o600 });
  }

  // The history database sits next to the settings file. It's opened the first time it's needed: reading settings
  // when there's no database yet doesn't create one.
  const historyFile = path.join(path.dirname(configFile), "praxis.history.sqlite");
  let opened: HistoryDb | null | undefined;
  // Held while a backup is being restored: the database is closed and nothing is written until it's let go.
  let held = false;
  function historyDb(create: boolean): HistoryDb | null {
    if (held) return null;
    if (opened !== undefined) return opened;
    if (!create && !fs.existsSync(historyFile)) return null;
    return (opened = openHistoryDb(historyFile));
  }
  function writeSettings(cfg: Config) {
    if (held) return;
    // Write to a temp file first so a crash mid-write can't corrupt your settings.
    const tmp = configFile + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + "\n");
    fs.renameSync(tmp, configFile);
  }

  let env = readEnv();
  function setSecret(name: string, value: string | null) {
    const { [name]: _old, ...rest } = env;
    env = value ? { ...rest, [name]: value } : rest;
    writeEnv(env);
  }
  return {
    dataDir,
    configFile,
    historyFile,
    /** Stops all writes and closes the history database (a backup is being restored), or lets them go again. */
    hold(on: boolean) {
      held = on;
      if (on) { opened?.close(); opened = undefined; }
    },
    /** The log of changes made to tasks, for undo; null while there is no database to keep it in. */
    changeLog: (create = true) => historyDb(create)?.changes ?? null,
    getToken: () => process.env.TODOIST_TOKEN || env.TODOIST_TOKEN || "",
    setToken(token: string | null) { setSecret("TODOIST_TOKEN", token); },
    getClaudeKey: () => process.env.ANTHROPIC_API_KEY || env.ANTHROPIC_API_KEY || "",
    setClaudeKey(key: string | null) { setSecret("ANTHROPIC_API_KEY", key); },
    /** Your settings, upgraded to this version's shape if an older Praxis wrote them (server/migrate.ts), with your
     *  history, reviews and letters joined in from the history database.
     *  A file that can't be read as settings is moved aside (never overwritten) and Praxis starts from empty settings. */
    readConfig(): Config {
      let text: string | null = null;
      try { text = fs.readFileSync(configFile, "utf8"); } catch { /* no file yet */ }
      let settings: Config = {}, readable = false;
      if (text !== null) {
        let raw: unknown;
        try { raw = JSON.parse(text); } catch { raw = null; }
        if (isPlainObject(raw)) { settings = raw as Config; readable = true; }
        else {
          const aside = configFile.replace(/\.json$/, "") + `.unreadable-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
          try { fs.renameSync(configFile, aside); } catch { /* leave it where it is */ }
          console.warn(`Settings file couldn't be read; moved it to ${aside}`);
        }
      }
      let changed = false;
      // History still in the settings file (the first start after updating, or written by an older Praxis after going
      // back a version) moves into the database. A copy of the file is kept first; nothing leaves the file until the
      // database has it. Entries from the file win over the database's, since the file's are the newer.
      const legacy = MOVED_KEYS.filter((k) => isPlainObject(settings[k]));
      const db = legacy.length ? historyDb(true) : historyDb(false);
      if (db && legacy.length) {
        try {
          const copy = backupSettings(configFile);
          db.merge(Object.fromEntries(legacy.map((k) => [k, settings[k]])));
          settings = Object.fromEntries(Object.entries(settings).filter(([k]) => !legacy.includes(k as MovedKey)));
          changed = true;
          console.warn(`Moved your ${legacy.join(", ")} into ${historyFile}; the settings file as it was is kept at ${copy}`);
        } catch (e) {
          console.warn(`Couldn't move your history into the database yet (${(e as Error).message}); it stays in the settings file.`);
        }
      }
      if (readable) {
        const m = migrate(settings);
        settings = m.config as Config;
        if (m.changed || changed) {
          try { writeSettings(settings); } catch { /* still usable this session; tried again next time */ }
        }
      }
      return { ...settings, ...(db ? db.read() : {}) };
    },
    /** Saves everything: your history, reviews and letters to the database (only the entries that changed), the rest to
     *  the settings file. Without the database (no SQLite in this Node) all of it goes to the settings file, as before. */
    writeConfig(cfg: Config) {
      if (held) { console.warn("Not saved: a backup is being restored."); return; }
      const db = historyDb(true);
      if (!db) return writeSettings(cfg);
      const maps: Partial<Record<MovedKey, Record<string, unknown>>> = {};
      const settings: Config = {};
      for (const [k, v] of Object.entries(cfg)) {
        if ((MOVED_KEYS as readonly string[]).includes(k) && isPlainObject(v)) maps[k as MovedKey] = v;
        else settings[k] = v;
      }
      db.write(maps);   // first, so the settings file never says less than the database has
      writeSettings(settings);
    },
  };
}
export type Store = ReturnType<typeof createStore>;
