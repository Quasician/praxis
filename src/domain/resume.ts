// 5.2 Where you left off: one line written when a block ends unfinished, shown the next time that task starts.
// Writing the next step down lets your head let go of it, so it doesn't follow you into the next thing.
import type { Config } from "../lib/types";

const KEEP_DAYS = 60, KEEP_MAX = 200;
type Notes = NonNullable<Config["resume"]>;

/** The config with a note set (or cleared, for empty text), old notes pruned. Pure. */
export function withResume(c: Config, taskId: string, text: string | null, now = new Date()): Config {
  const notes: Notes = { ...(c.resume || {}) };
  const t = (text || "").trim().slice(0, 280);
  if (t) notes[taskId] = { text: t, at: now.toISOString() };
  else delete notes[taskId];
  const cutoff = +now - KEEP_DAYS * 864e5;
  const kept = Object.entries(notes).filter(([, n]) => Date.parse(n.at) >= cutoff).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, KEEP_MAX);
  return { ...c, resume: Object.fromEntries(kept) };
}

export const resumeOf = (c: Config | null | undefined, taskId: string) => c?.resume?.[taskId]?.text || "";
