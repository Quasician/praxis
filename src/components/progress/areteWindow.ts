// The combined app's Progress tab shows Arete's own screens (arete/src/renderer/src/pages). They call `window.arete`,
// which in Arete is its preload's bridge to the main process; here every call goes to Arete's engine in Praxis's
// server instead (POST /api/arete/op/<name>, src/data/areteEngine.ts). This file must be imported before any of those
// screens, because Arete's api.ts reads `window.arete` once when it loads.
import type { AreteApi, SyncReport, UpdateStatus } from "../../../arete/src/shared/types";
import { OP_KINDS, type OpName } from "../../../arete/src/shared/ipcArgs";
import { areteOp, engineOn } from "../../data/areteEngine";
import { endSickDay, takeSickDay } from "../../data/sick";
import { queryClient, qk } from "../../data/queries";
import type { Task } from "../../lib/types";

/** Called when the engine's change counter moves (a sync finished, or a change made anywhere). */
const synced = new Set<(report: SyncReport) => void>();
/** Tells Arete's screens that something changed, the way Arete's main process does after a sync. */
export function areteSynced(): void {
  const report = { at: new Date().toISOString(), results: [] } as unknown as SyncReport;
  for (const cb of synced) cb(report);
}

/** What the parts that belong to Arete's own window (its updater, backups, diagnostics) answer here. */
const elsewhere = (what: string) => Promise.reject(new Error(`${what} is in Praxis's Settings now.`));
const shell: Partial<AreteApi> = {
  getUpdateStatus: () => Promise.resolve<UpdateStatus>({ state: "unavailable" }),
  checkForUpdates: () => Promise.resolve<UpdateStatus>({ state: "unavailable" }),
  installUpdate: () => elsewhere("Updating"),
  onUpdateStatus: () => () => undefined,
  importWithings: () => elsewhere("Importing a Withings file"),
  copyDiagnostics: () => elsewhere("Copy diagnostics"),
  getBackups: () => elsewhere("Backups"),
  setBackupFolder: () => elsewhere("Backups"),
  chooseBackupFolder: () => elsewhere("Backups"),
  backUpNow: () => elsewhere("Backups"),
  keepThisData: () => elsewhere("Backups"),
  restoreBackup: () => elsewhere("Restoring"),
  // Arete's "moved into Praxis" banner belongs to its own window; inside Praxis there is nothing to hand back.
  ownerState: () => Promise.resolve({ quiet: false, since: null }),
  useAreteAgain: () => Promise.resolve({ quiet: false, since: null }),
  // One sick day: Arete's Sick today button takes Praxis's (the plan cleared, today's tasks moved on), which tells the
  // engine when it's on, and the installed Arete through the bridge file when look-only.
  setSickDay: async (on) => {
    await (on ? takeSickDay(queryClient.getQueryData<Task[]>(qk.today) ?? []) : endSickDay());
    return engineOn() ? areteOp("setSickDay", on) : areteOp("getSettings");
  },
  onSynced: (cb) => {
    synced.add(cb);
    return () => { synced.delete(cb); };
  },
};

const isOp = (name: string): name is OpName => Object.hasOwn(OP_KINDS, name);

/** `window.arete` for Praxis: the shell's few answers above, every other name an operation of the engine. */
export const areteWindow = new Proxy(shell, {
  get(target, name) {
    if (typeof name !== "string") return undefined;
    if (Object.hasOwn(target, name)) return target[name as keyof AreteApi];
    if (!isOp(name)) return undefined;
    return (...args: unknown[]) => (areteOp as (n: OpName, ...a: unknown[]) => Promise<unknown>)(name, ...args);
  },
}) as AreteApi;

window.arete = areteWindow;
