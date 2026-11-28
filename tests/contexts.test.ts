// 5.2 contexts: the same headspace together, a cap on switches, seams, deep work in peak hours.
import test from "node:test";
import assert from "node:assert/strict";
import { contextOf, firstLink, musicFor, musicLink, parseWindow } from "../src/domain/contexts";
import { batchByContext, buildPlan, peakWindow, PLANNER_DEFAULTS } from "../src/domain/planner";
import { ymd } from "../src/lib/dates";
import { streak } from "../src/domain/progress";
import type { Task } from "../src/lib/types";

const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, content: id, project_id: "p", priority: 1, labels: [], ...extra } as Task);

test("contexts: label override, then labels, then the project, then the words", () => {
  assert.equal(contextOf(task("a", { labels: ["ctx-creative"] }), "Finances"), "creative");
  assert.equal(contextOf(task("a", { labels: ["chores", "light"] }), "Home"), "home");
  assert.equal(contextOf(task("a"), "Finances"), "money");
  assert.equal(contextOf(task("a"), "Rowing Program"), "body");
  assert.equal(contextOf(task("a"), "Reading List"), "creative");
  assert.equal(contextOf(task("Pay xfinity bill", { content: "Pay xfinity bill" }), "Inbox"), "money");
  assert.equal(contextOf(task("c", { content: "Call Mace" }), "Inbox"), "people");
  assert.equal(contextOf(task("c", { content: "Vaccuum coway prefilter" }), "Home"), "home");
  assert.equal(contextOf(task("c", { content: "Setup toothbrush again" }), "Inbox"), "errands");
});

test("links: the first https link in the task, and only Spotify links as music", () => {
  assert.equal(firstLink({ content: "Update Net Worth doc", description: "[sheet](https://docs.google.com/spreadsheets/d/x)" }), "https://docs.google.com/spreadsheets/d/x");
  assert.equal(firstLink({ content: "x", description: "see http://insecure.example and javascript:alert(1)" }), null);
  assert.equal(musicLink("spotify:playlist:37i9dQZF1DX8NTLI2TtZa6"), "spotify:playlist:37i9dQZF1DX8NTLI2TtZa6");
  assert.equal(musicLink("https://open.spotify.com/playlist/37i9dQZF1DX8NTLI2TtZa6"), "https://open.spotify.com/playlist/37i9dQZF1DX8NTLI2TtZa6");
  assert.equal(musicLink("https://evil.example/spotify.com"), null);
  assert.deepEqual(parseWindow("15:30-18:00"), [930, 1080]);
  assert.equal(parseWindow("18:00-15:30"), null);
});

test("batching: contexts in the order of their best task, each kept together; past the limit they wait", () => {
  const c = (id: string, ctx: string) => ({ task: task(id, { labels: [`ctx-${ctx}`] }) });
  const ranked = [c("deep-art", "creative"), c("bill", "money"), c("art2", "creative"), c("trash", "home"), c("bill2", "money"), c("call", "people")];
  const { kept, waiting } = batchByContext(ranked, (t) => contextOf(t), 3);
  assert.deepEqual(kept.map((x) => x.task.id), ["deep-art", "art2", "bill", "bill2", "trash"]);
  assert.deepEqual(waiting.map((x) => x.task.id), ["call"]);
});

// The planner plans from "now": these run at 8 in the morning on Saturday Nov 28 2026 (a day off).
const at8 = (t: import("node:test").TestContext) => t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 28, 8, 0) });
const cfg = { ...PLANNER_DEFAULTS, dayStart: "00:00", dayEnd: "23:59", workDays: [] as number[], fill: 100, milestoneSteps: 0, gap: 0, learn: false };
const dated = (id: string, min: number, labels: string[], content = id): Task => task(id, { content, labels, due: { date: ymd(new Date()) } as Task["due"], duration: { amount: min, unit: "minute" } as Task["duration"] });

test("planner: same context back to back, a seam when it changes, no more than the day's contexts", (t) => {
  at8(t);
  const today = [
    dated("bill1", 30, ["ctx-money"]), dated("chore1", 30, ["ctx-home"]), dated("bill2", 30, ["ctx-money"]),
    dated("chore2", 30, ["ctx-home"]), dated("call", 30, ["ctx-people"]),
  ];
  const plan = buildPlan({ cfg: { ...cfg, maxContexts: 2, seam: 10, peakWeekend: "" }, today, events: [], active: [], tray: new Set(), slips: () => 0, contextOf: (x) => contextOf(x) });
  const order = plan.items.map((i) => i.task.id);
  assert.deepEqual(order, ["bill1", "bill2", "chore1", "chore2"]);
  const at = Object.fromEntries(plan.items.map((i) => [i.task.id, i.start]));
  assert.equal(at.bill2 - at.bill1, 30, "same context: straight on");
  assert.equal(at.chore1 - (at.bill2 + 30), 10, "a 10-minute seam when the context changes");
  assert.equal(at.chore2 - at.chore1, 30);
  assert.deepEqual(plan.unplaced.map((c) => c.task.id), ["call"], "a third context waits for another day");
});

test("planner: deep work goes to the peak window; with batching off the old order stands", (t) => {
  at8(t);
  assert.deepEqual(peakWindow({ ...cfg, peakWeekend: "08:30-12:00" }, new Date(2026, 10, 28)), [510, 720]);
  const today = [dated("light", 30, ["light", "ctx-home"]), dated("draw", 60, ["deep", "ctx-creative"])];
  const plan = buildPlan({ cfg: { ...cfg, peakWeekend: "10:00-12:00" }, today, events: [], active: [], tray: new Set(), slips: () => 0, contextOf: (x) => contextOf(x) });
  assert.equal(plan.items.find((i) => i.task.id === "draw")!.start, 600, "deep work at the start of the peak window");
  const off = buildPlan({ cfg: { ...cfg, batch: false, peakWeekend: "" }, today: [dated("b1", 30, ["ctx-money"]), dated("h", 30, ["ctx-home"]), dated("b2", 30, ["ctx-money"])], events: [], active: [], tray: new Set(), slips: () => 0, contextOf: (x) => contextOf(x) });
  assert.equal(off.items.length, 3);
});

test("streaks: one missed day doesn't end a run of shutdowns; two in a row do", (t) => {
  at8(t);
  const day = (n: number) => ymd(new Date(2026, 10, 28 - n));
  const h = (days: number[]) => ({ history: Object.fromEntries(days.map((n) => [day(n), { planned: [], shutdown: "x" }])) }) as never;
  assert.equal(streak(h([1, 2, 3]), "shutdown"), 3);
  assert.equal(streak(h([1, 3, 4]), "shutdown"), 3, "a single miss (day 2) is forgiven");
  assert.equal(streak(h([1, 4, 5]), "shutdown"), 1, "two misses in a row end it");
});

test("playlists: an activity's playlist wins over its context's; words match at the start of a word", () => {
  const cfg = {
    contextMusic: { body: "spotify:playlist:Workout1", creative: "spotify:playlist:Read1" },
    activityMusic: [{ match: "walk", link: "spotify:playlist:Walk1" }, { match: "piano, music production", link: "https://open.spotify.com/playlist/Keys1" }, { match: "bad", link: "https://evil.example/x" }],
  };
  assert.equal(musicFor({ content: "Daily walk" }, "body", cfg), "spotify:playlist:Walk1");
  assert.equal(musicFor({ content: "Rowing: Zone 2" }, "body", cfg), "spotify:playlist:Workout1");
  assert.equal(musicFor({ content: "🎹 Piano practice" }, "creative", cfg), "https://open.spotify.com/playlist/Keys1");
  assert.equal(musicFor({ content: "Sidewalk chalk" }, "home", cfg), null, "'walk' inside another word doesn't count; home has no playlist");
  assert.equal(musicFor({ content: "bad idea" }, "creative", cfg), "spotify:playlist:Read1", "a rule with a non-Spotify link is skipped");
});
