import type { ChangeKind, ChangeRequest, ChangeResult, Move, UndoResult } from "../domain/changes";
import type { SyncCommand } from "./types";

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

/** Calls the local Praxis server. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(path, {
    method: opts.method || "GET",
    headers: { "X-Planner": "1", ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await r.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    let msg = `Request failed (${r.status})`;
    if (data && typeof data === "object" && "error" in data) msg = String((data as { error: unknown }).error);
    else if (typeof data === "string" && data) msg = data;
    throw new ApiError(msg, r.status);
  }
  return data as T;
}

/** Todoist v1 list endpoints are paginated with next_cursor. */
export async function fetchAll<T>(path: string, limit = 200): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do {
    const sep = path.includes("?") ? "&" : "?";
    const data: unknown = await api(`/api/todoist${path}${sep}limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (Array.isArray(data)) { out.push(...data); break; }
    const page = data as { results?: T[]; items?: T[]; next_cursor?: string | null };
    out.push(...(page.results || page.items || []));
    cursor = page.next_cursor || null;
  } while (cursor);
  return out;
}

export const uuid = () => crypto.randomUUID();
/** Todoist sometimes has a bad minute (HTTP 5xx, "Unknown error"). */
export const todoistDown = (e: unknown) => e instanceof ApiError && (e.status >= 500 || /unknown error|todoist support/i.test(e.message));

/** Adds a comment to a task. The one thing the window still writes to Todoist itself: it changes no task. */
export async function addComment(taskId: string, content: string) {
  const command: SyncCommand = { type: "note_add", uuid: uuid(), temp_id: uuid(), args: { item_id: taskId, content } };
  await api("/api/todoist/sync", { method: "POST", body: { commands: [command] } });
}

/** Told when a change has to wait for Todoist (data/pending.ts shows it). */
let onWaiting: (() => void) | null = null;
export const setWaitingHandler = (f: () => void) => { onWaiting = f; };
/** The version of a task this window knows, sent along so a change that waits never overwrites a newer one. */
let versionOf: (id: string) => string | undefined = () => undefined;
export const setVersions = (f: typeof versionOf) => { versionOf = f; };

export type ChangeParts = Pick<ChangeRequest, "moves" | "adds" | "quick">;
/**
 * Changes tasks through the server's one path, which remembers what they were (server/changes.ts): moves of tasks there
 * are, new tasks, or a line of text to add. Give it an id to note the change before it is made. While Todoist can't be
 * reached the server keeps it and sends it later (`waiting`).
 */
export async function sendChange(what: ChangeKind, change: Move[] | ChangeParts, id: string = uuid()): Promise<ChangeResult> {
  const { moves = [], adds = [], quick } = Array.isArray(change) ? { moves: change } as ChangeParts : change;
  if (!moves.length && !adds.length && !quick) return { id, rejected: [], gone: [], ids: {} };
  const seen = moves.map((m) => { const v = m.seen ?? versionOf(m.id); return v ? { ...m, seen: v } : m; });
  const r = await api<ChangeResult>("/api/changes", { method: "POST", body: { id, what, moves: seen, adds, ...(quick ? { quick } : {}) } });
  if (r.waiting) onWaiting?.();
  return r;
}
/** The same, failing when Todoist refused any of it, or when none of the tasks is still open there. Returns the change's id, for its undo. */
export async function changeOrThrow(what: ChangeKind, change: Move[] | ChangeParts, id?: string): Promise<string> {
  const r = await sendChange(what, change, id), n = Array.isArray(change) ? change.length : change.moves?.length ?? 0;
  if (r.rejected.length) throw new Error(`Todoist rejected ${r.rejected.length} change${r.rejected.length > 1 ? "s" : ""}`);
  if (n && r.gone.length === n) throw new Error(`${n === 1 ? "That task is" : "Those tasks are"} finished or deleted in Todoist`);
  return r.id;
}
export async function sendUndo(id: string): Promise<UndoResult> {
  const r = await api<UndoResult>("/api/changes/undo", { method: "POST", body: { id } });
  onWaiting?.();
  return r;
}
