// 5.16 The one way Praxis opens a link outside itself. Only the links src/domain/links.ts allows reach Windows
// (web pages, email, Obsidian notes, Spotify, Windows' notification settings); anything else is refused and logged.
import { shell } from "electron";
import { safeExternalUrl } from "../src/domain/links";

export function openExternal(url: unknown, log: (...a: unknown[]) => void = () => undefined): Promise<void> {
  const ok = safeExternalUrl(url);
  if (!ok) {
    let scheme = "?";
    try { scheme = new URL(String(url)).protocol; } catch { /* not a URL at all */ }
    log("refused to open a link", scheme);
    return Promise.resolve();
  }
  return shell.openExternal(ok).catch((e: Error) => { log("couldn't open a link", e?.message || e); });
}
