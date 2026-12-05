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
import { buildOps, callOp, OpRefused, OP_KINDS, type OpName } from "../arete/src/main/ops.ts";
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
  /** Praxis's Obsidian vault (Settings → Vault): the engine's reading notes go there, never to a vault of its own. */
  vaultPath: () => string | null;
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
  /** Runs one operation by name with the arguments a page sent; look-only refuses every write (OpRefused, 403). */
  call(name: string, args: unknown[], lookOnly: boolean): Promise<unknown>;
  /** The status a call was refused with before it ran (no such operation, bad arguments, look-only), or null if it ran and failed. */
  refused(e: unknown): 400 | 403 | 404 | null;
  /**
   * How many times Arete's data may have changed since the engine opened: each change its host is told of and each
   * operation that writes. The window reads it (GET /api/arete/engine) and reads the engine again when it moves.
   */
  changes(): number;
  /** Saves the database now and closes it. */
  close(): void;
}

export async function startArete(o: AreteHostOptions): Promise<AreteEngine> {
  const dir = path.join(o.dataDir, "arete");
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
  };
  const settings = new Settings(path.join(dir, "settings.json"), host.keys, { todoist: o.todoistToken });
  const engine: Engine = { repo: new Repo(store), settings, host };
  const ops = buildOps(engine);
  let closed = false;
  return {
    call: async (name, args, lookOnly) => {
      let refused = false;
      try { return await callOp(ops, name, args, { lookOnly }); }
      // As Arete's own window does (its ipc.ts): every failure goes in arete.log, which keeps to Arete's privacy rules.
      catch (e) { refused = e instanceof OpRefused; log("action", name.slice(0, 40), "FAILED", e); throw e; }
      // A write that ran counts even when it failed part way: what it did before failing is worth reading again.
      finally { if (!refused && writes(name)) changes++; }
    },
    refused: (e) => (e instanceof OpRefused ? e.status : null),
    changes: () => changes,
    close: () => { if (!closed) { closed = true; store.close(); } },
  };
}
