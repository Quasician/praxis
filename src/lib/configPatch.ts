// 5.6: settings saves send only what changed. Pure; shared by the window (src/data/actions.ts) and the server.
type Cfg = Record<string, unknown>;
/** The top-level parts that differ: what to set, and what was removed. Pure (shared by the window and the server). */
export interface ConfigPatch { set: Cfg; unset: string[] }
export function diffConfig(before: Cfg, after: Cfg): ConfigPatch {
  const set: Cfg = {}, unset: string[] = [];
  for (const [k, v] of Object.entries(after)) {
    if (v === undefined) { if (before[k] !== undefined) unset.push(k); continue; }
    if (JSON.stringify(v) !== JSON.stringify(before[k])) set[k] = v;
  }
  for (const k of Object.keys(before)) if (!(k in after) && before[k] !== undefined) unset.push(k);
  return { set, unset };
}
export const emptyPatch = (p: ConfigPatch) => !Object.keys(p.set).length && !p.unset.length;

/** Parts only the desktop side writes: a window's patch never touches them. */
const DESKTOP_ONLY = new Set(["wallpaper"]);
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,60}$/;

/** The settings with a window's patch applied: only the parts it changed, so nothing anyone else wrote is rolled back. */
export function applyConfigPatch(cur: Cfg, patch: Partial<ConfigPatch>): Cfg {
  const out = { ...cur };
  for (const [k, v] of Object.entries(patch.set || {})) if (SAFE_KEY.test(k) && !DESKTOP_ONLY.has(k)) out[k] = v;
  for (const k of patch.unset || []) if (typeof k === "string" && SAFE_KEY.test(k) && !DESKTOP_ONLY.has(k)) delete out[k];
  return out;
}
