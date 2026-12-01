// 5.16 Crash and error capture, kept on this computer. When something in Praxis fails without being caught (the desktop
// app, the server, a window), one line goes into errors.log in the data folder, and Copy diagnostics shows how many and
// the last few. Nothing is sent anywhere.
//
// A line must be safe to paste into a bug report, like the rest of diagnostics: no tokens or keys, no task names, notes
// or calendar addresses. Error messages can carry any of those (a URL with a key in it, a path with your name, a task's
// title quoted back), so every line is scrubbed here before it's written.

export type ErrorKind = "main" | "server" | "rejection" | "window" | "renderer-gone" | "process-gone" | "csp";

export interface ErrorReport {
  kind: ErrorKind;
  message: string;
  /** Where it happened: a file name and line, or a page name ("main", "gate"…). */
  source?: string;
  stack?: string;
}

const KINDS: readonly ErrorKind[] = ["main", "server", "rejection", "window", "renderer-gone", "process-gone", "csp"];
export const isErrorKind = (k: unknown): k is ErrorKind => typeof k === "string" && (KINDS as readonly string[]).includes(k);

/** How long a message, a source and a stack may be once scrubbed. */
const MAX_MESSAGE = 300, MAX_SOURCE = 120, MAX_FRAMES = 6;

/** Any thrown value as text, without throwing itself (an object whose toString is missing or broken gives a placeholder). */
export function safeText(v: unknown): string {
  if (typeof v === "string") return v;
  try { return String(v ?? ""); } catch { /* no usable toString */ }
  try { return JSON.stringify(v) ?? "(unprintable)"; } catch { return "(unprintable)"; }
}

/**
 * Removes anything private from a piece of error text:
 *   • web addresses keep only their scheme and host (paths and queries carry calendar secrets and task ids);
 *   • email addresses, and anything that looks like a key or token (long runs of letters and digits);
 *   • the user's name in a home-folder path (C:\Users\name\…, /home/name/…, /Users/name/…);
 *   • quoted text longer than a word or two (that's where a task's title or a note shows up in a message).
 */
export function scrub(text: unknown, max = MAX_MESSAGE): string {
  let s = safeText(text);
  s = s.replace(/\b([a-z][a-z0-9+.-]*):\/\/([^/\s?#'"`)<>]*)[^\s'"`)<>]*/gi, (_m, scheme: string, host: string) => `${scheme}://${host.replace(/^[^@]*@/, "")}/…`);
  s = s.replace(/[^\s@<>()[\]]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g, "<email>");
  s = s.replace(/\b(sk-ant-[\w-]+|sk-[\w-]{16,}|Bearer\s+\S+)/gi, "<key>");
  s = s.replace(/\b[A-Za-z0-9_-]{32,}\b/g, "<key>");
  s = s.replace(/\b[0-9a-f]{24,}\b/gi, "<key>");
  s = s.replace(/([A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)[^\\/\s'"`]+/gi, "$1<user>");
  s = s.replace(/(\/(?:home|Users)\/)[^/\s'"`]+/g, "$1<user>");
  s = s.replace(/(["'`“‘])([^"'`”’\n]{25,})(["'`”’])/g, "$1…$3");
  s = s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** A stack's top frames, as function and file:line only (no folders). */
export function scrubStack(stack: unknown): string[] {
  if (typeof stack !== "string") return [];
  return stack.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^at\s|@/.test(l)).slice(0, MAX_FRAMES).map((l) => {
    const m = (!l.startsWith("at ") && l.match(/^([^@\s]*)@(.*?):(\d+):(\d+)$/))
      || l.match(/^(?:at\s+)?(.*?)\s*\(?((?:[a-z]+:\/\/[^\s)]*|[A-Za-z]:\\[^\s)]*|\/[^\s)]*|[^\s()]+)):(\d+):(\d+)\)?$/i);
    if (!m) return scrub(l, 120);
    const [, where = "", path = ""] = m;
    const fn = scrub(where.replace(/^at\s+/, "").replace(/^async\s+/, ""), 60) || "<anonymous>";
    const file = (path.split(/[\\/]/).pop() ?? "").replace(/[?#].*$/, "");
    return `${fn} (${scrub(file, 60)}:${m[3]})`;
  });
}

/** One line for errors.log: ISO time, kind, where, the scrubbed message, then " | " and the top frames. */
export function errorLine(r: ErrorReport, at: Date): string {
  const kind = isErrorKind(r.kind) ? r.kind : "window";
  const source = r.source ? ` [${scrub(r.source, MAX_SOURCE)}]` : "";
  const frames = scrubStack(r.stack);
  return `${at.toISOString()} ${kind}${source} ${scrub(r.message) || "(no message)"}${frames.length ? " | " + frames.join(" < ") : ""}`;
}

/** What a window sent to POST /api/errors, if it's a report at all. */
export function readReport(body: unknown): ErrorReport | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (!isErrorKind(b.kind) || typeof b.message !== "string") return null;
  return { kind: b.kind, message: b.message.slice(0, 4000),
    ...(typeof b.source === "string" ? { source: b.source.slice(0, 500) } : {}),
    ...(typeof b.stack === "string" ? { stack: b.stack.slice(0, 8000) } : {}) };
}

/** The log keeps its last lines only. */
export const KEEP_LINES = 500;

/** The log after adding a line: at most KEEP_LINES, oldest dropped first. */
export function appendCapped(lines: string[], line: string, keep = KEEP_LINES): string[] {
  const next = [...lines, line];
  return next.length > keep ? next.slice(next.length - keep) : next;
}

/** What diagnostics shows: how many in all and in the last day, and the last few lines. */
export function errorSummary(lines: string[], now: Date, last = 20) {
  const day = now.getTime() - 24 * 3600_000;
  const recent = lines.filter((l) => { const t = Date.parse(l.slice(0, 24)); return Number.isFinite(t) && t >= day; }).length;
  return { count: lines.length, lastDay: recent, last: lines.slice(-last) };
}

/** Which Praxis page a window shows, from its address, without anything else in it (the gate's address carries the task). */
export function pageOf(url: string): string {
  let q: URLSearchParams;
  try { q = new URL(url).searchParams; } catch { return "unknown"; }
  for (const k of ["gate", "lock", "nudge", "strip", "wallpaper", "mini"]) if (q.has(k)) return k;
  return "main";
}
