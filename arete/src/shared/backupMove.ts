// 0.34: moving your data between computers (a Windows PC and a Mac) with the backups you already make. Pure rules; the
// copying is in src/main/backup.ts.
//
// Each copy now says which computer made it (a random id kept in that computer's own backup.json, never its name), what
// kind it is and which version of Arete made it. That lets Arete:
//   - say when the backup folder holds a copy made on your other computer after anything this one has done, and offer it,
//   - refuse a copy made by a newer Arete than this one (update first: the newer one may have changed the database),
//   - after a restore, clear folders in the settings that don't exist on this computer (a Windows G:\ vault on a Mac),
//     so they're asked for again instead of failing.
import * as v from 'valibot'
import { isNewer } from './macRelease.ts'
import type { BackupInfo } from './backup.ts'

export type MachineKind = 'windows' | 'mac' | 'other'

/** Node's `process.platform` as the kind of computer Arete talks about. */
export function machineKind(platform: string): MachineKind {
  return platform === 'win32' ? 'windows' : platform === 'darwin' ? 'mac' : 'other'
}

/** "your Windows PC", "your Mac", or "your other computer": for sentences about where a copy came from. */
export function machineName(kind: MachineKind | undefined): string {
  return kind === 'windows' ? 'your Windows PC' : kind === 'mac' ? 'your Mac' : 'your other computer'
}

const opt = <S extends v.GenericSchema>(s: S) => v.fallback(v.optional(s), undefined)
const MadeBy = v.object({
  machine: opt(v.pipe(v.string(), v.regex(/^[a-f0-9]{8,64}$/))),
  kind: opt(v.picklist(['windows', 'mac', 'other'])),
  version: opt(v.pipe(v.string(), v.regex(/^\d+\.\d+\.\d+$/)))
})
export type MadeBy = { machine?: string; kind?: MachineKind; version?: string }

/** Which computer and version made a copy, from its backup.json. Copies from before 0.34 say nothing: all missing. */
export function readMadeBy(manifest: unknown): MadeBy {
  const r = v.safeParse(MadeBy, manifest)
  if (!r.success) return {}
  const out: MadeBy = {}
  if (r.output.machine) out.machine = r.output.machine
  if (r.output.kind) out.kind = r.output.kind
  if (r.output.version) out.version = r.output.version
  return out
}

/**
 * The copy to offer: the newest one, if another computer made it after this one last had its data saved or restored
 * (`since`, ms; null when this computer has neither, like a Mac just set up). Copies that don't say which computer made
 * them are never offered. Only the newest copy counts: if this computer made the newest one, it's up to date.
 */
export function newerCopyElsewhere(backups: readonly BackupInfo[], me: string, since: number | null): BackupInfo | null {
  const newest = [...backups].sort((a, b) => b.at - a.at)[0]
  if (!newest?.machine || newest.machine === me) return null
  return since === null || newest.at > since ? newest : null
}

/** Why a copy can't be restored by this version, or null. A newer Arete may have changed the database in ways this one can't read. */
export function versionProblem(copyVersion: string | undefined, appVersion: string): string | null {
  if (!copyVersion || !isNewer(copyVersion, appVersion)) return null
  return `That copy was made by Arete ${copyVersion}, newer than this one (${appVersion}). Update Arete first, then restore it.`
}

/**
 * Settings brought from another computer can name folders this one doesn't have. Each of `keys` that holds a path which
 * `exists` says isn't here is set to null, to be asked for again. Returns the settings and which keys were cleared.
 */
export function clearMissingPaths<T extends Record<string, unknown>>(settings: T, keys: readonly string[], exists: (p: string) => boolean): { settings: T; cleared: string[] } {
  const out: Record<string, unknown> = { ...settings }
  const cleared: string[] = []
  for (const k of keys) {
    const p = out[k]
    if (typeof p === 'string' && p && !exists(p)) {
      out[k] = null
      cleared.push(k)
    }
  }
  return { settings: out as T, cleared }
}
