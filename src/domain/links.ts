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

/** 6.8 Claude pages (artifacts such as the cookbook) that open in a Praxis window instead of the browser. */
const CLAUDE_PAGE = /^\/(artifact|public\/artifacts)\/[A-Za-z0-9_-]+\/?$/;

/** The link, if it's a Claude page Praxis opens in its own window; null otherwise. */
export function inAppPage(raw: unknown): string | null {
  const url = safeExternalUrl(raw);
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "claude.ai" && !u.port && CLAUDE_PAGE.test(u.pathname) ? url : null;
  } catch { return null; }
}

/** Where that window may go itself: Claude, and the sign-in pages Claude sends you to. Anything else opens in the browser. */
const PAGE_HOSTS = /^(claude\.ai|[a-z0-9-]+\.claude\.ai|accounts\.google\.com|accounts\.youtube\.com|appleid\.apple\.com)$/;
export function inAppPageMayGo(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && PAGE_HOSTS.test(u.hostname);
  } catch { return false; }
}
