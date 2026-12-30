// The one path for changes to tasks' dates and times: what an undo puts back, what it leaves alone, and the log behind it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import fc from "fast-check";
import { itemFor, joinUndos, moveArgs, undoFor, undoNote, type Move } from "../src/domain/changes";
import { ChangeBody } from "../src/domain/requests";
import { check } from "../src/domain/validate";
import { NoSuchChange, TodoistRefused, createChanges, memoryLog } from "../server/changes";
import { openHistoryDb } from "../server/historyDb";
import type { Task } from "../src/lib/types";

const task = (id: string, o: Partial<Task> = {}): Task => ({ id, content: `Task ${id}`, project_id: "p", priority: 1, due: { date: "2026-12-30" }, duration: null, labels: [], ...o }) as Task;
const weekly = { date: "2026-12-30T09:00:00", string: "every wed 9am", is_recurring: true, lang: "en" };
const to = (id: string, date: string | null, more: Partial<Move> = {}): Move => ({ id, due: date ? { date } : null, ...more });
const after = (t: Task, m: Move): Task => ({ ...t, ...moveArgs(m) }) as Task;

// ---------- the rules ----------

test("changes: an undo puts back the date, the repeat and the length, and nothing it didn't change", () => {
  const t = task("a", { due: weekly, duration: { amount: 30, unit: "minute" } }), m = to("a", "2027-01-02", { duration: null });
  assert.deepEqual(undoFor(itemFor(t, m), after(t, m)), { id: "a", due: weekly, duration: { amount: 30, unit: "minute" } });
  const only = to("a", "2027-01-02");
  assert.deepEqual(undoFor(itemFor(t, only), after(t, only)), { id: "a", due: weekly });
});

test("changes: undoing Someday takes its label off and keeps labels added since", () => {
  const t = task("a", { due: weekly, labels: ["home"] }), m = to("a", null, { labels: ["home", "someday"] });
  assert.deepEqual(undoFor(itemFor(t, m), { ...after(t, m), labels: ["home", "someday", "ctx-money"] }), { id: "a", due: weekly, labels: ["home", "ctx-money"] });
  const back = task("b", { due: null, labels: ["someday"] }), out = to("b", "2027-01-02", { labels: [] });
  assert.deepEqual(undoFor(itemFor(back, out), after(back, out)), { id: "b", due: null, labels: ["someday"] });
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
    const back = typeof u === "object" ? { ...now, ...u } as Task : now;
    assert.notEqual(u, "changed");
    assert.deepEqual([back.due, back.duration, [...back.labels!].sort()], [t.due, t.duration, [...ls].sort()]);
  }));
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
  for (const bad of [{ ...ok, id: "x" }, { ...ok, what: "delete" }, { ...ok, moves: [] }, { ...ok, moves: [{ id: "a/b", due: null }] }, { ...ok, moves: [{ id: "a", due: { date: "tomorrow" } }] }, { ...ok, moves: [{ id: "a" }] }]) assert.equal(check(ChangeBody, bad).ok, false, JSON.stringify(bad));
});

// ---------- carrying them out ----------

/** A small Todoist: open tasks, a list of what was sent, and ways to fail. */
function todoist(...open: Task[]) {
  const tasks = new Map(open.map((t) => [t.id, t]));
  const s = { tasks, sent: [] as Record<string, unknown>[], reads: 0, down: 0, lost: 0, refuse: new Set<string>(),
    call: async (_m: string, p: string, body?: string) => {
      if (s.down > 0) { s.down--; return { status: 503, text: "down" }; }
      if (p.startsWith("/tasks?ids=")) {
        s.reads++;
        const ids = new URLSearchParams(p.split("?")[1]).get("ids")!.split(",");
        assert.ok(ids.length <= 50, "too many ids at once");
        return { status: 200, text: JSON.stringify({ results: ids.flatMap((i) => tasks.get(i) ?? []) }) };
      }
      const { commands } = JSON.parse(body!) as { commands: { uuid: string; type: string; args: Record<string, unknown> }[] };
      assert.ok(commands.length <= 90, "too many commands at once");
      const st: Record<string, unknown> = {};
      for (const c of commands) {
        const id = String(c.args["id"]);
        if (s.refuse.has(id)) { st[c.uuid] = { error: "no" }; continue; }
        st[c.uuid] = "ok"; s.sent.push(c.args);
        tasks.set(id, { ...tasks.get(id)!, ...c.args } as Task);
      }
      if (s.lost > 0) { s.lost--; return { status: 502, text: "lost" }; }   // done, but the answer never arrived
      return { status: 200, text: JSON.stringify({ sync_status: st }) };
    } };
  return s;
}
const setup = (...open: Task[]) => { const td = todoist(...open), log = memoryLog(); return { td, log, changes: createChanges({ call: td.call, log: () => log, retryMs: 0 }) }; };
const date = (s: ReturnType<typeof todoist>, id: string) => s.tasks.get(id)?.due?.date ?? null;

test("changes: a batch goes to Todoist and one undo puts it all back, but not twice", async () => {
  const many = Array.from({ length: 200 }, (_, i) => task(`t${i}`, { due: i % 2 ? weekly : { date: "2026-12-30" } }));
  const { td, changes } = setup(...many);
  assert.deepEqual(await changes.apply("c1", "week", many.map((t) => to(t.id, "2027-01-02"))), { id: "c1", rejected: [], gone: [] });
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
  assert.deepEqual(await changes.apply("c1", "move", [to("a", "2027-01-02"), to("b", "2027-01-02"), to("z", "2027-01-02")]), { id: "c1", rejected: ["b"], gone: ["z"] });
  assert.deepEqual(td.sent.map((a) => a["id"]), ["a"]);
  assert.deepEqual(await changes.undo("c1"), { back: 1, left: [] });
});

test("changes: one bad moment is tried again; a longer one is an error, and the same change sent later still undoes to the start", async () => {
  const { td, changes } = setup(task("a"));
  td.down = 1;
  await changes.apply("c0", "move", [to("a", "2026-12-31")]);
  assert.equal(date(td, "a"), "2026-12-31");
  td.lost = 2;   // Todoist makes the change but both answers are lost
  await assert.rejects(changes.apply("c1", "move", [to("a", "2027-01-02")]), (e: unknown) => e instanceof TodoistRefused && e.status === 502);
  await changes.apply("c1", "move", [to("a", "2027-01-02")]);
  await changes.undo("c1");
  assert.equal(date(td, "a"), "2026-12-31");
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
  assert.deepEqual(await changes.undo("c1"), { back: 0, left: [] });
});

// ---------- one path ----------

test("changes: nothing else in the window moves a task's date", () => {
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
  const direct = files("src").flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter((l) => /itemUpdate\(\{[^)]*\bdue\b/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 60)}`));
  // Still sent on their own until the next steps: a new task's time zone, breaking a task down, a new repeat rule, the backlog clean-up.
  assert.equal(direct.length, 4, `use changeOrThrow or sendChange (src/lib/api.ts), so it can be undone:\n${direct.join("\n")}`);
});

test("changes: the log is kept in the history database across restarts, and old changes are forgotten", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "praxis-chg-")), "h.sqlite");
  const td = todoist(task("a")), db = openHistoryDb(file)!;
  await createChanges({ call: td.call, log: () => db.changes, now: () => new Date("2026-11-01T12:00:00Z") }).apply("old", "move", [to("a", "2026-11-03")]);
  await createChanges({ call: td.call, log: () => db.changes, now: () => new Date("2026-12-30T12:00:00Z") }).apply("new", "move", [to("a", "2027-01-02")]);
  await new Promise((r) => setTimeout(r, 10));
  db.close();
  const again = openHistoryDb(file)!;
  assert.equal(again.changes.get("old"), null);
  assert.deepEqual(await createChanges({ call: td.call, log: () => again.changes }).undo("new"), { back: 1, left: [] });
  assert.equal(date(td, "a"), "2026-11-03");
  again.close();
});
