// The one path for changes to tasks' dates and times: what an undo puts back, what it leaves alone, and the log behind it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import fc from "fast-check";
import { backSteps, changeFrom, itemFor, joinUndos, moveArgs, undoFor, undoNote, type ChangeKind, stepsOf, turnOver, undoAdded, wholeState, type LiveTask, type Move } from "../src/domain/changes";
import { ChangeBody } from "../src/domain/requests";
import { check } from "../src/domain/validate";
import { NoSuchChange, createChanges, memoryLog } from "../server/changes";
import { openHistoryDb } from "../server/historyDb";
import type { Task } from "../src/lib/types";

const task = (id: string, o: Partial<Task> = {}): Task => ({ id, content: `Task ${id}`, project_id: "p", priority: 1, due: { date: "2026-12-30" }, duration: null, labels: [], ...o }) as Task;
const weekly = { date: "2026-12-30T09:00:00", string: "every wed 9am", is_recurring: true, lang: "en" };
const to = (id: string, date: string | null, more: Partial<Move> = {}): Move => ({ id, due: date ? { date } : null, ...more });
const after = (t: Task, m: Move): Task => ({ ...t, ...moveArgs(m) }) as Task;
const put = (update: Record<string, unknown> | null, more = {}) => ({ reopen: false, place: null, update, ...more });

// ---------- the rules ----------

test("changes: an undo puts back the date, the repeat and the length, and nothing it didn't change", () => {
  const t = task("a", { due: weekly, duration: { amount: 30, unit: "minute" } }), m = to("a", "2027-01-02", { duration: null });
  assert.deepEqual(undoFor(itemFor(t, m), after(t, m)), put({ id: "a", due: weekly, duration: { amount: 30, unit: "minute" } }));
  const only = to("a", "2027-01-02");
  assert.deepEqual(undoFor(itemFor(t, only), after(t, only)), put({ id: "a", due: weekly }));
});

test("changes: undoing Someday takes its label off and keeps labels added since", () => {
  const t = task("a", { due: weekly, labels: ["home"] }), m = to("a", null, { labels: ["home", "someday"] });
  assert.deepEqual(undoFor(itemFor(t, m), { ...after(t, m), labels: ["home", "someday", "ctx-money"] }), put({ id: "a", due: weekly, labels: ["home", "ctx-money"] }));
  const back = task("b", { due: null, labels: ["someday"] }), out = to("b", "2027-01-02", { labels: [] });
  assert.deepEqual(undoFor(itemFor(back, out), after(back, out)), put({ id: "b", due: null, labels: ["someday"] }));
});

test("changes: a task moved, given another length or another repeat since stays; a finished one is gone; one already back is left", () => {
  const t = task("a", { duration: { amount: 30, unit: "minute" } }), m = to("a", "2027-01-02"), item = itemFor(t, m);
  assert.equal(undoFor(item, { ...t, due: { date: "2027-01-05" } }), "changed");
  assert.equal(undoFor(item, { ...after(t, m), duration: { amount: 45, unit: "minute" } }), "changed");
  assert.equal(undoFor(item, { ...after(t, m), due: { date: "2027-01-02", is_recurring: true, string: "every day" } }), "changed");
  assert.equal(undoFor(item, undefined), "gone");
  assert.equal(undoFor(item, t), "same");
});

test("changes: undoing any change gives the task its date, repeat, length and labels back", () => {
  const due = fc.option(fc.record({ date: fc.constantFrom("2026-12-30", "2026-12-31T09:00:00", "2027-01-04"), rule: fc.option(fc.constantFrom("every day", "every wed")) }), { nil: null })
    .map((d) => d && { date: d.date, ...(d.rule ? { string: d.rule, is_recurring: true } : {}) });
  const length = fc.option(fc.constantFrom({ amount: 30, unit: "minute" as const }, { amount: 60, unit: "minute" as const }), { nil: null });
  const labels = fc.uniqueArray(fc.constantFrom("someday", "home", "deep"));
  fc.assert(fc.property(due, length, labels, due, fc.option(length, { nil: undefined }), fc.option(labels, { nil: undefined }), (d, l, ls, d2, l2, ls2) => {
    const t = task("a", { due: d, duration: l, labels: ls }), m: Move = { id: "a", due: d2, ...(l2 !== undefined ? { duration: l2 } : {}), ...(ls2 ? { labels: ls2 } : {}) };
    const now = after(t, m), u = undoFor(itemFor(t, m), now);
    const back = typeof u === "object" ? { ...now, ...u.update } as Task : now;
    assert.notEqual(u, "changed");
    assert.deepEqual([back.due, back.duration, [...back.labels!].sort()], [t.due, t.duration, [...ls].sort()]);
  }));
});

test("changes: undoing any edit gives every field back, and touches only what the edit changed", () => {
  const opt = <T>(...xs: T[]) => fc.option(fc.constantFrom(...xs), { nil: undefined });
  const state = fc.record({ content: fc.constantFrom("A", "B"), description: fc.constantFrom("", "n"), priority: fc.constantFrom(1, 4), deadline: fc.constantFrom(null, { date: "2027-02-01" }), project_id: fc.constantFrom("p", "q"), section_id: fc.constantFrom(null, "s"), parent_id: fc.constantFrom(null, "up") });
  const edit = fc.record({ content: opt("A", "C"), description: opt("", "m"), priority: opt(1, 3), deadline: opt(null, { date: "2027-03-01" }), project_id: opt("q", "r") });
  fc.assert(fc.property(state, edit, (t0, e) => {
    const t = { ...task("a"), ...t0 } as LiveTask, { project_id, ...text } = e, m = { id: "a", ...text, ...(project_id ? { project_id } : {}) } as Move;
    const now = { ...after(t, m), ...(project_id ? { project_id, section_id: null, parent_id: null } : {}) } as LiveTask;
    const u = undoFor(itemFor(t, m), now);
    assert.ok(u === "same" || typeof u === "object", String(u));
    const back = u === "same" ? now : { ...now, ...u.update, ...(u.place ?? {}) };
    assert.deepEqual(wholeState(back as LiveTask), wholeState(t));
    assert.equal((back as LiveTask).priority, t.priority);
    if (typeof u === "object") for (const k of Object.keys(u.update ?? {})) assert.ok(k === "id" || k in m, k);
  }), { numRuns: 500 });
});

test("changes: a task goes back under its parent, else into its section, else its project; one moved again since stays", () => {
  const at = (section_id: string | null, parent_id: string | null) => backSteps("a", { reopen: true, place: { project_id: "p", section_id, parent_id }, update: { id: "a", priority: 1 } });
  assert.deepEqual(at("s", "up").map((x) => [x.about, x.type, x.args]), [["a", "item_uncomplete", { id: "a" }], ["a", "item_move", { id: "a", parent_id: "up" }], ["a", "item_update", { id: "a", priority: 1 }]]);
  assert.deepEqual([at("s", null)[1]!.args, at(null, null)[1]!.args], [{ id: "a", section_id: "s" }, { id: "a", project_id: "p" }]);
  assert.deepEqual(backSteps("a", { reopen: false, place: null, update: null }), []);
  const t = task("a"), item = itemFor(t, { id: "a", project_id: "q" });
  assert.equal(undoFor(item, { ...t, project_id: "r" }), "changed");
  assert.equal(undoFor(item, t), "same");
});

test("changes: commands go edits first, then new tasks, finishing last, and a batch of them reads back as one change", () => {
  const moves: Move[] = [{ id: "a", labels: ["x"], close: true }, { id: "b", description: "d", deadline: null, project_id: "q" }], adds = [{ key: "k", content: "New", description: "n", project_id: "p", parent_id: "a", child_order: 2 }];
  const steps = stepsOf(moves, adds);
  assert.deepEqual(steps, [
    { about: "a", type: "item_update", args: { id: "a", labels: ["x"] } }, { about: "b", type: "item_update", args: { id: "b", description: "d", deadline: null } }, { about: "b", type: "item_move", args: { id: "b", project_id: "q" } },
    { about: "k", type: "item_add", temp: "k", args: { content: "New", description: "n", project_id: "p", parent_id: "a", child_order: 2 } }, { about: "a", type: "item_close", args: { id: "a" } },
  ]);
  assert.deepEqual(changeFrom([...steps.map((s) => ({ type: s.type, args: s.args, ...(s.temp ? { temp_id: s.temp } : {}) })), { type: "note_add", args: { id: "z" } }, { type: "item_close", args: {} }], () => "new"), { moves, adds });
  assert.deepEqual(stepsOf([{ id: "a" }], [{ key: "k", content: "Only" }]), [{ about: "k", type: "item_add", temp: "k", args: { content: "Only" } }]);
});

test("changes: a new task moved, dated, timed or described since is yours, and so is one never read back", () => {
  const t: LiveTask = { ...task("a", { due: null }), description: "" }, one = { id: "a", name: "A", parent: null, state: wholeState(t) };
  const kept = (now: LiveTask, x = one as Parameters<typeof undoAdded>[0][number]) => undoAdded([x], new Map([["a", now]]), new Map()).left.map((l) => l.why);
  assert.deepEqual(kept(t), []);
  for (const c of [{ description: "x" }, { due: { date: "2027-01-01" } }, { duration: { amount: 5, unit: "minute" as const } }, { project_id: "q" }, { parent_id: "up" }]) assert.deepEqual(kept({ ...t, ...c }), ["changed"], JSON.stringify(c));
  assert.deepEqual(kept({ ...t, labels: ["ctx-home"], priority: 4 }), []);   // Praxis's own label and star aren't your work
  assert.deepEqual(kept(t, { ...one, state: null }), ["changed"]);
});

test("changes: the note after an undo says what stayed and why, and nothing when all went back", () => {
  const x = (name: string, why: "changed" | "gone" | "refused") => ({ id: name, name, why });
  assert.equal(undoNote({ back: 3, left: [] }), null);
  assert.equal(undoNote({ back: 0, left: [x("Call", "changed")] }), "“Call” has changed since, so it stays as it is.");
  assert.equal(undoNote({ back: 2, left: [x("A", "changed"), x("B", "changed"), x("C", "changed"), x("D", "gone"), x("E", "refused")] }),
    "Put 2 back. “A”, “B” and 1 more have changed since, so they stay as they are. “D” is finished or deleted. “E” couldn't be put back.");
  assert.deepEqual(joinUndos([{ back: 1, left: [] }, { back: 2, left: [x("A", "gone")] }]), { back: 3, left: [x("A", "gone")] });
});

test("changes: only changes with a real id, a known kind and proper dates are accepted", () => {
  const ok = { id: "0b7a6b1e-1111-4222-8333-444455556666", what: "move", moves: [{ id: "abc", due: weekly }, { id: "d", due: null, labels: ["someday"] }] };
  assert.ok(check(ChangeBody, ok).ok);
  for (const bad of [{ ...ok, id: "x" }, { ...ok, what: "delete" }, { ...ok, moves: [] }, { ...ok, moves: [{ id: "a/b", due: null }] }, { ...ok, moves: [{ id: "a", due: { date: "tomorrow" } }] }, { ...ok, moves: [{ id: "a", priority: 9 }] }, { ...ok, moves: [{ id: "a", due: {} }] }, { ...ok, adds: [{ key: "k" }] }]) assert.equal(check(ChangeBody, bad).ok, false, JSON.stringify(bad));
});

// ---------- carrying them out ----------

/** A small Todoist: open and finished tasks, a list of what was sent, and ways to fail. */
function todoist(...open: Task[]) {
  const tasks = new Map<string, LiveTask>(open.map((t) => [t.id, { ...t, updated_at: "v0" }])), finished = new Map<string, LiveTask>(), done = new Map<string, unknown>();
  let v = 0, n = 0;
  const put = (id: string, t: Partial<LiveTask>) => { tasks.set(id, { ...tasks.get(id)!, ...t, updated_at: `v${++v}` }); };
  const s = { tasks, finished, sent: [] as Record<string, unknown>[], types: [] as string[], reads: 0, down: 0, lost: 0, refuse: new Set<string>(), put,
    call: async (_m: string, p: string, body?: string) => {
      if (s.down > 0) { s.down--; return { status: 503, text: "down" }; }
      if (p.startsWith("/tasks?")) {
        s.reads++;
        const q = new URLSearchParams(p.split("?")[1]), ids = q.get("ids")?.split(",");
        assert.ok((ids?.length ?? 0) <= 50, "too many ids at once");
        return { status: 200, text: JSON.stringify({ results: ids ? ids.flatMap((i) => tasks.get(i) ?? []) : [...tasks.values()].filter((t) => t.parent_id === q.get("parent_id")) }) };
      }
      if (p === "/tasks/quick") {
        const id = `q${++n}`, text = (JSON.parse(body!) as { text: string }).text;
        put(id, { ...task(id), content: text.replace(/ 6pm$/, ""), due: / 6pm$/.test(text) ? { date: "2026-12-31T02:00:00Z", timezone: "America/Los_Angeles" } as Task["due"] : null });
        return { status: 200, text: JSON.stringify(tasks.get(id)) };
      }
      const { commands } = JSON.parse(body!) as { commands: { uuid: string; type: string; temp_id?: string; args: Record<string, unknown> }[] };
      assert.ok(commands.length <= 90, "too many commands at once");
      const st: Record<string, unknown> = {}, map: Record<string, string> = {};
      for (const c of commands) {
        const id = String(c.args["id"]);
        if (done.has(c.uuid)) { st[c.uuid] = "ok"; continue; }   // Todoist does a command once
        if (s.refuse.has(id) || s.refuse.has(c.type) || (c.temp_id && s.refuse.has(c.temp_id))) { st[c.uuid] = { error: "no" }; continue; }
        const t = tasks.get(id);
        if (c.type !== "item_add" && !t && !(c.type === "item_uncomplete" && finished.has(id))) { st[c.uuid] = { error: "no such task" }; continue; }
        st[c.uuid] = "ok"; done.set(c.uuid, 1); s.sent.push(c.args); s.types.push(c.type);
        const words = c.args["due"] as { date?: string; string?: string } | null | undefined;
        if (c.type === "item_update") put(id, { ...c.args, ...(words && !words.date ? { due: { date: "2027-01-08", string: words.string!, is_recurring: true } } : {}) } as Partial<LiveTask>);
        else if (c.type === "item_move") put(id, c.args["parent_id"] ? { parent_id: String(c.args["parent_id"]) } : c.args["section_id"] ? { section_id: String(c.args["section_id"]) } : { project_id: String(c.args["project_id"]), section_id: null, parent_id: null });
        else if (c.type === "item_close") { if (t!.due?.is_recurring) put(id, { due: { ...t!.due, date: "2027-01-06T09:00:00" } }); else { finished.set(id, t!); tasks.delete(id); } }
        else if (c.type === "item_uncomplete") { tasks.set(id, finished.get(id)!); finished.delete(id); }
        else if (c.type === "item_delete") tasks.delete(id);
        else if (c.type === "item_add") { const made = `n${++n}`; map[c.temp_id!] = made; const up = c.args["parent_id"] as string | undefined; put(made, { ...task(made, { due: null }), ...c.args, ...(up ? { parent_id: map[up] ?? up } : {}) }); }
      }
      if (s.lost > 0) { s.lost--; return { status: 502, text: "lost" }; }   // done, but the answer never arrived
      return { status: 200, text: JSON.stringify({ sync_status: st, temp_id_mapping: map }) };
    } };
  return s;
}
/** The server's changes over that Todoist, with the plain moves of dates written short. */
const over = (deps: Parameters<typeof createChanges>[0]) => { const c = createChanges(deps); return { ...c, change: c.apply, apply: (id: string, what: ChangeKind, moves: Move[]) => c.apply({ id, what, moves }) }; };
const setup = (...open: Task[]) => { const td = todoist(...open), log = memoryLog(); return { td, log, changes: over({ call: td.call, log: () => log, retryMs: 0 }) }; };
const settled = () => new Promise((r) => setTimeout(r, 5));
const date = (s: ReturnType<typeof todoist>, id: string) => s.tasks.get(id)?.due?.date ?? null;

test("changes: a batch goes to Todoist and one undo puts it all back, but not twice", async () => {
  const many = Array.from({ length: 200 }, (_, i) => task(`t${i}`, { due: i % 2 ? weekly : { date: "2026-12-30" } }));
  const { td, changes } = setup(...many);
  assert.deepEqual(await changes.apply("c1", "week", many.map((t) => to(t.id, "2027-01-02"))), { id: "c1", rejected: [], gone: [], ids: {} });
  assert.ok(many.every((t) => date(td, t.id) === "2027-01-02"));
  assert.deepEqual(await changes.undo("c1"), { back: 200, left: [] });
  assert.ok(many.every((t) => date(td, t.id) === t.due!.date));
  assert.equal(td.tasks.get("t1")!.due!.string, "every wed 9am");
  const n = td.sent.length;
  assert.deepEqual(await changes.undo("c1"), { back: 0, left: [] });
  assert.equal(td.sent.length, n);
});

test("changes: what you moved or finished since the change is left alone", async () => {
  const { td, changes } = setup(task("a"), task("b"), task("c"));
  await changes.apply("c1", "move", ["a", "b", "c"].map((i) => to(i, "2027-01-02")));
  await new Promise((r) => setTimeout(r, 5));   // Todoist's own wording of the change has been noted
  td.tasks.set("b", { ...td.tasks.get("b")!, due: { date: "2027-01-09" } });
  td.tasks.delete("c");
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [{ id: "b", name: "Task b", why: "changed" }, { id: "c", name: "Task c", why: "gone" }] });
  assert.deepEqual([date(td, "a"), date(td, "b")], ["2026-12-30", "2027-01-09"]);
});

test("changes: a date Todoist words its own way, or a length it drops, doesn't count as your change", async () => {
  const { td, changes } = setup(task("a", { duration: { amount: 30, unit: "minute" } }));
  await changes.apply("c1", "someday", [to("a", null)]);
  td.tasks.set("a", { ...td.tasks.get("a")!, duration: null });   // Todoist drops the length with the date
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [] });
  assert.deepEqual(td.tasks.get("a")!.duration, { amount: 30, unit: "minute" });
});

test("changes: a refused task is reported and isn't part of the undo; a finished one is never sent", async () => {
  const { td, changes } = setup(task("a"), task("b"));
  td.refuse.add("b");
  assert.deepEqual(await changes.apply("c1", "move", [to("a", "2027-01-02"), to("b", "2027-01-02"), to("z", "2027-01-02")]), { id: "c1", rejected: ["b"], gone: ["z"], ids: {} });
  assert.deepEqual(td.sent.map((a) => a["id"]), ["a"]);
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [] });
});

test("changes: one bad moment is tried again; one that Todoist made but never confirmed is made once and still undoes to the start", async () => {
  const { td, changes } = setup(task("a"), task("r", { due: weekly }));
  td.down = 1;
  await changes.apply("c0", "move", [to("a", "2026-12-31")]);
  assert.equal(date(td, "a"), "2026-12-31");
  td.lost = 2;   // Todoist makes the change but both answers are lost
  assert.equal((await changes.change({ id: "c1", what: "move", moves: [to("a", "2027-01-02"), { id: "r", close: true }] })).waiting, true);
  assert.deepEqual(changes.waiting(), [{ key: "c1", ids: ["a", "r"] }]);
  await changes.sendNow();
  assert.equal(td.types.filter((t) => t === "item_close").length, 1);   // the repeat moved on one turn, not two
  await changes.undo("c1");
  assert.deepEqual([date(td, "a"), date(td, "r")], ["2026-12-31", weekly.date]);
});

test("changes: an undo asked for right behind its change waits its turn", async () => {
  const { td, changes } = setup(task("a"));
  const [, r] = await Promise.all([changes.apply("c1", "time", [to("a", "2027-01-02")]), changes.undo("c1")]);
  assert.deepEqual(r, { back: 1, left: [] });
  assert.equal(date(td, "a"), "2026-12-30");
  await assert.rejects(changes.undo("never"), NoSuchChange);
});

test("changes: a second change made right behind the first is a change since, for the first one's undo", async () => {
  const { td, changes } = setup(task("a", { duration: { amount: 30, unit: "minute" } }));
  const length = (amount: number) => [to("a", "2027-01-02", { duration: { amount, unit: "minute" } })];
  await Promise.all([changes.apply("c1", "time", length(45)), changes.apply("c2", "time", length(60))]);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual((await changes.undo("c1")).left.map((x) => x.why), ["changed"]);
  assert.deepEqual(await changes.undo("c2"), { back: 1, left: [] });
  assert.equal(td.tasks.get("a")!.duration!.amount, 45);
  assert.deepEqual(changes.recent().map((r) => [r.id, r.undone]).sort(), [["c1", false], ["c2", true]], "an undo that put nothing back can be tried again");
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [] });
  assert.equal(td.tasks.get("a")!.duration!.amount, 30);
  assert.ok(changes.recent().every((r) => r.undone));
});

// ---------- one path ----------

test("changes: nothing in the window writes a task to Todoist itself", () => {
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
  const direct = files("src").filter((f) => !f.startsWith(path.join("src", "domain"))).flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter((l) => /"item_\w+"|\/api\/todoist\/(sync|tasks\/quick)/.test(l)).map((l) => `${f}: ${l.trim()}`));
  // Only a comment (addComment); the relay refuses the rest (tests/todoistRelay.test.ts).
  assert.equal(direct.length, 1, `use changeOrThrow or sendChange (src/lib/api.ts), so it can be undone:\n${direct.join("\n")}`);
});

test("changes: the log is kept in the history database across restarts, and old changes are forgotten", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "praxis-chg-")), "h.sqlite");
  const td = todoist(task("a")), db = openHistoryDb(file)!;
  await over({ call: td.call, log: () => db.changes, now: () => new Date("2026-11-01T12:00:00Z") }).apply("old", "move", [to("a", "2026-11-03")]);
  await over({ call: td.call, log: () => db.changes, now: () => new Date("2026-12-30T12:00:00Z") }).apply("new", "move", [to("a", "2027-01-02")]);
  await new Promise((r) => setTimeout(r, 10));
  db.close();
  const again = openHistoryDb(file)!;
  assert.equal(again.changes.get("old"), null);
  assert.deepEqual(await over({ call: td.call, log: () => again.changes }).undo("new"), { back: 1, left: [] });
  assert.equal(date(td, "a"), "2026-11-03");
  again.close();
});

// ---------- finishing, adding, editing ----------

test("changes: undoing a finished task opens it again with the labels it had; a repeating one goes back to its date", async () => {
  const { td, changes } = setup(task("a", { labels: ["home"] }), task("r", { due: weekly }));
  await changes.change({ id: "c1", what: "drop", moves: [{ id: "a", labels: ["home", "dropped"], close: true }, { id: "r", close: true }] });
  await settled();
  assert.equal(td.tasks.has("a"), false);
  assert.equal(date(td, "r"), "2027-01-06T09:00:00");
  assert.deepEqual(await changes.undo("c1"), { back: 2, left: [] });
  assert.deepEqual(td.tasks.get("a")!.labels, ["home"]);
  assert.deepEqual(td.tasks.get("r")!.due, weekly);
});

test("changes: a turn is over once its date has passed the day, or once this change has finished it", () => {
  const t = task("a", { due: weekly }), m: Move = { id: "a", close: true, by: "2026-12-30" };
  const was = itemFor(t, m), { open: _open, ...settled } = was;
  assert.equal(turnOver(m, t, undefined), false);
  assert.equal(turnOver({ ...m, by: "2026-12-29" }, t, undefined), true);
  assert.equal(turnOver(m, t, was), false, "sent, but Todoist's answer was never seen: ask again");
  assert.equal(turnOver(m, t, settled), true, "finished already, even if the next turn is today too");
  assert.equal(turnOver(m, t, itemFor(t, { id: "a", priority: 2 })), false);
  assert.equal(turnOver({ id: "a", by: "2026-12-29" }, t, undefined), false, "only for finishing");
  assert.equal(turnOver({ id: "a", close: true }, t, settled), false, "only when a day is given");
});

test("changes: a turn of a repeat is finished only while it is due by its day, and only once", async () => {
  const { td, log, changes } = setup(task("a", { due: weekly }), task("b", { due: weekly }), task("c", { due: weekly }), task("d", { due: null }));
  const turn = (id: string, by = "2026-12-30"): Move => ({ id, close: true, by });
  assert.deepEqual(await changes.apply("early", "done", [turn("a", "2026-12-29")]), { id: "early", rejected: [], gone: [], ids: {} });
  assert.deepEqual([td.types, log.get("early"), changes.went("early")], [[], null, false], "its turn is later: nothing to do, nothing to undo");
  await changes.apply("one", "done", [turn("a")]);
  await changes.apply("two", "done", [turn("a")]);
  await changes.apply("one", "done", [turn("a", "2027-02-01")]);
  assert.deepEqual([td.types, date(td, "a"), changes.went("one"), changes.went("two")], [["item_close"], "2027-01-06T09:00:00", true, false]);
  await changes.apply("none", "done", [turn("d")]);
  assert.ok(td.tasks.has("d"), "with no date there is no turn to finish");
  // Done, but the answer never came: the same change waits, finds the turn over, and can still be taken back.
  td.lost = 2;
  assert.equal((await changes.apply("lost", "done", [turn("b")])).waiting, true);
  assert.equal(await changes.sendNow(), true);
  assert.equal(td.types.filter((t) => t === "item_close").length, 2);
  assert.deepEqual(await changes.undo("lost"), { back: 1, left: [] });
  assert.equal(date(td, "b"), weekly.date);
  // It waits, and is ticked on the phone meanwhile: the next turn stays.
  td.down = 2;
  await changes.apply("late", "done", [turn("c")]);
  td.put("c", { due: { ...weekly, date: "2027-01-06T09:00:00" } });
  await changes.sendNow();
  assert.deepEqual([td.types.filter((t) => t === "item_close").length, date(td, "c")], [2, "2027-01-06T09:00:00"]);
});

test("changes: undoing a finished repeat you have moved since leaves it, and one you opened again yourself isn't opened twice", async () => {
  const { td, changes } = setup(task("a"), task("r", { due: weekly }));
  await changes.change({ id: "c1", what: "done", moves: [{ id: "r", close: true }, { id: "a", close: true }] });
  await settled();
  td.put("r", { due: { ...weekly, date: "2027-01-20" } });
  td.tasks.set("a", td.finished.get("a")!);
  assert.deepEqual(await changes.undo("c1"), { back: 0, left: [{ id: "r", name: "Task r", why: "changed" }] });
  assert.ok(!td.types.includes("item_uncomplete"));
});

test("changes: two repeats ticked one right after the other both go back", async () => {
  const { td, changes } = setup(task("a", { due: weekly }), task("b", { due: weekly }));
  await Promise.all(["a", "b"].map((id) => changes.change({ id: `c-${id}`, what: "done", moves: [{ id, close: true }] })));
  await settled();
  assert.deepEqual(await changes.undo("c-a"), { back: 1, left: [] });
  assert.deepEqual(await changes.undo("c-b"), { back: 1, left: [] });
  assert.deepEqual([date(td, "a"), date(td, "b")], [weekly.date, weekly.date]);
});

test("changes: finishing a task that is finished already is fine", async () => {
  const { changes } = setup();
  assert.deepEqual(await changes.change({ id: "c1", what: "done", moves: [{ id: "x", close: true }] }), { id: "c1", rejected: [], gone: [], ids: {} });
});

test("changes: undoing an edit puts back only what it changed, in its section, and not over a newer edit", async () => {
  const { td, changes } = setup({ ...task("a", { content: "Old", description: "notes" }), section_id: "s1" } as Task, task("b"));
  await changes.change({ id: "c1", what: "edit", moves: [{ id: "a", content: "New", priority: 4, project_id: "q" }] });
  await settled();
  td.put("a", { description: "more notes", due: { date: "2027-02-01" } });
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [] });
  const a = td.tasks.get("a")!;
  assert.deepEqual([a.content, a.priority, a.section_id, a.description, a.due!.date], ["Old", 1, "s1", "more notes", "2027-02-01"]);
  await changes.change({ id: "c2", what: "edit", moves: [{ id: "b", content: "New" }] });
  td.put("b", { content: "Newer" });
  assert.deepEqual((await changes.undo("c2")).left.map((x) => x.why), ["changed"]);
  assert.equal(td.tasks.get("b")!.content, "Newer");
});

test("changes: a new repeat rule in words can be taken back", async () => {
  const { td, changes } = setup(task("a", { due: weekly }));
  await changes.change({ id: "c1", what: "repeat", moves: [{ id: "a", due: { string: "every fri" } }] });
  await settled();
  assert.equal(date(td, "a"), "2027-01-08");
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [] });
  assert.deepEqual(td.tasks.get("a")!.due, weekly);
});

test("changes: undoing an added project deletes it and its steps, but never one you have worked on", async () => {
  const adds = [{ key: "k", content: "Project", project_id: "p" }, { key: "s1", content: "One", project_id: "p", parent_id: "k" }, { key: "s2", content: "Two", project_id: "p", parent_id: "k" }];
  const { td, changes } = setup();
  const { ids } = await changes.change({ id: "c1", what: "add", adds });
  await settled();
  assert.equal(td.tasks.get(ids["s1"]!)!.parent_id, ids["k"]);
  assert.deepEqual(await changes.undo("c1"), { back: 3, left: [] });
  assert.equal(td.tasks.size, 0);
  for (const touch of [(i: Record<string, string>) => td.put(i["s1"]!, { content: "One, reworded" }), (i: Record<string, string>) => td.put(i["s1"]!, { note_count: 1 }),
    (i: Record<string, string>) => td.put("own", { ...task("own"), parent_id: i["s1"]! }), (i: Record<string, string>) => td.tasks.delete(i["s1"]!)]) {
    td.tasks.clear();
    const id = `c${Math.random()}`, r = await changes.change({ id, what: "add", adds });
    await settled();
    touch(r.ids);
    const u = await changes.undo(id);
    assert.equal(u.back, 1);   // only the step you left alone
    assert.ok(td.tasks.has(r.ids["k"]!), "the project stays above it");
    assert.ok(!td.tasks.has(r.ids["s2"]!));
  }
});

test("changes: many new steps go in more than one batch and all land under their project", async () => {
  const { td, changes } = setup();
  const { ids } = await changes.change({ id: "c1", what: "add", adds: [{ key: "k", content: "Project" }, ...Array.from({ length: 120 }, (_, i) => ({ key: `s${i}`, content: `Step ${i}`, parent_id: "k" }))] });
  assert.equal([...td.tasks.values()].filter((t) => t.parent_id === ids["k"]).length, 120);
});

test("changes: a line of text is added on its day, in local time, and can be taken back", async () => {
  const { td, changes } = setup();
  const a = await changes.change({ id: "c1", what: "add", quick: { text: "Buy milk", today: "2026-12-31" } }), b = await changes.change({ id: "c2", what: "add", quick: { text: "Call 6pm", today: "2026-12-31" } });
  await settled();
  assert.equal(date(td, a.ids["quick"]!), "2026-12-31");
  assert.equal(date(td, b.ids["quick"]!), "2026-12-30T18:00:00");
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [] });
  assert.equal(td.tasks.size, 1);
});

test("changes: breaking a task down and undoing it brings the date back and takes the step away", async () => {
  const { td, changes } = setup(task("a"));
  const r = await changes.change({ id: "c1", what: "breakdown", moves: [{ id: "a", due: null, labels: ["milestone"] }], adds: [{ key: "k", content: "First", parent_id: "a", due: { date: "2026-12-31" } }] });
  await settled();
  assert.equal(td.tasks.get(r.ids["k"]!)!.parent_id, "a");
  assert.deepEqual(await changes.undo("c1"), { back: 2, left: [] });
  assert.deepEqual([td.tasks.size, date(td, "a"), td.tasks.get("a")!.labels], [1, "2026-12-30", []]);
});

// ---------- while Todoist is away ----------

test("waiting: changes made while Todoist is down go in order once it's back, and the report says so once", async () => {
  const { td, changes } = setup(task("a"), task("b"));
  td.down = 99;
  assert.equal((await changes.apply("c1", "move", [{ ...to("a", "2027-01-02"), seen: "v0" }])).waiting, true);
  assert.equal((await changes.apply("c2", "move", [{ ...to("a", "2027-01-03"), seen: "v0" }])).waiting, true);
  assert.equal((await changes.change({ id: "c3", what: "done", moves: [{ id: "b", close: true, seen: "v0" }] })).waiting, true);
  td.down = 0;
  await changes.sendNow();
  assert.deepEqual([date(td, "a"), td.tasks.has("b"), changes.waiting()], ["2027-01-03", false, []]);
  assert.deepEqual(changes.takeReport(), { sent: 3, skipped: [], refused: [] });
  assert.deepEqual(changes.takeReport(), { sent: 0, skipped: [], refused: [] });
  assert.deepEqual(await changes.undo("c2"), { back: 1, left: [] });
  assert.equal(date(td, "a"), "2027-01-02");
});

test("waiting: a task changed on the phone meanwhile keeps that; a refused one is named", async () => {
  const { td, changes } = setup(task("a"), task("b"));
  td.down = 99;
  await changes.apply("c1", "move", [{ ...to("a", "2027-01-02"), seen: "v0" }, { ...to("b", "2027-01-02"), seen: "v0" }]);
  td.down = 0; td.put("a", { due: { date: "2027-01-09" } }); td.refuse.add("b");
  await changes.sendNow();
  assert.equal(date(td, "a"), "2027-01-09");
  assert.deepEqual(changes.takeReport(), { sent: 0, skipped: ["Task a"], refused: ["Task b"] });
});

test("waiting: undoing a change that never left drops it", async () => {
  const { td, changes } = setup(task("a"));
  td.down = 99;
  await changes.apply("c1", "move", [to("a", "2027-01-02")]);
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [] });
  td.down = 0;
  await changes.sendNow();
  assert.deepEqual([td.sent.length, changes.waiting()], [0, []]);
});

test("waiting: an undo asked for while Todoist is down waits too", async () => {
  const { td, changes } = setup(task("a"));
  await changes.apply("c1", "move", [to("a", "2027-01-02")]);
  await settled();
  td.down = 99;
  await changes.undo("c1");
  assert.equal(changes.waiting().length, 1);
  td.down = 0;
  await changes.sendNow();
  assert.equal(date(td, "a"), "2026-12-30");
});

test("waiting: what waits outlives a restart", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "praxis-wait-")), "h.sqlite"), td = todoist(task("a")), db = openHistoryDb(file)!;
  td.down = 99;
  const first = over({ call: td.call, log: () => db.changes, retryMs: 0 });
  await first.change({ id: "c1", what: "add", quick: { text: "Buy milk" } });
  await first.apply("c2", "move", [to("a", "2027-01-02")]);
  first.stop(); db.close(); td.down = 0;
  const again = openHistoryDb(file)!, second = over({ call: td.call, log: () => again.changes, retryMs: 0 });
  assert.deepEqual(second.waiting().map((w) => w.key), ["c1", "c2"]);
  await second.sendNow();
  assert.deepEqual([td.tasks.size, date(td, "a"), again.changes.waiting()], [2, "2027-01-02", []]);
  await settled(); again.close();
});
