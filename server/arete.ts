// Arete's engine inside Praxis's server: the combined app (docs/adr/0004). The same engine Arete's own window runs
// (arete/src/main: its database, settings and every operation in ops.ts), hosted here instead, with its data in
// <data folder>/arete/. app.ts imports this file only when the combined switch is on, so a Praxis with it off runs none
// of it. For now it runs no syncs, timers or bridge of its own: the Arete you have installed still owns those (and
// every write to Todoist and Hevy) until the move-in step hands them over.
import path from "path";
import { Store } from "../arete/src/main/db.ts";
import { Repo } from "../arete/src/main/repo.ts";
import { Settings } from "../arete/src/main/settings.ts";
import { initLog, log } from "../arete/src/main/log.ts";
import { buildOps, callOp, OpRefused } from "../arete/src/main/ops.ts";
import { runHabitSync, runSync } from "../arete/src/main/engine.ts";
import { connectInProcess, type InProcessBridge } from "../arete/src/main/bridge.ts";
import type { Engine, Host, KeyVault } from "../arete/src/main/host.ts";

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
}

/** No vault: available() says so, and Arete's settings refuse a key rather than keep it in the clear. */
const NO_VAULT: KeyVault = {
  available: () => false,
  encrypt: () => { throw new Error("No key vault here."); },
  decrypt: () => { throw new Error("No key vault here."); },
};

export interface AreteEngine {
  /** Runs one operation by name with the arguments a page sent; look-only refuses every write (OpRefused, 403). */
  call(name: string, args: unknown[], lookOnly: boolean): Promise<unknown>;
  /** The status a call was refused with before it ran (no such operation, bad arguments, look-only), or null if it ran and failed. */
  refused(e: unknown): 400 | 403 | 404 | null;
  /**
   * The bridge without files (only when the switch is "on"): Arete's side of the day for Praxis's window, and Praxis's
   * side handed straight to the engine, which follows it as Arete's own window follows Praxis's file.
   */
  bridge(): InProcessBridge;
  /** Saves the database now and closes it. */
  close(): void;
}

export async function startArete(o: AreteHostOptions): Promise<AreteEngine> {
  const dir = path.join(o.dataDir, "arete");
  initLog(dir);
  const store = await Store.open(path.join(dir, "arete.sqlite"), o.wasmFile);
  const host: Host = {
    version: o.appVersion,
    packaged: o.packaged,
    dataDir: dir,
    keys: o.keys ?? NO_VAULT,
    openExternal: o.openLink ?? (() => Promise.reject(new Error("Links open from the Praxis desktop app."))),
    // Praxis's own reminders take these over in a later step; until then the engine here announces nothing.
    canNotify: () => false,
    notify: () => undefined,
    changed: () => undefined,
    updateStatus: () => null,
  };
  const settings = new Settings(path.join(dir, "settings.json"), host.keys, { todoist: o.todoistToken });
  const engine: Engine = { repo: new Repo(store), settings, host };
  const ops = buildOps(engine);
  let closed = false, bridge: InProcessBridge | null = null;
  return {
    call: async (name, args, lookOnly) => {
      try { return await callOp(ops, name, args, { lookOnly }); }
      // As Arete's own window does (its ipc.ts): every failure goes in arete.log, which keeps to Arete's privacy rules.
      catch (e) { log("action", name.slice(0, 40), "FAILED", e); throw e; }
    },
    bridge: () => (bridge ??= connectInProcess({
      repo: engine.repo, settings, appVersion: o.appVersion,
      sync: () => runSync(engine), habitSync: () => runHabitSync(engine),
    })),
    refused: (e) => (e instanceof OpRefused ? e.status : null),
    close: () => { if (!closed) { closed = true; store.close(); } },
  };
}
