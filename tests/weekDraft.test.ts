// The weekly planner's draft (draftWeek) and the room on each day (dayCapacity): which day each task lands on.
// Mutation testing (docs/mutation-testing.md) found both had no tests at all; these pin down the rules in week.ts's header.
import test from "node:test";
import assert from "node:assert/strict";
import { changed, dayCapacity, draftWeek, fitTasks, type WeekCard } from "../src/domain/week";
import { PLANNER_DEFAULTS } from "../src/domain/planner";
import { ymd } from "../src/lib/dates";
import type { Area, CalEvent, Task } from "../src/lib/types";

// 08:00–12:00, no work, no gaps, nothing kept free: 240 minutes a day, so the arithmetic below is easy to follow.
const cfg = { ...PLANNER_DEFAULTS, dayStart: "08:00", dayEnd: "12:00", workDays: [] as number[], afterWork: 0, gap: 0, keepFree: 0 };
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, content: id, project_id: "p", priority: 1, labels: [], due: null, ...extra });
const mins = (amount: number) => ({ duration: { amount, unit: "minute" } as Task["duration"] });
const on = (date: string, extra: Partial<Task> = {}) => task(`t${date}${Math.random()}`, { due: { date } as Task["due"], ...extra });
const event = (start: string, end: string, extra: Partial<CalEvent> = {}): CalEvent => ({ title: "e", location: "", start, end, allDay: false, transparent: false, ...extra });

// Sunday 29 November 2026, noon; the week drafted is Monday 30 November to Sunday 6 December.
const NOW = new Date(2026, 10, 29, 12, 0);
const days = Array.from({ length: 7 }, (_, i) => new Date(2026, 10, 30 + i));
const MON = "2026-11-30", TUE = "2026-12-01", WED = "2026-12-02";
const clock = (t: import("node:test").TestContext) => t.mock.timers.enable({ apis: ["Date"], now: NOW });
const draft = (active: Task[], extra: { completed?: Task[]; events?: CalEvent[]; areas?: Area[]; cfg?: typeof cfg; days?: Date[] } = {}) =>
  draftWeek({ cfg: extra.cfg ?? cfg, days: extra.days ?? days, active, completed: extra.completed ?? [], events: extra.events ?? [], areas: extra.areas ?? [], now: NOW });
const byId = (cards: WeekCard[]) => Object.fromEntries(cards.map((c) => [c.task.id, c]));

test("dayCapacity: the planning window, less work, events and timed tasks (with gaps), less what you keep free", () => {
  const tue = new Date(2026, 11, 1);
  assert.equal(dayCapacity(cfg, tue, [], [], NOW), 240, "08:00–12:00");
  assert.equal(dayCapacity({ ...cfg, keepFree: 25 }, tue, [], [], NOW), 180, "a quarter kept free");
  assert.equal(dayCapacity({ ...cfg, keepFree: 30 }, tue, [], [], NOW), 168, "rounded down");
  const work = { ...cfg, workDays: [2], workStart: "08:00", workEnd: "10:00", afterWork: 30 };
  assert.equal(dayCapacity(work, tue, [], [], NOW), 90, "work until 10:00 and half an hour after it: 10:30–12:00");
  assert.equal(dayCapacity(work, new Date(2026, 11, 2), [], [], NOW), 240, "Wednesday isn't a work day");
  const gap = { ...cfg, gap: 10 };
  assert.equal(dayCapacity(gap, tue, [event("2026-12-01T09:00:00", "2026-12-01T10:00:00")], [], NOW), 160, "an event and ten minutes either side: 08:50–10:10");
  assert.equal(dayCapacity(gap, tue, [event("2026-12-01T09:00:00", "2026-12-01T10:00:00", { transparent: true })], [], NOW), 240, "a 'free' event takes no time");
  assert.equal(dayCapacity(gap, tue, [event("2026-12-01T00:00:00", "2026-12-02T00:00:00", { allDay: true })], [], NOW), 240, "an all-day event takes no time");
  const timed = task("x", { due: { date: "2026-12-01", datetime: "2026-12-01T11:00:00" } as Task["due"], ...mins(30) });
  assert.equal(dayCapacity(gap, tue, [], [timed], NOW), 190, "a timed task 11:00–11:30 plus gaps: 10:50–11:40");
  // Today: from the next quarter hour at least five minutes away (09:02 → 09:15).
  assert.equal(dayCapacity(cfg, tue, [], [], new Date(2026, 11, 1, 9, 2)), 165, "today starts at 09:15");
  assert.equal(dayCapacity(cfg, tue, [], [], new Date(2026, 11, 1, 6, 0)), 240, "early today: still from the day's start");
});

test("draftWeek: tasks already in the week stay put; repeating ones are locked", (t) => {
  clock(t);
  const once = on(TUE, { id: "once" }), daily = on(WED, { id: "daily", due: { date: WED, is_recurring: true, string: "every day" } as Task["due"] });
  const later = on("2026-12-20", { id: "later" });
  const c = byId(draft([once, daily, later]).cards);
  assert.deepEqual([c.once.source, c.once.day, c.once.origDay, c.once.locked], ["fixed", TUE, TUE, false]);
  assert.deepEqual([c.daily.day, c.daily.locked], [WED, true]);
  assert.equal(c.later, undefined, "outside the week: not part of the draft");
  assert.ok(!changed(c.once) && !changed(c.daily), "nothing to send to Todoist for them");
});

test("draftWeek: every overdue task gets a day; 60+ days stale goes to Someday, unless it repeats", (t) => {
  clock(t);
  const d = draft([
    on("2026-11-27", { id: "late" }),                                                   // 2 days overdue
    on("2026-09-29", { id: "stale" }),                                                  // 61 days
    on("2026-09-29", { id: "staleDaily", due: { date: "2026-09-29", is_recurring: true } as Task["due"] }),
    on("2026-11-20", { id: "parked", labels: ["someday"] }),                            // already in Someday
    on("2026-11-29", { id: "today" }),                                                  // due today: not overdue
  ]);
  const c = byId(d.cards);
  assert.deepEqual([c.late.source, c.late.day, c.late.origDay, c.late.note], ["overdue", MON, "2026-11-27", "2d overdue"]);
  assert.deepEqual([c.stale.source, c.stale.day, c.stale.lane, c.stale.note], ["stale", null, "someday", "61 days overdue"]);
  assert.ok(changed(c.stale), "parking it in Someday changes it");
  assert.equal(c.staleDaily.source, "overdue", "a repeating task is never parked");
  assert.equal(c.parked, undefined, "a @someday task isn't overdue");
  assert.equal(c.today, undefined, "due today is not overdue (and not in next week)");
  assert.ok(changed(c.late), "a new day changes it");
});

test("draftWeek: overdue tasks fill the earliest day only to 60%, the most overdue first", (t) => {
  clock(t);
  // 240 a day: 60% is 144, so two hour-long tasks fit on Monday and the third goes to Tuesday.
  const d = draft([on("2026-11-26", { id: "a", ...mins(60) }), on("2026-11-20", { id: "b", ...mins(60) }), on("2026-11-27", { id: "c", ...mins(60) })]);
  const c = byId(d.cards);
  assert.deepEqual([c.b.day, c.a.day, c.c.day], [MON, MON, TUE], "b (9 days) and a (3 days) first, then c");
  // Every day past 60%: the earliest day that still has room.
  const busy = draft([on("2026-11-27", { id: "x", ...mins(200) }), on("2026-11-27", { id: "y", ...mins(200) })], { days: days.slice(0, 2) });
  assert.deepEqual(busy.cards.map((x) => x.day), [MON, TUE], "200 of 240 is past 60% everywhere: the earliest with room");
});

test("draftWeek: the next undated step of each milestone, nearest target first, at most five", (t) => {
  clock(t);
  const ms = (id: string, deadline: string) => task(id, { labels: ["milestone"], deadline: { date: deadline } });
  const active = [
    ms("far", "2027-06-01"), task("far1", { parent_id: "far", child_order: 1 }),
    ms("near", "2026-12-15"), task("near2", { parent_id: "near", child_order: 2 }), task("near1", { parent_id: "near", child_order: 1 }),
    ms("dated", "2026-12-20"), on("2027-01-05", { id: "dated1", parent_id: "dated" }),
    ...["m1", "m2", "m3", "m4"].flatMap((m, i) => [ms(m, `2027-0${i + 2}-01`), task(`${m}s`, { parent_id: m })]),
  ];
  const cards = draft(active).cards;
  const steps = cards.filter((c) => c.source === "milestone");
  assert.deepEqual(steps.map((c) => c.task.id).sort(), ["m1s", "m2s", "m3s", "m4s", "near1"], "five, nearest first: 'far' misses out");
  assert.equal(byId(cards).near1.note, "Next step of near");
  assert.ok(!cards.some((c) => c.task.id === "near2"), "only the next step");
  assert.ok(!cards.some((c) => c.task.id === "dated1"), "a step that already has a date keeps it");
  assert.ok(steps.every((c) => c.day), "each gets a day");
});

test("draftWeek: a quiet area gets one undated task", (t) => {
  clock(t);
  const area: Area = { id: "a", name: "Health", color: "red", projects: ["ph"] };
  const active = [task("h1", { project_id: "ph", priority: 4 }), task("h2", { project_id: "ph" }), task("h3", { project_id: "ph", labels: ["someday"] })];
  const c = draft(active, { areas: [area] }).cards.filter((x) => x.source === "quiet");
  assert.deepEqual(c.map((x) => [x.task.id, x.note]), [["h1", "Health has been quiet"]]);
  const lively = draft(active, { areas: [area], completed: [task("done", { project_id: "ph", completed_at: "2026-11-28T10:00:00Z" })] });
  assert.ok(!lively.cards.some((x) => x.source === "quiet"), "done something yesterday: not quiet");
});

test("draftWeek: the three oldest @someday tasks resurface as suggestions, and stay unchanged", (t) => {
  clock(t);
  const some = (id: string, added: string, extra: Partial<Task> = {}) => task(id, { labels: ["someday"], added_at: added, ...extra });
  const cards = draft([some("new", "2026-11-01"), some("old", "2025-01-01"), some("mid", "2026-01-01"), some("older", "2025-06-01"),
    some("dated", "2024-01-01", { due: { date: "2026-12-30" } as Task["due"] })]).cards.filter((c) => c.source === "someday");
  assert.deepEqual(cards.map((c) => c.task.id), ["old", "older", "mid"]);
  assert.ok(cards.every((c) => c.lane === "resurfaced" && c.origLane === "resurfaced" && c.day === null && !changed(c)));
  assert.ok(changed({ ...cards[0], lane: null, day: MON }), "dragged onto a day: it leaves Someday");
});

test("draftWeek: deep tasks go to the roomiest day, one per work day and two per day off", (t) => {
  clock(t);
  const work = { ...cfg, workDays: [1, 2], workStart: "08:00", workEnd: "09:00", afterWork: 0 }; // Monday and Tuesday: 180 free
  const deep = (id: string) => on("2026-11-28", { id, labels: ["deep"], ...mins(30) });
  const d = draft([deep("d1"), deep("d2"), deep("d3"), deep("d4"), deep("d5")], { cfg: work, days: days.slice(0, 3) });
  const per = (key: string) => d.cards.filter((c) => c.day === key).length;
  assert.deepEqual([per(MON), per(TUE), per(WED)], [1, 1, 2], "Monday and Tuesday are work days (one each); Wednesday is off (two)");
  assert.equal(d.cards.filter((c) => c.lane === "unplaced").length, 1, "the fifth doesn't fit anywhere: unplaced, not squeezed in");
  const ms = task("ms", { labels: ["milestone"] });
  const roomy = draft([on(MON, { id: "big", ...mins(120) }), ms, task("step", { parent_id: "ms", labels: ["deep"], ...mins(30) })], { days: days.slice(0, 2) });
  assert.equal(byId(roomy.cards).step.day, TUE, "a deep step goes where there's most room left");
});

test("draftWeek: other tasks go to the lightest day; what fits nowhere is left unplaced", (t) => {
  clock(t);
  const ms = task("ms", { labels: ["milestone"] });
  // Monday has a fixed two-hour task (half full), Tuesday a timed one (which shrinks Tuesday's capacity instead).
  const timed = on(TUE, { id: "timed", due: { date: TUE, datetime: `${TUE}T08:00:00` } as Task["due"], ...mins(60) });
  const d = draft([on(MON, { id: "fixed", ...mins(120) }), timed, ms, task("step", { parent_id: "ms", ...mins(30) })], { days: days.slice(0, 2) });
  assert.deepEqual(d.days.map((x) => x.capacity), [240, 180], "a timed task comes off the day's capacity");
  assert.equal(byId(d.cards).step.day, TUE, "Tuesday is 0% full, Monday 50%");
  const tooBig = draft([ms, task("step", { parent_id: "ms", ...mins(300) })], { days: days.slice(0, 2) });
  assert.deepEqual([byId(tooBig.cards).step.lane, byId(tooBig.cards).step.day], ["unplaced", null]);
  assert.ok(!changed(byId(tooBig.cards).step), "unplaced: left as it is in Todoist");
});

test("draftWeek: each day lists its events, its all-day events and its work hours", (t) => {
  clock(t);
  const work = { ...cfg, workDays: [1], workStart: "08:00", workEnd: "09:00" };
  const events = [event(`${MON}T10:00:00`, `${MON}T11:00:00`, { title: "meet" }), event(`${TUE}T00:00:00`, `${WED}T00:00:00`, { allDay: true, date: TUE, endDate: WED, title: "trip" })];
  const d = draft([], { cfg: work, events, days: days.slice(0, 2) });
  assert.deepEqual(d.days.map((x) => [x.key, x.events.map((e) => e.title), x.allDay.map((e) => e.title), x.work]),
    [[MON, ["meet"], [], [480, 540]], [TUE, [], ["trip"], null]]);
  assert.equal(d.days[0].capacity, 120, "08:00–12:00 less work (to 09:00) and the meeting");
});

test("fitTasks: deep tasks first, under 80% before full, one deep task per work day", (t) => {
  clock(t);
  const two = [new Date(2026, 10, 30), new Date(2026, 11, 1)];
  const light = task("light", { labels: ["light"], ...mins(60) }), deep = task("deep", { labels: ["deep"], ...mins(60) });
  // Monday already holds 120 of 240. An hour more makes 180: 75%, under 80%, so it fits on Monday.
  const r = fitTasks(cfg, [light, deep], two, [on(MON, { id: "m", ...mins(120) })], [], false);
  assert.deepEqual(r.placed.map(([x, k]) => [x.id, k]), [["deep", MON], ["light", TUE]], "deep first: Monday is then 75% full, and another hour would pass 80%");
  // 150 already: one more hour (210 = 87.5%) only fits when no day is under 80%.
  const full = fitTasks(cfg, [light], two.slice(0, 1), [on(MON, { id: "m", ...mins(150) })], []);
  assert.deepEqual(full.placed.map(([x, k]) => [x.id, k]), [["light", MON]], "up to full when nothing is under 80%");
  const work = { ...cfg, workDays: [1], workStart: "08:00", workEnd: "08:30", afterWork: 0 };
  const deeps = fitTasks(work, [deep, task("deep2", { labels: ["deep"], ...mins(30) })], two.slice(0, 1), [], []);
  assert.deepEqual([deeps.placed.length, deeps.homeless.map((x) => x.id)], [1, ["deep2"]], "one deep task on a work day");
  const moving = on(MON, { id: "mv", ...mins(200) });
  assert.equal(fitTasks(cfg, [moving], two.slice(0, 1), [moving], []).placed.length, 1, "a task being moved doesn't count against its old day");
  assert.equal(ymd(two[0]), MON);
});

test("fitTasks: never past the day's limit, which counts timed tasks too", (t) => {
  clock(t);
  const wide = { ...cfg, dayStart: "06:00", dayEnd: "22:00", dayLimit: 120 };
  const mon = [new Date(2026, 10, 30)];
  const lift = on(`${MON}T16:30:00`, { id: "lift", ...mins(60) });
  const a = task("a", mins(45)), b = task("b", mins(30));
  const r = fitTasks(wide, [a, b], mon, [lift], []);
  assert.deepEqual([r.placed.map(([x]) => x.id), r.homeless.map((x) => x.id)], [["a"], ["b"]], "60 timed + 45 = 105; another 30 would pass 120");
  assert.equal(fitTasks({ ...wide, dayLimit: 0 }, [a, b], mon, [lift], []).placed.length, 2, "no limit: free time decides");
});

test("draftWeek: when room runs out, overdue tasks come first, then milestone steps by nearest target, then quiet areas", (t) => {
  clock(t);
  const ms = (id: string, deadline: string) => task(id, { labels: ["milestone"], deadline: { date: deadline } });
  const area: Area = { id: "a", name: "Home", color: "blue", projects: ["ph"] };
  // One day of 240 minutes, four tasks of 200: only the first in line fits.
  const active = [task("quiet", { project_id: "ph", ...mins(200) }), ms("late", "2027-03-01"), task("lateStep", { parent_id: "late", ...mins(200) }),
    ms("soon", "2026-12-10"), task("soonStep", { parent_id: "soon", ...mins(200) }), on("2026-11-25", { id: "overdue", ...mins(200) })];
  const c = byId(draft(active, { areas: [area], days: days.slice(0, 1) }).cards);
  assert.deepEqual([c.overdue.day, c.soonStep.lane, c.lateStep.lane, c.quiet.lane], [MON, "unplaced", "unplaced", "unplaced"]);
  const noOverdue = byId(draft(active.slice(0, 5), { areas: [area], days: days.slice(0, 1) }).cards);
  assert.deepEqual([noOverdue.soonStep.day, noOverdue.lateStep.lane, noOverdue.quiet.lane], [MON, "unplaced", "unplaced"], "the nearest target next");
  const onlyQuiet = byId(draft([active[0], ms("late", "2027-03-01"), task("lateStep", { parent_id: "late", ...mins(200) })], { areas: [area], days: days.slice(0, 1) }).cards);
  assert.deepEqual([onlyQuiet.lateStep.day, onlyQuiet.quiet.lane], [MON, "unplaced"], "a milestone step before a quiet area");
});

test("draftWeek: exactly 60 days overdue is stale; a deep task already on a work day counts toward its limit", (t) => {
  clock(t);
  assert.equal(byId(draft([on("2026-09-30", { id: "s" })]).cards).s.source, "stale", "60 days");
  assert.equal(byId(draft([on("2026-10-01", { id: "s" })]).cards).s.source, "overdue", "59 days");
  const work = { ...cfg, workDays: [1], workStart: "08:00", workEnd: "09:00", afterWork: 0 };
  const d = draft([on(MON, { id: "fixedDeep", labels: ["deep"] }), on("2026-11-28", { id: "deep", labels: ["deep"] })], { cfg: work, days: days.slice(0, 2) });
  assert.equal(byId(d.cards).deep.day, TUE, "Monday already has its one deep task");
  // Two overdue tasks of the same age: the harder one is placed first.
  const tie = draft([on("2026-11-27", { id: "easy", labels: ["light"], ...mins(200) }), on("2026-11-27", { id: "hard", labels: ["deep"], ...mins(200) })], { days: days.slice(0, 1) });
  assert.deepEqual([byId(tie.cards).hard.day, byId(tie.cards).easy.lane], [MON, "unplaced"]);
  // A task that fills a day exactly still fits.
  assert.equal(byId(draft([on("2026-11-27", { id: "exact", ...mins(240) })], { days: days.slice(0, 1) }).cards).exact.day, MON);
});
