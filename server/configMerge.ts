// What a window's settings save may change. Some parts are kept by the desktop side alone; a window sends back the copy it
// loaded (maybe hours ago), which must not roll those back.
type Cfg = Record<string, unknown>;

/**
 * - `ai`: set by the Claude dialog; a window with older settings mustn't drop it.
 * - `wallpaper` (5.1.6): the desktop keeps it (the weather every 15 minutes, today's high and low, the motto rotation,
 *   your year from Todoist). A window never edits it, so its copy is always the one to ignore. Before this, any save from
 *   the window put back the weather from when the window opened, and the wallpaper's weather box vanished until the next check.
 */
export function mergeIncomingConfig(cur: Cfg, next: Cfg): Cfg {
  const out = { ...next };
  if (cur.ai && !("ai" in out)) out.ai = cur.ai;
  // 5.2: context playlists can be set from outside the window (by Claude, in the settings file); an older window's copy
  // that doesn't have them yet mustn't drop them. Saving the planner settings sends them, so clearing them still works.
  if (cur.contextMusic && !("contextMusic" in out)) out.contextMusic = cur.contextMusic;
  if (cur.activityMusic && !("activityMusic" in out)) out.activityMusic = cur.activityMusic;
  if ("wallpaper" in cur) out.wallpaper = cur.wallpaper;
  return out;
}

export { applyConfigPatch, diffConfig, emptyPatch, type ConfigPatch } from "../src/lib/configPatch";
