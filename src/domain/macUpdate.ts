// 6.4 The Mac copy updates itself. It is unsigned, so Apple's updater won't take it; Praxis does what that updater does,
// in a few plain steps: download the new app as a zip, check GitHub's sha256 of it, unpack it, check it is Praxis at the
// new version with its signature intact, then, once this copy has quit, swap the bundle in place and open it again.
// These are the pure parts: where the running bundle is, whether it can be replaced, and the script that swaps it.
// The steps that touch files are in electron/macUpdate.ts.

/** The .app bundle the running Praxis was started from, given its executable (…/Praxis.app/Contents/MacOS/Praxis). */
export function bundleOf(execPath: string): string | null {
  const m = /^(\/.+?\.app)\/Contents\/MacOS\/[^/]+$/.exec(execPath);
  return m?.[1] ?? null;
}

/**
 * Why this copy can't replace itself, or null when it can. macOS runs an app that was opened without being moved
 * (straight from the disk image or from Downloads) from a read-only copy elsewhere ("translocated"); replacing that
 * changes nothing, so Praxis says a new version is out instead, as before.
 */
export function cantReplace(bundle: string | null): string | null {
  if (!bundle) return "Praxis isn't running from an app bundle";
  if (bundle.includes("/AppTranslocation/")) return "Praxis is running from where it was downloaded; move it into Applications first";
  if (bundle.startsWith("/Volumes/")) return "Praxis is running from its disk image; drag it into Applications first";
  return null;
}

/** One argument for a POSIX shell, quoted so no character in it means anything to the shell. */
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export interface Swap {
  /** The running Praxis: the script waits for it to quit before touching anything. */
  pid: number;
  /** The installed bundle, e.g. /Applications/Praxis.app. */
  app: string;
  /** The checked new bundle, unpacked in the update folder. */
  fresh: string;
  /** Where the old bundle is kept until the new one is in place (in the update folder). */
  old: string;
  /** The update folder, removed at the end. */
  dir: string;
  /** A log line per step (no personal data: only paths inside Praxis's own folders and versions). */
  log: string;
  /** Open the new copy once it is in place (not when the update waited for you to quit). */
  relaunch: boolean;
}

/**
 * The script that swaps the bundle after Praxis quits. It waits up to a minute for Praxis to exit and gives up without
 * touching anything if it doesn't; moves the old bundle aside, moves the new one in, and puts the old one back if that
 * fails, so there is always a Praxis in Applications. Run detached with /bin/bash, so it outlives Praxis.
 */
export function swapScript(s: Swap): string {
  const q = shellQuote;
  return [
    "#!/bin/bash",
    `app=${q(s.app)}; fresh=${q(s.fresh)}; old=${q(s.old)}; dir=${q(s.dir)}; log=${q(s.log)}`,
    `say() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) update: $*" >> "$log"; }`,
    `for _ in $(seq 1 300); do kill -0 ${s.pid} 2>/dev/null || break; sleep 0.2; done`,
    `if kill -0 ${s.pid} 2>/dev/null; then say "Praxis didn't quit; left as it was"; exit 1; fi`,
    `rm -rf "$old"`,
    `if ! mv "$app" "$old"; then say "couldn't move the old copy aside; left as it was"; rm -rf "$dir"; exit 1; fi`,
    `if mv "$fresh" "$app"; then`,
    `  say "swapped in the new copy"`,
    `else`,
    `  say "couldn't move the new copy in; put the old one back"`,
    `  rm -rf "$app"; mv "$old" "$app"`,
    `fi`,
    `xattr -dr com.apple.quarantine "$app" 2>/dev/null`,
    ...(s.relaunch ? [`open "$app" || say "couldn't open the new copy"`] : []),
    `rm -rf "$dir"`,
    "",
  ].join("\n");
}
