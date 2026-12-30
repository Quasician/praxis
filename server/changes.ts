// Carries out changes to tasks' dates and times in Todoist, remembers each one (what the tasks were and what they became),
// and takes one back. The rules are in src/domain/changes.ts; the log is a table in the history database.
// One change at a time, in the order they were asked for, so an undo never overtakes the change it undoes.
import crypto from "crypto";
import { itemFor, moveArgs, stateOf, undoFor, type Change, type ChangeKind, type ChangeResult, type Move, type UndoResult } from "../src/domain/changes";
import type { SyncCommand, Task } from "../src/lib/types";

export class TodoistRefused extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export class NoSuchChange extends Error {}

export interface ChangeLog {
  get(id: string): Change | null;
  save(c: Change): void;
  /** Forgets changes made before this time. */
  prune(before: string): void;
}
/** Kept in memory only: where there is no history database. */
export function memoryLog(): ChangeLog {
  const all = new Map<string, Change>();
  return { get: (id) => all.get(id) ?? null, save: (c) => { all.set(c.id, c); }, prune: (before) => { for (const c of all.values()) if (c.at < before) all.delete(c.id); } };
}

/** How long a change can be taken back. */
const KEEP_DAYS = 30;
/** Todoist takes 100 commands in a sync; ids go in the address, so fewer of those. */
const SYNC_AT_ONCE = 90, READ_AT_ONCE = 50;
const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));

export interface ChangesDeps {
  /** One request to Todoist: its status and body. Rejects when Todoist can't be reached. */
  call(method: "GET" | "POST", path: string, body?: string): Promise<{ status: number; text: string }>;
  log: () => ChangeLog;
  now?: () => Date;
  /** How long to wait before the one retry when Todoist has a bad moment. */
  retryMs?: number;
}

export function createChanges(deps: ChangesDeps) {
  const now = deps.now ?? (() => new Date());

  async function ask<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const once = () => deps.call(method, path, body === undefined ? undefined : JSON.stringify(body));
    // A 5xx or a dropped connection gets one more try. Commands carry ids, so Todoist never does one twice.
    let r = await once().catch(() => null);
    if (!r || r.status >= 500) { await new Promise((ok) => setTimeout(ok, deps.retryMs ?? 2500)); r = await once(); }
    if (r.status >= 400) throw new TodoistRefused(r.text.slice(0, 200) || `Todoist answered ${r.status}`, r.status);
    return JSON.parse(r.text) as T;
  }

  /** These tasks as they are in Todoist now; one that is finished or deleted isn't in the answer. */
  async function read(ids: string[]): Promise<Map<string, Task>> {
    const out = new Map<string, Task>();
    for (const some of chunks(ids, READ_AT_ONCE)) {
      const page = await ask<{ results?: Task[] } | Task[]>("GET", `/tasks?ids=${encodeURIComponent(some.join(","))}&limit=200`);
      for (const t of Array.isArray(page) ? page : page.results ?? []) out.set(t.id, t);
    }
    return out;
  }

  /** Sends one item_update per set of arguments; returns the ids Todoist refused. */
  async function send(updates: Record<string, unknown>[]): Promise<Set<string>> {
    const refused = new Set<string>();
    for (const some of chunks(updates, SYNC_AT_ONCE)) {
      const commands: SyncCommand[] = some.map((args) => ({ type: "item_update", uuid: crypto.randomUUID(), args }));
      const { sync_status: st } = await ask<{ sync_status?: Record<string, unknown> }>("POST", "/sync", { commands });
      for (const c of commands) if (st?.[c.uuid] !== "ok") refused.add(String(c.args["id"]));
    }
    return refused;
  }

  let line: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(fn: () => Promise<T>): Promise<T> => { const p = line.then(fn, fn); line = p.catch(() => undefined); return p; };

  let latest = "";
  /**
   * What Todoist made of a change (a repeat worded its own way, a length dropped with the date), so an undo compares with
   * that. Best effort. Only while nothing newer has been made, and only for a task still on the date it was given:
   * anything else there is somebody's later change, which an undo must see as one.
   */
  async function settle(id: string) {
    const c = deps.log().get(id);
    if (!c || c.undone || latest !== id) return;
    const tasks = await read(c.items.map((i) => i.id));
    deps.log().save({ ...c, items: c.items.map((i) => { const t = tasks.get(i.id); return t && (t.due?.date ?? null) === (i.after.due?.date ?? null) ? { ...i, after: stateOf(t) } : i; }) });
  }

  return {
    /**
     * Makes a change. Asked again with the same id (the window kept it while Todoist was down), it is the same change:
     * what the tasks were before the first try is what an undo goes back to.
     */
    apply: (id: string, what: ChangeKind, moves: Move[]): Promise<ChangeResult> => inTurn(async () => {
      const log = deps.log(), old = log.get(id);
      const tasks = await read(moves.map((m) => m.id));
      const open = moves.filter((m) => tasks.has(m.id)), gone = moves.filter((m) => !tasks.has(m.id)).map((m) => m.id);
      const items = open.map((m) => { const was = old?.items.find((i) => i.id === m.id), item = itemFor(tasks.get(m.id)!, m); return was ? { ...item, before: was.before } : item; });
      if (!items.length) return { id, rejected: [], gone };
      latest = id;
      const change: Change = { id, at: old?.at ?? now().toISOString(), what, items };
      log.save(change);   // before it is sent: a change Todoist made but never confirmed can still be taken back
      const refused = await send(open.map(moveArgs));
      if (refused.size) log.save({ ...change, items: items.filter((i) => !refused.has(i.id)) });
      log.prune(new Date(+now() - KEEP_DAYS * 864e5).toISOString());
      if (refused.size < items.length) void inTurn(() => settle(id)).catch(() => undefined);   // the window needn't wait for it
      return { id, rejected: [...refused], gone };
    }),

    /** Takes a change back. Tasks that have changed since stay as they are; undoing twice does nothing more. */
    undo: (id: string): Promise<UndoResult> => inTurn(async () => {
      const log = deps.log(), c = log.get(id);
      if (!c) throw new NoSuchChange("That change is too old to undo.");
      if (c.undone) return { back: 0, left: [] };
      const tasks = await read(c.items.map((i) => i.id));
      const left: UndoResult["left"] = [], updates: Record<string, unknown>[] = [];
      for (const i of c.items) {
        const u = undoFor(i, tasks.get(i.id));
        if (typeof u === "object") updates.push(u);
        else if (u !== "same") left.push({ id: i.id, name: i.name, why: u });
      }
      const refused = await send(updates);
      for (const i of c.items) if (refused.has(i.id)) left.push({ id: i.id, name: i.name, why: "refused" });
      log.save({ ...c, undone: now().toISOString() });
      return { back: updates.length - refused.size, left };
    }),
  };
}
