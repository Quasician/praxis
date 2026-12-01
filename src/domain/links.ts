// 5.16 Which links Praxis hands to Windows to open. Every link that leaves Praxis (a task's link, the gate's note or
// playlist, a link clicked in a window) goes through here first: web pages, email, and the few apps Praxis opens on
// purpose (Obsidian notes, Spotify, Windows' notification settings). Anything else (file:, a program, a script) is refused,
// so settings imported from elsewhere or a link in a task can't make Windows run something.
import { isObsidianLink } from "./vault";

const SPOTIFY = /^spotify:(playlist|album|artist|track|show|episode|user):[A-Za-z0-9:._-]+$/;
const MS_SETTINGS = /^ms-settings:[a-z-]+$/;

/** The link, if Praxis may open it outside the app; null if it must not. */
export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const url = raw.trim();
  if (!url || url.length > 8192 || /[\s\u0000-\u001f\u007f]/.test(url)) return null;
  if (isObsidianLink(url)) return url;
  if (SPOTIFY.test(url)) return url;
  if (MS_SETTINGS.test(url)) return url;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol === "https:" || u.protocol === "http:") return u.hostname && !u.username && !u.password ? url : null;
  if (u.protocol === "mailto:") return url;
  return null;
}
