// When the other app's bridge file has gone quiet. Each file carries `writtenAt`; a file that's there but old means the
// other app is installed and has stopped writing (closed for days, crashed at start-up, uninstalled), which is worth a
// calm word, while no file at all means it was never installed here, which is nothing to mention. Pure.

/**
 * Praxis writes its file when something in it changes, and at least once on each day its window is open (the date is
 * in the file), so a file a day old is normal. Two days without a write is "gone quiet". A guess; adjust if it nags.
 */
export const PRAXIS_QUIET_MS = 48 * 3600_000
/**
 * Just opened: the other app may simply not have written yet (both start with Windows, in either order), so say
 * nothing for this long after the window opens. Also a guess.
 */
export const QUIET_GRACE_MS = 10 * 60_000

export type BridgeQuiet = { state: 'never' } | { state: 'live'; at: number } | { state: 'quiet'; at: number }

/**
 * Whether the other app's file is missing ('never'), recent ('live'), or older than `quietMs` ('quiet'), as seen
 * `now` from a window open since `openedAt`. An unreadable `writtenAt` counts as a file that's there but undated: quiet.
 */
export function bridgeQuiet(
  writtenAt: string | null | undefined,
  now: number,
  openedAt: number,
  quietMs: number = PRAXIS_QUIET_MS
): BridgeQuiet {
  if (writtenAt == null) return { state: 'never' }
  const at = Date.parse(writtenAt)
  if (!Number.isFinite(at)) return now - openedAt < QUIET_GRACE_MS ? { state: 'live', at: now } : { state: 'quiet', at: NaN }
  if (now - at <= quietMs || now - openedAt < QUIET_GRACE_MS) return { state: 'live', at }
  return { state: 'quiet', at }
}

/** "3 days", "40 hours": how long ago, for the notice. */
export function quietFor(at: number, now: number): string {
  if (!Number.isFinite(at)) return 'a while'
  const hours = Math.max(0, Math.floor((now - at) / 3600_000))
  if (hours < 48) return `${hours} hours`
  const days = Math.floor(hours / 24)
  return `${days} days`
}

/** The other app's `writtenAt` from its file's text, whatever day it's from: null when there's no file or it isn't JSON. */
export function writtenAtOf(text: string | null, app: 'praxis' | 'arete'): string | null {
  if (!text) return null
  try {
    const r = JSON.parse(text) as Record<string, unknown> | null
    if (!r || typeof r !== 'object' || r['app'] !== app) return null
    return typeof r['writtenAt'] === 'string' ? r['writtenAt'] : ''
  } catch {
    return null
  }
}
