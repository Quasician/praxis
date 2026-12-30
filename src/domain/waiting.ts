// Changes kept while Todoist was down (data/pending.ts): which ones Todoist refused once they were sent, and what to say.
import type { SyncCommand } from "../lib/types";

/** The tasks whose commands Todoist didn't accept, each once. A command it doesn't mention wasn't accepted either. */
export function refusedIds(commands: SyncCommand[], status: Record<string, unknown> | undefined): string[] {
  return [...new Set(commands.filter((c) => status?.[c.uuid] !== "ok").map((c) => String((c.args as { id?: string }).id ?? "")))];
}

const list = (names: string[]) => `“${names.slice(0, 2).join("”, “")}”${names.length > 2 ? ` and ${names.length - 2} more` : ""}`;

/** What to say once the waiting changes have gone: how many were sent, whose Todoist version won, and what it refused. */
export function sentNote(sent: number, skipped: string[], refused: string[]): string {
  const n = `${sent} ${sent === 1 ? "change" : "changes"}`;
  if (!skipped.length && !refused.length) return `Todoist is back: sent ${n} that ${sent === 1 ? "was" : "were"} waiting.`;
  const parts = [sent ? `Sent ${n}.` : "",
    skipped.length ? `Kept Todoist's version of ${list(skipped)}, changed there while it was down.` : "",
    refused.length ? `Todoist refused the change to ${list(refused)}, so it wasn't saved.` : ""];
  return `Todoist is back. ${parts.filter(Boolean).join(" ")}`;
}
