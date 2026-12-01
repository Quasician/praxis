// 5.16 errors.log in the data folder: uncaught errors from the desktop app, the server and the windows, scrubbed (see
// src/domain/errorlog.ts) and kept to the last 500 lines. Written synchronously so a line still lands when the process is
// about to go down.
import fs from "fs";
import path from "path";
import { appendCapped, errorLine, errorSummary, KEEP_LINES, safeText, type ErrorReport } from "../src/domain/errorlog";

/** At most this many lines a minute; a window stuck in a loop can't fill the disk or push out the first error. */
const PER_MINUTE = 30;

export function createErrorLog(dataDir: string, now: () => Date = () => new Date()) {
  const file = path.join(dataDir, "errors.log");
  let windowStart = 0, inWindow = 0, dropped = 0;

  const read = (): string[] => { try { return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean); } catch { return []; } };

  /** Writes one report. Never throws: a failing error log must not cause another error. */
  function record(r: ErrorReport): boolean {
    try {
      const t = now();
      if (t.getTime() - windowStart > 60_000) {
        if (dropped) fs.writeFileSync(file, appendCapped(read(), `${t.toISOString()} ${r.kind} (${dropped} more in the last minute not written)`).join("\n") + "\n");
        windowStart = t.getTime(); inWindow = 0; dropped = 0;
      }
      if (++inWindow > PER_MINUTE) { dropped++; return false; }
      fs.mkdirSync(dataDir, { recursive: true });
      const lines = appendCapped(read(), errorLine(r, t), KEEP_LINES);
      fs.writeFileSync(file, lines.join("\n") + "\n");
      return true;
    } catch { return false; }
  }

  /** Turns an unknown thrown value into a report. */
  function recordError(kind: ErrorReport["kind"], e: unknown, source?: string): boolean {
    const err = e instanceof Error ? e : null;
    return record({ kind, message: err ? `${err.name}: ${err.message}` : safeText(e), ...(source ? { source } : {}), ...(err?.stack ? { stack: err.stack } : {}) });
  }

  return { file, record, recordError, read, summary: () => errorSummary(read(), now()) };
}

export type ErrorLog = ReturnType<typeof createErrorLog>;
