// Brain dump: cleaning up what Claude proposes, and turning proposals into one Todoist sync batch.
import test from "node:test";
import assert from "node:assert/strict";
import { cleanProposals, dateText, proposalCommands, type Proposal } from "../src/domain/dump";
import { addDays, startOfToday, ymd } from "../src/lib/dates";
import { MILESTONE_LABEL } from "../src/lib/tasks";
import type { PlannerSettings, Project, SyncCommand, Task } from "../src/lib/types";

const day = (n: number) => ymd(addDays(startOfToday(), n));
const projects = [{ id: "inbox", name: "Inbox", color: "grey" }, { id: "work", name: "Work", color: "blue" }] as Project[];
const inboxTask = (id: string, extra: Partial<Task> = {}) => ({ id, content: id, project_id: "inbox", priority: 1, due: null, labels: [], ...extra }) as Task;
const clean = (raw: unknown[], inbox: Task[] = [], labels = ["errand", "Calls"]) => cleanProposals(raw, projects, "inbox", inbox, labels);
const one = (r: Record<string, unknown>, inbox: Task[] = []) => { const ps = clean([r], inbox); assert.equal(ps.length, 1); return ps[0]; };

const cfg = { deepLabel: "Deep", lightLabel: "Light" } as PlannerSettings;
const proposal = (p: Partial<Proposal> = {}): Proposal => ({
  key: "k1", include: true, content: "Call the bank", description: "", projectId: "work", date: "", time: "", recurring: "",
  deadline: "", duration: 30, willpower: "medium", priority: 1, labels: [], note: "", firstStep: "", ...p,
});
const args = (c: SyncCommand) => c.args as Record<string, any>;

// ---------- cleanProposals ----------

test("dump: junk entries and ones with no content are dropped", () => {
  assert.deepEqual(clean([null, "text", 42, {}, { content: "   " }, { content: 7 }]), []);
});

test("dump: a bare proposal gets safe defaults", () => {
  const p = one({ content: "  Buy stamps  " });
  assert.equal(p.content, "Buy stamps");
  assert.equal(p.include, true);
  assert.equal(p.projectId, "inbox");
  assert.deepEqual([p.date, p.time, p.recurring, p.deadline, p.firstStep, p.description, p.note], ["", "", "", "", "", "", ""]);
  assert.equal(p.duration, 30);
  assert.equal(p.willpower, "medium");
  assert.equal(p.priority, 1);
  assert.deepEqual(p.labels, []);
  assert.equal(p.sourceId, undefined);
  assert.ok(p.key);
});

test("dump: every proposal gets its own key", () => {
  const ps = clean([{ content: "a" }, { content: "b" }]);
  assert.notEqual(ps[0].key, ps[1].key);
});

test("dump: an unknown project goes to the Inbox; a known one is kept", () => {
  assert.equal(one({ content: "x", project_id: "nope" }).projectId, "inbox");
  assert.equal(one({ content: "x", project_id: "work" }).projectId, "work");
});

test("dump: past or malformed dates are dropped; today and later are kept", () => {
  assert.equal(one({ content: "x", date: day(-1) }).date, "");
  assert.equal(one({ content: "x", date: "2026-13-45" }).date, "");
  assert.equal(one({ content: "x", date: "tomorrow" }).date, "");
  assert.equal(one({ content: "x", date: day(0) }).date, day(0));
  assert.equal(one({ content: "x", date: day(3) }).date, day(3));
});

test("dump: a time needs a date and a real HH:MM", () => {
  assert.equal(one({ content: "x", date: day(1), time: "09:30" }).time, "09:30");
  assert.equal(one({ content: "x", time: "09:30" }).time, "");
  assert.equal(one({ content: "x", date: day(1), time: "24:00" }).time, "");
  assert.equal(one({ content: "x", date: day(1), time: "9:30" }).time, "");
});

test("dump: a past deadline is dropped", () => {
  assert.equal(one({ content: "x", deadline: day(-1) }).deadline, "");
  assert.equal(one({ content: "x", deadline: day(10) }).deadline, day(10));
});

test("dump: duration snaps to the nearest offered length", () => {
  const d = (n: unknown) => one({ content: "x", duration_min: n }).duration;
  assert.equal(d(50), 45);
  assert.equal(d(1), 10);
  assert.equal(d(1000), 240);
  assert.equal(d("abc"), 30);
  assert.equal(d(0), 30);
});

test("dump: willpower and priority fall back when out of range", () => {
  assert.equal(one({ content: "x", willpower: "deep" }).willpower, "deep");
  assert.equal(one({ content: "x", willpower: "light" }).willpower, "light");
  assert.equal(one({ content: "x", willpower: "huge" }).willpower, "medium");
  assert.equal(one({ content: "x", priority: 4 }).priority, 4);
  assert.equal(one({ content: "x", priority: "3" }).priority, 3);
  assert.equal(one({ content: "x", priority: 5 }).priority, 1);
});

test("dump: only labels you already have are kept (any case)", () => {
  assert.deepEqual(one({ content: "x", labels: ["ERRAND", "calls", "made-up", 3] }).labels, ["ERRAND", "calls"]);
  assert.deepEqual(one({ content: "x", labels: "errand" }).labels, []);
});

test("dump: long text is cut to size", () => {
  const p = one({ content: "c".repeat(400), note: "n".repeat(200), first_step: "s".repeat(300) });
  assert.equal(p.content.length, 300);
  assert.equal(p.note.length, 120);
  assert.equal(p.firstStep.length, 200);
});

test("dump: a repeating task can't have a first step", () => {
  const p = one({ content: "x", recurring: "every monday", first_step: "Open the doc" });
  assert.equal(p.recurring, "every monday");
  assert.equal(p.firstStep, "");
  assert.equal(one({ content: "x", first_step: "Open the doc" }).firstStep, "Open the doc");
});

test("dump: filing an Inbox task keeps its date, time, description and project unless Claude changed them", () => {
  const src = inboxTask("t1", { description: "old notes", project_id: "work", due: { date: `${day(-3)}T14:15:00` } });
  const p = one({ content: "Renew passport", source_id: "t1" }, [src]);
  assert.equal(p.sourceId, "t1");
  assert.equal(p.date, day(-3), "an existing date is kept even if it's past");
  assert.equal(p.time, "14:15");
  assert.equal(p.description, "old notes");
  assert.equal(p.projectId, "work");
  const q = one({ content: "Renew passport", source_id: "t1", date: day(2), description: "new" }, [src]);
  assert.equal(q.date, day(2));
  assert.equal(q.time, "");
  assert.equal(q.description, "new");
});

test("dump: filing a repeating Inbox task keeps its repeat", () => {
  const src = inboxTask("r", { due: { date: day(0), is_recurring: true, string: "every day" } });
  const p = one({ content: "Stretch", source_id: "r" }, [src]);
  assert.equal(p.recurring, "every day");
  assert.equal(p.date, "");
});

test("dump: an unknown or repeated source id becomes a new task", () => {
  const ps = clean([{ content: "a", source_id: "t1" }, { content: "b", source_id: "t1" }, { content: "c", source_id: "ghost" }], [inboxTask("t1")]);
  assert.deepEqual(ps.map((p) => p.sourceId), ["t1", undefined, undefined]);
});

// ---------- proposalCommands ----------

test("commands: a new task is one item_add in its project, owned by its proposal", () => {
  const { cmds, owner } = proposalCommands([proposal({ date: day(1), time: "09:00", priority: 3, deadline: day(5) })], cfg, []);
  assert.equal(cmds.length, 1);
  const c = cmds[0];
  assert.equal(c.type, "item_add");
  assert.ok(c.temp_id);
  assert.deepEqual(args(c), {
    content: "Call the bank", description: "", labels: [], priority: 3, duration: { amount: 30, unit: "minute" },
    due: { date: `${day(1)}T09:00:00` }, deadline: { date: day(5) }, project_id: "work",
  });
  assert.equal(owner.get(c.uuid), "k1");
});

test("commands: no date means no due field; a repeat is sent as its string", () => {
  assert.equal("due" in args(proposalCommands([proposal()], cfg, []).cmds[0]), false);
  assert.deepEqual(args(proposalCommands([proposal({ recurring: "every friday" })], cfg, []).cmds[0]).due, { string: "every friday" });
  assert.deepEqual(args(proposalCommands([proposal({ date: day(2) })], cfg, []).cmds[0]).due, { date: day(2) });
});

test("commands: deadlines are left out when the account can't use them", () => {
  const { cmds } = proposalCommands([proposal({ deadline: day(5) })], cfg, [], false);
  assert.equal("deadline" in args(cmds[0]), false);
});

test("commands: unchecked and blank proposals are skipped", () => {
  const { cmds } = proposalCommands([proposal({ include: false }), proposal({ content: "  " })], cfg, []);
  assert.equal(cmds.length, 0);
});

test("commands: willpower becomes its label", () => {
  const labels = (p: Partial<Proposal>) => args(proposalCommands([proposal(p)], cfg, []).cmds[0]).labels;
  assert.deepEqual(labels({ willpower: "deep", labels: ["errand"] }), ["errand", "Deep"]);
  assert.deepEqual(labels({ willpower: "light" }), ["Light"]);
  assert.deepEqual(labels({ willpower: "medium" }), []);
});

test("commands: filing an Inbox task updates it, keeps its other labels, swaps its willpower label, and moves it", () => {
  const src = inboxTask("t1", { labels: ["calls", "deep"] });
  const { cmds, owner } = proposalCommands([proposal({ sourceId: "t1", willpower: "light", labels: ["errand"] })], cfg, [src]);
  assert.deepEqual(cmds.map((c) => c.type), ["item_update", "item_move"]);
  assert.equal(args(cmds[0]).id, "t1");
  assert.deepEqual(args(cmds[0]).labels, ["calls", "errand", "Light"]);
  assert.deepEqual(args(cmds[1]), { id: "t1", project_id: "work" });
  assert.ok(cmds.every((c) => owner.get(c.uuid) === "k1"));
});

test("commands: filing a task into the project it's already in doesn't move it", () => {
  const src = inboxTask("t1", { project_id: "work" });
  const { cmds } = proposalCommands([proposal({ sourceId: "t1" })], cfg, [src]);
  assert.deepEqual(cmds.map((c) => c.type), ["item_update"]);
});

test("commands: an untouched date is left alone (so a repeat or timezone isn't rewritten)", () => {
  const rep = inboxTask("r", { project_id: "work", due: { date: day(0), is_recurring: true, string: "every day" } });
  assert.equal("due" in args(proposalCommands([proposal({ sourceId: "r", recurring: "every day" })], cfg, [rep]).cmds[0]), false);
  const timed = inboxTask("t", { project_id: "work", due: { date: `${day(1)}T08:00:00` } });
  assert.equal("due" in args(proposalCommands([proposal({ sourceId: "t", date: day(1), time: "08:00" })], cfg, [timed]).cmds[0]), false);
  const none = inboxTask("n", { project_id: "work" });
  assert.equal("due" in args(proposalCommands([proposal({ sourceId: "n" })], cfg, [none]).cmds[0]), false);
});

test("commands: a changed or cleared date is sent", () => {
  const src = inboxTask("t", { project_id: "work", due: { date: day(1) } });
  assert.deepEqual(args(proposalCommands([proposal({ sourceId: "t", date: day(3) })], cfg, [src]).cmds[0]).due, { date: day(3) });
  assert.equal(args(proposalCommands([proposal({ sourceId: "t" })], cfg, [src]).cmds[0]).due, null, "clearing the date sends due: null");
});

test("commands: a first step turns a new task into an undated milestone; the step carries the date", () => {
  const { cmds, owner } = proposalCommands([proposal({ date: day(1), time: "10:00", firstStep: " Open the form ", labels: ["errand"] })], cfg, []);
  assert.deepEqual(cmds.map((c) => c.type), ["item_add", "item_add"]);
  const [parent, step] = cmds;
  assert.equal("due" in args(parent), false);
  assert.deepEqual(args(parent).labels, ["errand", MILESTONE_LABEL]);
  assert.deepEqual(args(step), { content: "Open the form", project_id: "work", parent_id: parent.temp_id, duration: { amount: 15, unit: "minute" }, due: { date: `${day(1)}T10:00:00` } });
  assert.ok(cmds.every((c) => owner.get(c.uuid) === "k1"));
});

test("commands: a first step on a filed task clears the parent's date and hangs the step under it", () => {
  const src = inboxTask("t1", { project_id: "work", due: { date: day(1) } });
  const { cmds } = proposalCommands([proposal({ sourceId: "t1", date: day(1), firstStep: "Draft it" })], cfg, [src]);
  assert.deepEqual(cmds.map((c) => c.type), ["item_update", "item_add"]);
  assert.equal(args(cmds[0]).due, null);
  assert.equal(args(cmds[1]).parent_id, "t1");
  assert.deepEqual(args(cmds[1]).due, { date: day(1) });
});

test("commands: an undated first step has no due", () => {
  const { cmds } = proposalCommands([proposal({ firstStep: "Draft it" })], cfg, []);
  assert.equal("due" in args(cmds[1]), false);
});

test("commands: every command has its own uuid, and each maps back to its proposal", () => {
  const { cmds, owner } = proposalCommands([proposal({ key: "a" }), proposal({ key: "b", firstStep: "x" })], cfg, []);
  assert.equal(new Set(cmds.map((c) => c.uuid)).size, cmds.length);
  assert.deepEqual(cmds.map((c) => owner.get(c.uuid)), ["a", "b", "b"]);
});

// ---------- dateText ----------

test("dateText: empty, Today, Tomorrow, then a short date", () => {
  assert.equal(dateText(""), "");
  assert.equal(dateText(day(0)), "Today");
  assert.equal(dateText(day(1)), "Tomorrow");
  const later = dateText(day(5));
  assert.ok(later && later !== "Today" && later !== "Tomorrow");
  assert.match(later, new RegExp(String(addDays(startOfToday(), 5).getDate())));
});
