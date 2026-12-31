// Changes made while Todoist couldn't be reached: kept by the server (server/changes.ts), sent once it answers again.
// Which ones still apply by then, and what to say about them.
import { changeFrom, type ChangeKind, type ChangeRequest, type LiveTask, type Move } from "./changes";
import type { SyncCommand } from "../lib/types";

/** One change, or one undo, that waits. `ids` are the tasks it touches; `names` is what to call them if Todoist refuses. */
export interface WaitingChange { key: string; at: string; ids: string[]; names: string[]; change?: ChangeRequest | undefined; undo?: string | undefined }
/** What became of changes that waited: how many went, whose Todoist version won, and what Todoist refused. */
export interface SentReport { sent: number; skipped: string[]; refused: string[] }

/**
 * Whether a task was changed in Todoist while a change to it waited: its version is neither the one the window knew nor
 * the one Praxis itself left there. Then Todoist's version wins.
 */
export const changedElsewhere = (m: Move, now: LiveTask | undefined, mine: string | undefined): boolean =>
  !!m.seen && !!now?.updated_at && now.updated_at !== m.seen && now.updated_at !== mine;

const list = (names: string[]) => `“${names.slice(0, 2).map((n) => n.slice(0, 50)).join("”, “")}”${names.length > 2 ? ` and ${names.length - 2} more` : ""}`;

/** What to say once the waiting changes have gone. */
export function sentNote({ sent, skipped, refused }: SentReport): string {
  const n = `${sent} ${sent === 1 ? "change" : "changes"}`;
  if (!skipped.length && !refused.length) return `Todoist is back: sent ${n} that ${sent === 1 ? "was" : "were"} waiting.`;
  const parts = [sent ? `Sent ${n}.` : "",
    skipped.length ? `Kept Todoist's version of ${list(skipped)}, changed there while it was down.` : "",
    refused.length ? `Todoist refused the change to ${list(refused)}, so it wasn't saved.` : ""];
  return `Todoist is back. ${parts.filter(Boolean).join(" ")}`;
}

/** The list the window itself kept before the server did (Praxis 6.20 and earlier), as requests to the server. */
export function oldWaiting(raw: unknown, newId: () => string): { change?: ChangeRequest; undo?: string }[] {
  if (!Array.isArray(raw)) return [];
  type Old = { kind?: string; change?: { id?: string; what?: ChangeKind; moves?: Move[] }; commands?: SyncCommand[]; taskId?: string; text?: string; base?: Record<string, string | null> };
  return (raw as (Old | null)[]).flatMap((p): { change?: ChangeRequest; undo?: string }[] => {
    if (!p) return [];
    const seen = (m: Move): Move => { const s = p.base?.[m.id]; return s ? { ...m, seen: s } : m; };
    if (p.kind === "undo" && p.change?.id) return [{ undo: p.change.id }];
    if (p.kind === "change" && p.change?.id && p.change.moves?.length) return [{ change: { id: p.change.id, what: p.change.what ?? "move", moves: p.change.moves.map(seen) } }];
    if (p.kind === "close" && p.taskId) return [{ change: { id: newId(), what: "done", moves: [seen({ id: p.taskId, close: true })] } }];
    if (p.kind === "quick" && p.text) return [{ change: { id: newId(), what: "add", quick: { text: p.text } } }];
    if (p.kind === "sync" && p.commands?.length) {
      const { moves, adds } = changeFrom(p.commands, newId);
      return moves.length || adds.length ? [{ change: { id: newId(), what: "edit", moves: moves.map(seen), adds } }] : [];
    }
    return [];
  });
}
