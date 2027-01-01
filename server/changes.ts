// Carries out changes to tasks in Todoist, remembers each one (what the tasks were and what they became), and takes one
// back. The rules are in src/domain/changes.ts; the log is a table in the history database.
// One change at a time, in the order they were asked for, so an undo never overtakes the change it undoes.
// While Todoist can't be reached a change waits here, on disk, and is sent once it answers again.
import crypto from "crypto";
import { backSteps, itemFor, stateOf, stepsOf, undoAdded, turnOver, undoFor, wholeState, type AddedItem, type Change, type ChangeItem, type ChangeRequest, type ChangeResult, type LiveTask, type Step, type UndoResult } from "../src/domain/changes";
import { recentChanges } from "../src/domain/recent";
import { changedElsewhere, type SentReport, type WaitingChange } from "../src/domain/waiting";
import { dueFor, floatingDate, isPinned } from "../src/lib/tasks";

export class TodoistRefused extends Error {
  constructor(message: string, public status: number) { super(message); }
}
/** No answer from Todoist at all. */
export class TodoistAway extends Error {}
export class NoSuchChange extends Error {}

export interface ChangeLog {
  get(id: string): Change | null;
  save(c: Change): void;
  /** The newest changes first, this many at most. */
  recent(most: number): Change[];
  /** Forgets changes made before this time. */
  prune(before: string): void;
  /** What waits for Todoist, oldest first. */
  waiting(): WaitingChange[];
  hold(w: WaitingChange): void;
  release(key: string): void;
}
/** Kept in memory only: where there is no history database. */
export function memoryLog(): ChangeLog {
  const all = new Map<string, Change>(), held = new Map<string, WaitingChange>();
  return {
    get: (id) => all.get(id) ?? null, save: (c) => { all.set(c.id, c); }, recent: (most) => [...all.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, most),
    prune: (before) => { for (const c of all.values()) if (c.at < before) all.delete(c.id); },
    waiting: () => [...held.values()], hold: (w) => { held.set(w.key, w); }, release: (key) => { held.delete(key); },
  };
}

/** How long a change can be taken back. */
const KEEP_DAYS = 30;
/** How many the list of recent changes reads. */
const LISTED = 100;
/** Todoist takes 100 commands in a sync; ids go in the address, so fewer of those. */
const SYNC_AT_ONCE = 90, READ_AT_ONCE = 50;
/** How long after Todoist failed to answer before a new change tries it again; and how often what waits is tried. */
const REST_MS = 10_000, TRY_AGAIN_MS = 30_000;
const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));

/** An id for a command that is the same each time the change is sent, so Todoist never does one twice. */
function commandId(change: string, step: Step) {
  const h = crypto.createHash("sha256").update(`${change}\n${step.about}\n${step.type}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Worth trying again later: no answer, a bad moment, or too many calls. */
const later = (e: unknown) => e instanceof TodoistAway || (e instanceof TodoistRefused && (e.status >= 500 || e.status === 429 || /unknown error|todoist support/i.test(e.message)));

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

  async function ask<T>(method: "GET" | "POST", path: string, body?: unknown, tries = 2): Promise<T> {
    const once = () => deps.call(method, path, body === undefined ? undefined : JSON.stringify(body)).catch(() => null);
    // A 5xx or a dropped connection gets one more try. Commands carry ids, so Todoist never does one twice.
    let r = await once();
    if (tries > 1 && (!r || r.status >= 500)) { await new Promise((ok) => setTimeout(ok, deps.retryMs ?? 2500)); r = await once(); }
    if (!r) throw new TodoistAway("Couldn't reach Todoist. Are you online?");
    if (r.status >= 400) throw new TodoistRefused(r.text.slice(0, 200) || `Todoist answered ${r.status}`, r.status);
    return (r.text ? JSON.parse(r.text) : null) as T;
  }

  const listed = (page: { results?: LiveTask[] } | LiveTask[]) => (Array.isArray(page) ? page : page.results ?? []);
  /** These tasks as they are in Todoist now; one that is finished or deleted isn't in the answer. */
  async function read(ids: string[]): Promise<Map<string, LiveTask>> {
    const out = new Map<string, LiveTask>();
    for (const some of chunks(ids, READ_AT_ONCE)) {
      for (const t of listed(await ask("GET", `/tasks?ids=${encodeURIComponent(some.join(","))}&limit=200`))) out.set(t.id, t);
    }
    return out;
  }

  /** Sends commands in order; returns what each refused one was about, and the ids of new tasks by key. */
  async function send(change: string, steps: Step[]): Promise<{ refused: Set<string>; ids: Record<string, string> }> {
    const refused = new Set<string>(), ids: Record<string, string> = {};
    for (const some of chunks(steps, SYNC_AT_ONCE)) {
      const commands = some.map((s) => {
        const parent = s.args["parent_id"];   // a parent added in an earlier batch is known by its id now
        return { type: s.type, uuid: commandId(change, s), ...(s.temp ? { temp_id: s.temp } : {}), args: typeof parent === "string" && ids[parent] ? { ...s.args, parent_id: ids[parent] } : s.args };
      });
      const r = await ask<{ sync_status?: Record<string, unknown>; temp_id_mapping?: Record<string, string> }>("POST", "/sync", { commands });
      some.forEach((s, i) => { if (r.sync_status?.[commands[i]!.uuid] !== "ok") refused.add(s.about); });
      Object.assign(ids, r.temp_id_mapping);
    }
    return { refused, ids };
  }

  let line: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(fn: () => Promise<T>): Promise<T> => { const p = line.then(fn, fn); line = p.catch(() => undefined); return p; };

  /** The last change made to each task here, and the version of the task it left in Todoist. */
  const latest = new Map<string, string>(), mine = new Map<string, string>();
  /**
   * What Todoist made of a change (a repeat's next date or its own wording, a length dropped with the date), so an undo
   * compares with that. Best effort. Only for a task nothing newer here has touched, and, where the date was given, one
   * still on it: anything else there is somebody's later change, which an undo must see as one. So is any other wording
   * of its text, which Todoist keeps as it was given.
   */
  async function settle(id: string) {
    const c = deps.log().get(id);
    if (!c || c.undone) return;
    const ids = [...c.items.map((i) => i.id), ...(c.added ?? []).map((a) => a.id)].filter((x) => latest.get(x) === id);
    if (!ids.length) return;
    const tasks = await read(ids), known = (x: string) => (ids.includes(x) ? tasks.get(x) : undefined);
    for (const t of tasks.values()) if (t.updated_at) mine.set(t.id, t.updated_at);
    deps.log().save({
      ...c,
      items: c.items.map((i): ChangeItem => {
        const t = known(i.id);
        // The last turn of a repeat that ends: it is finished, not on a next date.
        if (!t) return i.closed === "repeat" && ids.includes(i.id) ? { ...i, closed: "once", open: false } : i;
        return i.closed !== "once" && (i.open || (t.due?.date ?? null) === (i.after.due?.date ?? null)) ? { ...i, after: { ...i.after, ...stateOf(t) }, open: false } : i;
      }),
      ...(c.added ? { added: c.added.map((a) => { const t = known(a.id); return t ? { ...a, state: wholeState(t) } : a; }) } : {}),
    });
  }

  /** Adds one line of text the way Todoist reads it, then sets the day and the time zone right. */
  async function addQuick(r: ChangeRequest): Promise<LiveTask> {
    const { text, today } = r.quick!;
    let t: LiveTask;
    // Not tried twice in a row: Todoist can't tell a second try from a second task.
    try { t = await ask<LiveTask>("POST", "/tasks/quick", { text }, 1); }
    catch (e) {
      if (!(e instanceof TodoistRefused && (e.status === 404 || e.status === 405))) throw e;
      t = await ask<LiveTask>("POST", "/tasks", { content: text }, 1);
    }
    // "…6pm" comes back pinned to a time zone (stored in UTC); store it as local time so it stays on the right day.
    const due = !t.due ? (today ? dueFor(t, today) : null) : isPinned(t) && !t.due.is_recurring ? { date: floatingDate(new Date(t.due.date)) } : null;
    if (due) await send(r.id, [{ about: t.id, type: "item_update", args: { id: t.id, due } }]).catch(() => undefined);   // it is added either way
    return due ? { ...t, due } : t;
  }

  /** Makes a change now. One that waited leaves alone what changed in Todoist meanwhile (`skipped`, by name). */
  async function carry(r: ChangeRequest, waited: boolean): Promise<{ result: ChangeResult; made: number; skipped: string[]; refused: string[] }> {
    const log = deps.log(), old = log.get(r.id), moves = r.moves ?? [], adds = r.adds ?? [];
    const tasks = moves.length ? await read(moves.map((m) => m.id)) : new Map<string, LiveTask>();
    const nameOf = (id: string) => tasks.get(id)?.content ?? adds.find((a) => a.key === id)?.content ?? "a task";
    const newer = waited ? moves.filter((m) => changedElsewhere(m, tasks.get(m.id), mine.get(m.id))) : [];
    const open = moves.filter((m) => tasks.has(m.id) && !newer.includes(m) && !turnOver(m, tasks.get(m.id)!, old?.items.find((i) => i.id === m.id)));
    // Finishing a task that is finished already is no failure.
    const gone = moves.filter((m) => !tasks.has(m.id) && !m.close).map((m) => m.id);
    const items = open.map((m) => { const was = old?.items.find((i) => i.id === m.id), item = itemFor(tasks.get(m.id)!, m); return was ? { ...item, before: was.before, closed: was.closed } : item; });
    // One finished by a first try whose answer was lost is still part of this change.
    const kept = (old?.items ?? []).filter((i) => i.closed && !items.some((x) => x.id === i.id));
    const base: Change = { id: r.id, at: old?.at ?? now().toISOString(), what: r.what, items: [...items, ...kept] };
    let ids: Record<string, string> = {}, refused = new Set<string>(), added: AddedItem[] = [];
    if (items.length || adds.length) {
      if (items.length) log.save(base);   // before it is sent: a change Todoist made but never confirmed can still be taken back
      for (const i of items) latest.set(i.id, r.id);
      ({ refused, ids } = await send(r.id, stepsOf(open, adds)));
      added = adds.flatMap((a): AddedItem[] => { const id = ids[a.key]; return id && !refused.has(a.key) ? [{ id, name: a.content, parent: a.parent_id ? ids[a.parent_id] ?? a.parent_id : null, state: null }] : []; });
    }
    if (r.quick) { const t = await addQuick(r); ids = { ...ids, quick: t.id }; added.push({ id: t.id, name: t.content, parent: t.parent_id ?? null, state: null }); }
    for (const a of added) latest.set(a.id, r.id);
    if (base.items.length || added.length) log.save({ ...base, items: base.items.filter((i) => !refused.has(i.id)), ...(added.length ? { added } : {}) });
    log.prune(new Date(+now() - KEEP_DAYS * 864e5).toISOString());
    return {
      result: { id: r.id, rejected: [...refused], gone, ids }, made: items.filter((i) => !refused.has(i.id)).length + added.length,
      skipped: newer.map((m) => nameOf(m.id)), refused: [...refused].map(nameOf),
    };
  }

  async function takeBack(id: string): Promise<UndoResult> {
    const log = deps.log(), c = log.get(id);
    if (!c) throw new NoSuchChange("That change is too old to undo.");
    if (c.undone) return { back: 0, left: [] };
    const added = c.added ?? [], tasks = await read([...c.items, ...added].map((i) => i.id));
    const left: UndoResult["left"] = [], steps: Step[] = [], about = new Map<string, string>();
    for (const i of c.items) {
      const u = undoFor(i, tasks.get(i.id));
      if (typeof u === "object") { steps.push(...backSteps(i.id, u)); about.set(i.id, i.name); }
      else if (u !== "same") left.push({ id: i.id, name: i.name, why: u });
    }
    const children = new Map<string, string[]>();
    for (const a of added) if (tasks.has(a.id)) children.set(a.id, listed(await ask("GET", `/tasks?parent_id=${encodeURIComponent(a.id)}&limit=200`)).map((t) => t.id));
    const mineToo = undoAdded(added, tasks, children);
    left.push(...mineToo.left);
    // The deepest first: deleting a task takes its steps with it, and a second delete would be refused.
    for (const x of [...mineToo.remove].reverse()) { steps.push({ about: x, type: "item_delete", args: { id: x } }); about.set(x, added.find((a) => a.id === x)?.name ?? ""); }
    const { refused } = await send(`undo ${id}`, steps);
    for (const x of refused) left.push({ id: x, name: about.get(x) ?? "", why: "refused" });
    for (const x of about.keys()) { latest.set(x, `undo ${id}`); mine.delete(x); }
    const back = about.size - refused.size;
    // With nothing put back it isn't undone: the list of changes still offers it.
    if (back || !left.length) log.save({ ...c, undone: now().toISOString() });
    return { back, left };
  }

  // ---------- while Todoist can't be reached ----------
  let timer: ReturnType<typeof setTimeout> | undefined, awayAt = 0, stopped = false;
  let report: SentReport = { sent: 0, skipped: [], refused: [] };
  function schedule(ms: number) {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => { void inTurn(drain).catch(() => undefined); }, ms);
    timer.unref();
  }
  function hold(w: WaitingChange) { deps.log().hold(w); schedule(TRY_AGAIN_MS); }

  /** Sends what waits, oldest first. Stops, to try again later, when Todoist still doesn't answer. Says whether all went. */
  async function drain(): Promise<boolean> {
    for (const w of deps.log().waiting()) {
      try {
        if (w.undo) {
          const r = await takeBack(w.undo).catch((e: unknown) => { if (e instanceof NoSuchChange) return { back: 0, left: [] } as UndoResult; throw e; });
          report.sent += r.back;
          for (const x of r.left) if (x.why === "changed") report.skipped.push(x.name); else if (x.why === "refused") report.refused.push(x.name);
        } else if (w.change) {
          const r = await carry(w.change, true);
          report.sent += r.made; report.skipped.push(...r.skipped); report.refused.push(...r.refused);
          await settle(w.change.id).catch(() => undefined);   // now, so the next one waiting knows this one's version
        }
      } catch (e) {
        // Signed out counts as away too: nothing you did is dropped for that.
        if (later(e) || (e instanceof TodoistRefused && e.status === 401)) { awayAt = Date.now(); schedule(TRY_AGAIN_MS); return false; }
        report.refused.push(...w.names);   // refused for good: say so rather than try for ever
      }
      deps.log().release(w.key);
    }
    return true;
  }
  /** Whether a change can go now: nothing older is waiting, or all of that has just gone. */
  async function clear(): Promise<boolean> {
    if (!deps.log().waiting().length) return true;
    return Date.now() - awayAt > REST_MS ? drain() : false;
  }

  return {
    /**
     * Makes a change. Asked again with the same id, it is the same change: what the tasks were before the first try is
     * what an undo goes back to.
     */
    apply: (r: ChangeRequest): Promise<ChangeResult> => inTurn(async () => {
      if (await clear()) {
        try {
          const { result, made } = await carry(r, false);
          if (made || deps.log().get(r.id)?.items.some((i) => i.open)) void inTurn(() => settle(r.id)).catch(() => undefined);   // the window needn't wait for it
          return result;
        } catch (e) { if (!later(e)) throw e; awayAt = Date.now(); }
      }
      const known = new Map((deps.log().get(r.id)?.items ?? []).map((i) => [i.id, i.name]));
      hold({ key: r.id, at: now().toISOString(), change: r, ids: (r.moves ?? []).map((m) => m.id),
        names: [...(r.moves ?? []).map((m) => m.content ?? known.get(m.id) ?? "a task"), ...(r.adds ?? []).map((a) => a.content), ...(r.quick ? [r.quick.text] : [])] });
      return { id: r.id, rejected: [], gone: [], ids: {}, waiting: true };
    }),

    /** Takes a change back. Tasks that have changed since stay as they are; undoing twice does nothing more. */
    undo: (id: string): Promise<UndoResult> => inTurn(async () => {
      const log = deps.log(), w = log.waiting().find((x) => x.key === id);
      if (w) {
        log.release(id);
        if (!log.get(id)) return { back: w.names.length, left: [] };   // it never left
      }
      if (await clear()) {
        try { return await takeBack(id); } catch (e) { if (!later(e)) throw e; awayAt = Date.now(); }
      }
      const c = log.get(id);
      if (!c) throw new NoSuchChange("That change is too old to undo.");
      hold({ key: `undo ${id}`, at: now().toISOString(), undo: id, ids: c.items.map((i) => i.id), names: [...c.items, ...(c.added ?? [])].map((i) => i.name) });
      return { back: 0, left: [] };
    }),

    /** What waits for Todoist: one entry per change, with its tasks. */
    waiting: () => deps.log().waiting().map((w) => ({ key: w.key, ids: w.ids })),
    /** Whether Todoist was asked to make this change: not while it waits, nor when there was nothing to do. */
    went: (id: string): boolean => !!deps.log().get(id),
    /** What was changed lately, newest first. */
    recent: () => recentChanges(deps.log().recent(LISTED), deps.log().waiting(), now()),
    /** Tries what waits now. */
    sendNow: () => inTurn(drain),
    /** What became of changes that waited, since this was last asked. */
    takeReport: (): SentReport => { const r = report; report = { sent: 0, skipped: [], refused: [] }; return r; },
    /** Starts sending what an earlier run left waiting. */
    start: () => schedule(3000),
    stop: () => { stopped = true; clearTimeout(timer); },
  };
}

export type Changes = ReturnType<typeof createChanges>;
