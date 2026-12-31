// What Arete's engine (the database, settings, syncs, the bridge and every operation in ops.ts) needs from the app it
// runs in. Arete's own window builds one from Electron (hostElectron.ts); Praxis's server builds its own. No file the
// engine is made of may import Electron: tests/engine.test.ts checks, and runs the engine in plain Node.
import type { SyncReport, UpdateStatus } from '../shared/types.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'

/** Encrypts keys at rest: Electron's safeStorage in a desktop app. Where there is none, available() is false. */
export interface KeyVault {
  available(): boolean
  encrypt(text: string): Buffer
  decrypt(data: Buffer): string
}

/** Finishing tasks in Todoist, done by the app around the engine on its one path for changes (Praxis's server/changes.ts). */
export interface HostTasks {
  /**
   * Finishes a task (this turn of a repeating one). `change` names it: asked again with the same name it is done once.
   * With `by`, only a task still due that day or before is finished; one that has moved on is left alone. While Todoist
   * can't be reached it waits there, and this resolves. Rejects when Todoist refuses it.
   */
  finish(t: { change: string; taskId: string; how: 'done' | 'skip'; by?: string }): Promise<void>
  /** Whether a finish still waits for Todoist to answer. */
  waits(change: string): boolean
  /**
   * Puts a finished task back where it was. `went` says whether Todoist was asked to finish it at all; `back` is false
   * when the task was already past this turn, or has changed since.
   */
  putBack(change: string): Promise<{ went: boolean; back: boolean }>
}

export interface Host {
  version: string
  /** An installed copy, not a development run. */
  packaged: boolean
  /** The data folder: the database, the settings, the log, backups' state and the bridge file live here. */
  dataDir: string
  keys: KeyVault
  tasks: HostTasks
  /** Opens a link in the person's browser, or in the app that owns it (Obsidian). */
  openExternal(url: string): Promise<void>
  /** Whether this system can show a desktop notice. */
  canNotify(): boolean
  notify(title: string, body: string): void
  /** Something changed that the window should read again: a finished sync's report, or empty results for a settings change. */
  changed(report: SyncReport | { results: Record<string, never> }): void
  /** The updater's state, for diagnostics; null in an app that updates some other way. */
  updateStatus(): UpdateStatus | null
  /**
   * The Obsidian vault, where the app around the engine owns that choice (Praxis's vault.path); null when none is set.
   * Absent in Arete's own window, which keeps its own (Settings → Reading) and falls back to the one Praxis's file names.
   */
  vaultPath?(): string | null
  /**
   * Arete has moved into Praxis, which now owns the outside writes (Todoist, Hevy, the vault): no syncs, no habit
   * pass, no changes from the window. Absent means never quiet.
   */
  quiet?(): boolean
  /** Start with the computer or not; absent where the app handles that itself. */
  openAtLogin?(on: boolean): void
}

/** The running engine: the data, the settings and the app around them. */
export interface Engine {
  repo: Repo
  settings: Settings
  host: Host
}
