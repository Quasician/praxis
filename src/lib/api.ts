import type { ChangeKind, ChangeResult, Move, UndoResult } from "../domain/changes";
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
export const itemUpdate = (args: Record<string, unknown>): SyncCommand => ({ type: "item_update", uuid: uuid(), args });

/**
 * Sends Todoist sync commands in one request. Uses "item_update" the way Todoist's own
 * tools do, so a repeating task can be moved without losing its repeat rule.
 * Returns the commands Todoist rejected (empty = all applied).
 */
/** Todoist sometimes has a bad minute (HTTP 5xx, "Unknown error"). Commands carry ids, so sending them again is safe. */
export const todoistDown = (e: unknown) => e instanceof ApiError && (e.status >= 500 || /unknown error|todoist support/i.test(e.message));
async function postSync<T>(body: unknown): Promise<T> {
  try { return await api<T>("/api/todoist/sync", { method: "POST", body }); }
  catch (e) {
    if (!todoistDown(e)) throw e;
    await new Promise((r) => setTimeout(r, 2500));
    return api<T>("/api/todoist/sync", { method: "POST", body });
  }
}
export interface SentChange { id: string; what?: ChangeKind; moves?: Move[] }
/** While Todoist is down, changes are kept and sent later (see data/pending.ts). */
type OfflineHandler = (kind: "sync" | "close" | "reopen" | "quick" | "change" | "undo", payload: { commands?: SyncCommand[]; taskId?: string; text?: string; change?: SentChange }) => boolean;
let offline: OfflineHandler | null = null;
export const setOfflineHandler = (h: OfflineHandler | null) => { offline = h; };
export async function sync(commands: SyncCommand[]): Promise<SyncCommand[]> {
  let res: { sync_status?: Record<string, unknown> };
  try { res = await postSync<{ sync_status?: Record<string, unknown> }>({ commands }); }
  catch (e) { if (todoistDown(e) && offline?.("sync", { commands })) return []; throw e; }
  const st = res?.sync_status || {};
  return commands.filter((c) => st[c.uuid] !== "ok");
}
/** Like sync, but also returns Todoist's ids for new items (temp_id → real id). */
export async function syncMapped(commands: SyncCommand[]): Promise<{ failed: SyncCommand[]; ids: Record<string, string> }> {
  const res = await postSync<{ sync_status?: Record<string, unknown>; temp_id_mapping?: Record<string, string> }>({ commands });
  const st = res?.sync_status || {};
  return { failed: commands.filter((c) => st[c.uuid] !== "ok"), ids: res?.temp_id_mapping || {} };
}
export async function syncOrThrow(commands: SyncCommand[]) {
  const bad = await sync(commands);
  if (bad.length) throw new Error(`Todoist rejected ${bad.length} change${bad.length > 1 ? "s" : ""}`);
}

const taskAction = async (id: string, kind: "close" | "reopen") => {
  try { return await api(`/api/todoist/tasks/${encodeURIComponent(id)}/${kind}`, { method: "POST" }); }
  catch (e) { if (todoistDown(e) && offline?.(kind, { taskId: id })) return null; throw e; }
};
export const closeTask = (id: string) => taskAction(id, "close");
export const reopenTask = (id: string) => taskAction(id, "reopen");

/**
 * Changes tasks' dates and times through the server's one path, which remembers what they were (server/changes.ts).
 * Give it an id to note the change before it is made. Kept for later while Todoist is down.
 */
export async function sendChange(what: ChangeKind, moves: Move[], id: string = uuid()): Promise<ChangeResult> {
  if (!moves.length) return { id, rejected: [], gone: [] };
  try { return await api<ChangeResult>("/api/changes", { method: "POST", body: { id, what, moves } }); }
  catch (e) { if (todoistDown(e) && offline?.("change", { change: { id, what, moves } })) return { id, rejected: [], gone: [] }; throw e; }
}
/** The same, failing when Todoist refused any of it, or when none of the tasks is still open there. */
export async function changeOrThrow(what: ChangeKind, moves: Move[], id?: string): Promise<string> {
  const r = await sendChange(what, moves, id);
  if (r.rejected.length) throw new Error(`Todoist rejected ${r.rejected.length} change${r.rejected.length > 1 ? "s" : ""}`);
  if (moves.length && r.gone.length === moves.length) throw new Error(`${moves.length === 1 ? "That task is" : "Those tasks are"} finished or deleted in Todoist`);
  return r.id;
}
export async function sendUndo(id: string): Promise<UndoResult> {
  try { return await api<UndoResult>("/api/changes/undo", { method: "POST", body: { id } }); }
  catch (e) { if (todoistDown(e) && offline?.("undo", { change: { id } })) return { back: 0, left: [] }; throw e; }
}
