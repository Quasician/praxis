// Arete's engine inside Praxis's server: the combined app (docs/adr/0004). The same engine Arete's own window runs
// (arete/src/main: its database, settings and every operation in ops.ts), hosted here instead, with its data in
// <data folder>/arete/, or look-only on a fresh copy of the installed Arete's data in <data folder>/arete-look/. app.ts
// imports this file only when the combined switch is on, so a Praxis with it off runs none of it. It runs Arete's syncs
// and timers (Hevy, Concept2, Garmin, Withings, the habit pass in Todoist) only once you have moved Arete in and the
// Arete you have installed has stepped aside (server/areteOwner.ts); until then that Arete owns them. It writes no
// bridge file.
import fs from "fs";
import path from "path";
import { Store } from "../arete/src/main/db.ts";
import { Repo } from "../arete/src/main/repo.ts";
import { Settings } from "../arete/src/main/settings.ts";
import { initLog, log } from "../arete/src/main/log.ts";
import { buildOps, callOp, OpRefused, OP_KINDS, type OpName } from "../arete/src/main/ops.ts";
import type { Engine, Host, KeyVault } from "../arete/src/main/host.ts";
import type { HandoverSecret } from "../arete/src/shared/owner.ts";
import { morningLook, runSync } from "../arete/src/main/engine.ts";

export interface AreteHostOptions {
  /** Praxis's data folder; Arete's data goes in its arete/ folder. */
  dataDir: string;
  appVersion: string;
  packaged: boolean;
  /** sql.js's sql-wasm.wasm (copied next to the server by scripts/build-node.mjs). */
  wasmFile: string;
  /** Encrypts Arete's keys at rest: safeStorage, from the desktop app. `npm run serve` has none, so keys are refused there. */
  keys?: KeyVault;
  /** Opens a link the one way Praxis does (electron/open.ts's openExternal); absent outside the desktop app. */
  openLink?: (url: string) => Promise<void>;
  /** Praxis's Todoist token: the engine uses Praxis's connection, never a Todoist key of its own. */
  todoistToken: () => string | null;
  /** Praxis's Obsidian vault (Settings → Vault): the engine's reading notes go there, never to a vault of its own. */
  vaultPath: () => string | null;
  /**
   * Look-only: the engine opens a fresh copy of the installed Arete's data (sourceDir) in <data folder>/arete-look/,
   * made each time it starts, and only reads. The data Praxis will own after moving in (<data folder>/arete/) isn't
   * touched.
   */
  lookOnly: boolean;
  /** The installed Arete's data folder (%APPDATA%/Arete, ~/Library/Application Support/Arete). */
  sourceDir?: string;
  /**
   * Whether Praxis makes Arete's outside writes now (moved in, and Arete has stepped aside). While it doesn't, the
   * engine's host is quiet: no sync, no habit pass. Absent means it does (development and the checks).
   */
  owns?: () => boolean;
  /** Runs Arete's syncs on their own: soon after opening, then hourly, and the morning look for last night's sleep. */
  timers?: boolean;
}

/** How often the moved-in engine syncs, as Arete itself does; and how often it looks for last night's sleep. */
const SYNC_EVERY_MS = 60 * 60_000, FIRST_SYNC_MS = 10_000, MORNING_EVERY_MS = 15 * 60_000;

/** When the installed Arete last saved its database (ms), or null when there is none. */
export function areteSavedAt(from: string | undefined): number | null {
  if (!from) return null;
  try { return fs.statSync(path.join(from, "arete.sqlite")).mtimeMs; } catch { return null; }
}

/**
 * Copies the installed Arete's database and settings into `to`, replacing what was there: the settings without their
 * keys (encrypted by Arete's own key vault, which Praxis can't open, and never needed to look). Arete saves each file
 * whole through a temporary file and a rename, so a copy is never half a save. Says whether there was a database.
 */
export function copyAreteData(from: string | undefined, to: string): boolean {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  if (!from) return false;
  const db = path.join(from, "arete.sqlite");
  if (!fs.existsSync(db)) return false;
  fs.copyFileSync(db, path.join(to, "arete.sqlite"));
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(from, "settings.json"), "utf8")) as Record<string, unknown>;
    delete settings["secrets"];
    fs.writeFileSync(path.join(to, "settings.json"), JSON.stringify(settings, null, 2));
  } catch { /* no settings yet, or unreadable: the engine starts from its defaults */ }
  return true;
}

/**
 * Moving in: Arete's data, copied from the installed Arete (`from`) into <data folder>/arete/, which Praxis owns from
 * then on. Keys stay behind (Arete's vault can't be opened here); the keys you already pasted into Praxis are kept.
 * What Praxis had before is kept once in arete-before-move-in/. With no Arete on this computer, or when Praxis's own copy
 * is the newer, what Praxis has stays.
 * Never changes the installed Arete's files. Says whether Arete's data was copied.
 */
export function moveAreteData(from: string | undefined, dataDir: string): boolean {
  if (!from || !fs.existsSync(path.join(from, "arete.sqlite"))) return false;
  const to = path.join(dataDir, "arete"), before = path.join(dataDir, "arete-before-move-in");
  // Praxis's own is newer (you took Arete back but changed nothing there, or restored a newer backup): it stays.
  const mtime = (f: string) => { try { return fs.statSync(f).mtimeMs; } catch { return -Infinity; } };
  if (mtime(path.join(to, "arete.sqlite")) >= mtime(path.join(from, "arete.sqlite"))) return false;
  let keys: unknown = null;
  try { keys = (JSON.parse(fs.readFileSync(path.join(to, "settings.json"), "utf8")) as Record<string, unknown>)["secrets"] ?? null; } catch { /* none yet */ }
  if (fs.existsSync(to)) {
    fs.rmSync(before, { recursive: true, force: true });
    fs.renameSync(to, before);
  }
  copyAreteData(from, to);
  if (keys && typeof keys === "object") {
    const file = path.join(to, "settings.json");
    let settings: Record<string, unknown> = {};
    try { settings = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>; } catch { /* Arete had none */ }
    fs.writeFileSync(file, JSON.stringify({ ...settings, secrets: keys }, null, 2));
  }
  return true;
}

/** Whether an operation changes something (OP_KINDS); an unknown name is refused before it runs anyway. */
const writes = (name: string) => Object.hasOwn(OP_KINDS, name) && OP_KINDS[name as OpName] === "write";

/** No vault: available() says so, and Arete's settings refuse a key rather than keep it in the clear. */
const NO_VAULT: KeyVault = {
  available: () => false,
  encrypt: () => { throw new Error("No key vault here."); },
  decrypt: () => { throw new Error("No key vault here."); },
};

export interface AreteEngine {
  /**
   * Started look-only (on a fresh copy of Arete's data); whether that copy found Arete's data; and when the installed
   * Arete had last saved it (ms), so a newer save can be copied again.
   */
  info: { lookOnly: boolean; found: boolean; savedAt: number | null };
  /** Runs one operation by name with the arguments a page sent; look-only refuses every write (OpRefused, 403). */
  call(name: string, args: unknown[], lookOnly: boolean): Promise<unknown>;
  /** The status a call was refused with before it ran (no such operation, bad arguments, look-only), or null if it ran and failed. */
  refused(e: unknown): 400 | 403 | 404 | null;
  /**
   * How many times Arete's data may have changed since the engine opened: each change its host is told of and each
   * operation that writes. The window reads it (GET /api/arete/engine) and reads the engine again when it moves.
   */
  changes(): number;
  /**
   * Keeps keys the Arete on this computer handed over (POST /api/arete/keys), each on its own: a key already here, an
   * empty one or one that won't save is skipped, never stopping the rest. Server only, not an operation: the window can't
   * set the Withings sign-in token (Arete keeps that one itself), but the token Arete hands over is kept here.
   * Says which were kept and which failed (names only).
   */
  keepKeys(keys: Partial<Record<HandoverSecret, string>>, want: readonly HandoverSecret[]): { saved: HandoverSecret[]; failed: HandoverSecret[] };
  /** Saves the database now and closes it. */
  close(): void;
  /** Saves the database now (before a backup copies it). Look-only saves only its own copy. */
  save(): void;
  /** Closes without saving anything more (before a restore puts a backup's files in place). */
  drop(): void;
}

export async function startArete(o: AreteHostOptions): Promise<AreteEngine> {
  const dir = path.join(o.dataDir, o.lookOnly ? "arete-look" : "arete");
  const savedAt = o.lookOnly ? areteSavedAt(o.sourceDir) : null;
  const found = o.lookOnly ? copyAreteData(o.sourceDir, dir) : fs.existsSync(path.join(dir, "arete.sqlite"));
  initLog(dir);
  const store = await Store.open(path.join(dir, "arete.sqlite"), o.wasmFile);
  let changes = 0;
  const host: Host = {
    version: o.appVersion,
    packaged: o.packaged,
    dataDir: dir,
    keys: o.keys ?? NO_VAULT,
    openExternal: o.openLink ?? (() => Promise.reject(new Error("Links open from the Praxis desktop app."))),
    // Praxis's own reminders take these over in a later step; until then the engine here announces nothing.
    canNotify: () => false,
    notify: () => undefined,
    changed: () => void changes++,
    updateStatus: () => null,
    vaultPath: o.vaultPath,
    quiet: () => !(o.owns?.() ?? true),
  };
  const settings = new Settings(path.join(dir, "settings.json"), host.keys, { todoist: o.todoistToken });
  const engine: Engine = { repo: new Repo(store), settings, host };
  const ops = buildOps(engine);
  let closed = false;
  // Moved in: Praxis syncs Arete's side itself now, as Arete did (its syncs never throw; a failure is recorded and shown).
  const timers: NodeJS.Timeout[] = [];
  if (o.timers && !o.lookOnly) {
    const sync = () => { if (!closed) void runSync(engine).catch(() => undefined); };
    timers.push(setTimeout(sync, FIRST_SYNC_MS), setInterval(sync, SYNC_EVERY_MS),
      setInterval(() => { if (!closed) void morningLook(engine).catch(() => undefined); }, MORNING_EVERY_MS));
    for (const t of timers) t.unref?.();
  }
  const stop = () => { for (const t of timers) clearTimeout(t); };
  return {
    info: { lookOnly: o.lookOnly, found, savedAt },
    // A look-only engine stays look-only, whatever a call asks.
    call: async (name, args, lookOnly) => {
      let refused = false;
      try { return await callOp(ops, name, args, { lookOnly: lookOnly || o.lookOnly }); }
      // As Arete's own window does (its ipc.ts): every failure goes in arete.log, which keeps to Arete's privacy rules.
      catch (e) { refused = e instanceof OpRefused; log("action", name.slice(0, 40), "FAILED", e); throw e; }
      // A write that ran counts even when it failed part way: what it did before failing is worth reading again.
      finally { if (!refused && writes(name)) changes++; }
    },
    refused: (e) => (e instanceof OpRefused ? e.status : null),
    keepKeys: (keys, want) => {
      const saved: HandoverSecret[] = [], failed: HandoverSecret[] = [];
      if (o.lookOnly) return { saved, failed };
      for (const name of want) {
        const value = keys[name]?.trim();
        if (!value || settings.getSecret(name)) continue;
        try { settings.setSecret(name, value); saved.push(name); }
        catch (e) { failed.push(name); log("keys handed over", name, "FAILED", e); }
      }
      if (saved.length) changes++;
      return { saved, failed };
    },
    changes: () => changes,
    close: () => { stop(); if (!closed) { closed = true; store.close(); } },
    save: () => { if (!closed) store.saveNow(); },
    drop: () => { stop(); if (!closed) { closed = true; store.hold(true); settings.hold(true); store.close(); } },
  };
}
