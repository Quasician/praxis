// 5.16 Errors a window didn't catch, and anything the Content Security Policy blocked, are reported to the local server,
// which scrubs them and writes them to errors.log (see src/domain/errorlog.ts). Nothing leaves this computer.
import type { ErrorKind } from "../domain/errorlog";
import { pageOf, safeText } from "../domain/errorlog";

const MAX_PER_PAGE = 20;
let sent = 0;
const seen = new Set<string>();

function report(kind: ErrorKind, message: string, stack?: string) {
  const key = `${kind}|${message}`;
  if (seen.has(key) || sent >= MAX_PER_PAGE) return;
  seen.add(key); sent++;
  const body = JSON.stringify({ kind, message, source: pageOf(location.href), ...(stack ? { stack } : {}) });
  fetch("/api/errors", { method: "POST", headers: { "X-Planner": "1", "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
}

/** For errors React caught in an error boundary (they never reach window.onerror). */
export function reportCaught(e: unknown) {
  const err = e instanceof Error ? e : null;
  report("window", err ? `${err.name}: ${err.message}` : safeText(e), err?.stack);
}

export function captureErrors() {
  window.addEventListener("error", (e) => {
    const err = e.error as Error | undefined;
    report("window", err ? `${err.name}: ${err.message}` : String(e.message || "error"), err?.stack || (e.filename ? `at ${e.filename}:${e.lineno}:${e.colno}` : undefined));
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as Error | undefined;
    report("rejection", r instanceof Error ? `${r.name}: ${r.message}` : safeText(r), r instanceof Error ? r.stack : undefined);
  });
  window.addEventListener("securitypolicyviolation", (e) => {
    report("csp", `${e.effectiveDirective || e.violatedDirective} blocked ${e.blockedURI || "inline"}`, e.sourceFile ? `at ${e.sourceFile}:${e.lineNumber}:${e.columnNumber}` : undefined);
  });
}
