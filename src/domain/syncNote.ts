// What the top bar says about syncing with Todoist. While all is well it says nothing: a "Synced 10:00 AM" that is
// always there tells you nothing (UI rules: status only when it is news). Pure.
import { fmtTime } from "../lib/dates";

/** Todoist is read every two minutes; a last good read older than this means something is in the way. */
export const SYNC_STALE_MS = 10 * 60_000;

export interface SyncState {
  /** The last read failed. */
  failed: boolean;
  /** The first read is still on its way (nothing to show yet). */
  first: boolean;
  /** When the last good read came in (ms), or 0 for never. */
  at: number;
  now: number;
}

/** The note for the top bar, or "" when there is nothing to say. */
export function syncNote(s: SyncState): string {
  if (s.failed) return "Couldn't sync, retrying soon";
  if (s.first) return "Syncing…";
  if (s.at > 0 && s.now - s.at > SYNC_STALE_MS) return `Last synced ${fmtTime(new Date(s.at))}`;
  return "";
}
