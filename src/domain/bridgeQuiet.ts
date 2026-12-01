// 5.16 When Arete's bridge file has gone quiet. Arete's file carries `writtenAt`; a file that's there but old means Arete
// is installed and has stopped writing (closed for days, failing at start-up, uninstalled), which is worth a calm word,
// because meanwhile Praxis quietly acts alone: it closes habit tasks itself and the weekly planner has no training.
// No file at all means Arete was never installed here, which is nothing to mention. Pure.

/**
 * Arete rewrites its file at least every 5 minutes while it runs and starts with Windows, so a file a day old means it
 * hasn't run for a day. A guess; adjust if it nags. (The connections panel still says "last heard from" after 2 hours.)
 */
export const ARETE_QUIET_MS = 24 * 3600e3;
/** Just opened: Arete may simply not have written yet (both start with Windows, in either order). Also a guess. */
export const QUIET_GRACE_MS = 10 * 60e3;

export type BridgeQuiet = { state: "never" } | { state: "live"; at: number } | { state: "quiet"; at: number };

/**
 * Whether Arete's file is missing ("never"), recent ("live"), or older than `quietMs` ("quiet"), as seen `now` from a
 * window open since `openedAt`. An unreadable `writtenAt` counts as a file that's there but undated: quiet.
 */
export function bridgeQuiet(writtenAt: string | null | undefined, now: number, openedAt: number, quietMs = ARETE_QUIET_MS): BridgeQuiet {
  if (writtenAt == null) return { state: "never" };
  const at = Date.parse(writtenAt);
  const fresh = now - openedAt < QUIET_GRACE_MS;
  if (!Number.isFinite(at)) return fresh ? { state: "live", at: now } : { state: "quiet", at: NaN };
  return now - at <= quietMs || fresh ? { state: "live", at } : { state: "quiet", at };
}

/** "30 hours", "3 days": how long ago, for the notice. */
export function quietFor(at: number, now: number): string {
  if (!Number.isFinite(at)) return "a while";
  const hours = Math.max(0, Math.floor((now - at) / 3600e3));
  return hours < 48 ? `${hours} hours` : `${Math.floor(hours / 24)} days`;
}

/** Arete's `writtenAt` from its file (already parsed), whatever day it's from: null when there's no file. */
export function writtenAtOf(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.app !== "arete") return null;
  return typeof r.writtenAt === "string" ? r.writtenAt : "";
}
