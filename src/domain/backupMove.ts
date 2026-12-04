// 5.19 Moving your data between computers (a Windows PC and a Mac) with the backups you already make. Pure rules; the
// copying is in server/backup.ts. Arete has the same rules in its src/shared/backupMove.ts.
//
// Each copy now says which computer made it (a random id kept in that computer's own praxis.backup.json, never its name),
// what kind it is and which version of Praxis made it. That lets Praxis:
//   - say when the backup folder holds a copy made on your other computer after anything this one has done, and offer it,
//   - refuse a copy made by a newer Praxis than this one (update first: the newer one may have changed its files),
//   - after a restore, clear folders in the settings that don't exist on this computer (a Windows G:\ vault on a Mac),
//     so they're asked for again instead of failing.
import * as v from "valibot";
import { isNewer } from "./macRelease";

export type MachineKind = "windows" | "mac" | "other";

/** A copy in the backup folder, as listed. */
export interface CopyInfo { name: string; at: number; machine?: string | undefined; kind?: MachineKind | undefined; version?: string | undefined }

/** Node's `process.platform` as the kind of computer Praxis talks about. */
export function machineKind(platform: string): MachineKind {
  return platform === "win32" ? "windows" : platform === "darwin" ? "mac" : "other";
}

/** "your Windows PC", "your Mac", or "your other computer": for sentences about where a copy came from. */
export function machineName(kind: MachineKind | undefined): string {
  return kind === "windows" ? "your Windows PC" : kind === "mac" ? "your Mac" : "your other computer";
}

const opt = <S extends v.GenericSchema>(s: S) => v.fallback(v.optional(s), undefined);
const MadeBySchema = v.object({
  machine: opt(v.pipe(v.string(), v.regex(/^[a-f0-9]{8,64}$/))),
  kind: opt(v.picklist(["windows", "mac", "other"])),
  version: opt(v.pipe(v.string(), v.regex(/^\d+\.\d+\.\d+$/))),
});
export interface MadeBy { machine?: string; kind?: MachineKind; version?: string }

/** Which computer and version made a copy, from its backup.json. Copies from before 5.19 say nothing: all missing. */
export function readMadeBy(manifest: unknown): MadeBy {
  const r = v.safeParse(MadeBySchema, manifest);
  if (!r.success) return {};
  return {
    ...(r.output.machine ? { machine: r.output.machine } : {}),
    ...(r.output.kind ? { kind: r.output.kind } : {}),
    ...(r.output.version ? { version: r.output.version } : {}),
  };
}

/**
 * The copy to offer: the newest one, if another computer made it after this one last had its data saved, restored or
 * kept over it (`since`, ms; null when none of those happened, like a Mac just set up). Copies that don't say which
 * computer made them are never offered, and if this computer made the newest copy it is up to date.
 */
export function newerCopyElsewhere<C extends CopyInfo>(copies: readonly C[], me: string, since: number | null): C | null {
  const newest = [...copies].sort((a, b) => b.at - a.at)[0];
  if (!newest?.machine || newest.machine === me) return null;
  return since === null || newest.at > since ? newest : null;
}

/** Why a copy can't be restored by this version, or null. */
export function versionProblem(copyVersion: string | undefined, appVersion: string): string | null {
  if (!copyVersion || !isNewer(copyVersion, appVersion)) return null;
  return `That copy was made by Praxis ${copyVersion}, newer than this one (${appVersion}). Update Praxis first, then restore it.`;
}

/**
 * Settings brought from another computer can name folders this one doesn't have. Each dotted path in `paths` (like
 * "vault.path") that holds a folder `exists` says isn't here is emptied (""), to be asked for again. Returns the settings
 * (a copy; the input is untouched) and which paths were cleared.
 */
export function clearMissingPaths(settings: Record<string, unknown>, paths: readonly string[], exists: (p: string) => boolean): { settings: Record<string, unknown>; cleared: string[] } {
  const out: Record<string, unknown> = structuredClone(settings);
  const cleared: string[] = [];
  for (const dotted of paths) {
    const keys = dotted.split(".");
    const last = keys.pop();
    if (!last) continue;
    let at: unknown = out;
    for (const k of keys) at = at && typeof at === "object" && !Array.isArray(at) ? (at as Record<string, unknown>)[k] : undefined;
    if (!at || typeof at !== "object" || Array.isArray(at)) continue;
    const obj = at as Record<string, unknown>;
    const p = obj[last];
    if (typeof p === "string" && p && !exists(p)) {
      obj[last] = "";
      cleared.push(dotted);
    }
  }
  return { settings: out, cleared };
}
