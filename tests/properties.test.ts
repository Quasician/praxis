// Property tests: instead of a few hand-picked examples, each rule is checked against hundreds of random inputs
// (dates across DST changes and leap years, random busy blocks, random task lists). fast-check shrinks any failure to
// the smallest input that breaks the rule and prints a seed to replay it. Most functions take `now` so no clock is faked.
import test from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { addDays, daysOverdue, fromYmd, startOfToday, ymd } from "../src/lib/dates";
import { ageText, nextDate, SLIP_LIMIT, TRIAGE_DAYS, triageItems, type TriageItem } from "../src/domain/triage";
import { batchByContext, buildPlan, candidates, PLANNER_DEFAULTS, subtractBusy } from "../src/domain/planner";
import { datesOf } from "../src/domain/collisions";
import type { CalEvent, Energy, Task, TimeWindow } from "../src/lib/types";

const PROPS = { numRuns: 500 };
/** Any moment between 2020 and 2035, at any time of day. */
const moment = fc.date({ min: new Date("2020-01-01T00:00:00"), max: new Date("2035-12-31T23:59:59"), noInvalidDate: true });
const daysBetween = (from: Date, to: string) => Math.round((+fromYmd(to) - +startOfToday(from)) / 864e5);
const task = (id: string, date: string, extra: Partial<Task> = {}): Task =>
  ({ id, content: id, labels: [], due: { date, is_recurring: false }, ...extra } as unknown as Task);

test("property: 'This weekend' is a Saturday or Sunday, today or within the next 6 days", () => {
  fc.assert(fc.property(moment, (now) => {
    const out = fromYmd(nextDate("weekend", now)), gap = daysBetween(now, nextDate("weekend", now));
    assert.ok([0, 6].includes(out.getDay()), `${ymd(now)} -> ${ymd(out)} is not on a weekend`);
    assert.ok(gap >= 0 && gap <= 6, `${ymd(now)} -> ${ymd(out)} is ${gap} days away`);
    if (now.getDay() >= 1 && now.getDay() <= 5) assert.equal(out.getDay(), 6, "on a weekday it is the coming Saturday");
  }), PROPS);
});

test("property: 'Tomorrow' is one day later and 'Next week' is the coming Monday", () => {
  fc.assert(fc.property(moment, (now) => {
    assert.equal(daysBetween(now, nextDate("tomorrow", now)), 1);
    const gap = daysBetween(now, nextDate("nextweek", now));
    assert.equal(fromYmd(nextDate("nextweek", now)).getDay(), 1);
    assert.ok(gap >= 1 && gap <= 7, `next week is ${gap} days away`);
  }), PROPS);
});

test("property: a task due n days ago is n days overdue, across DST changes", () => {
  fc.assert(fc.property(moment, fc.integer({ min: -400, max: 400 }), (now, n) => {
    assert.equal(daysOverdue(task("t", ymd(addDays(now, -n))), now), n);
  }), PROPS);
});

test("property: the tray's age label says 'due today' only for tasks due today", () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 10 }), (days, moves) => {
    const text = ageText({ task: task("t", "2026-01-01"), days, moves, recurring: false } as TriageItem);
    if (days === 0) assert.equal(text, "due today");
    else assert.match(text, /overdue$/, `${days} days overdue reads "${text}"`);
    if (days === 1) assert.equal(text, "1 day overdue");
  }), PROPS);
});

test("property: the tray holds exactly the tasks 2+ days overdue or slipped 3+ times, oldest first", () => {
  const entry = fc.record({ ago: fc.integer({ min: 0, max: 30 }), moves: fc.integer({ min: 0, max: 5 }) });
  fc.assert(fc.property(moment, fc.array(entry, { maxLength: 12 }), (now, xs) => {
    const tasks = xs.map((x, i) => task(`t${i}`, ymd(addDays(now, -x.ago))));
    const memory = Object.fromEntries(xs.map((x, i) => [`t${i}`, { due: "", moves: x.moves }]));
    const tray = triageItems(tasks, memory, now);
    const want = xs.map((x, i) => ({ ...x, id: `t${i}` })).filter((x) => x.ago >= TRIAGE_DAYS || x.moves >= SLIP_LIMIT);
    assert.deepEqual(new Set(tray.map((x) => x.task.id)), new Set(want.map((x) => x.id)));
    for (const x of tray) assert.equal(x.days, xs[+x.task.id.slice(1)].ago);
    for (let i = 1; i < tray.length; i++) assert.ok(tray[i - 1].days >= tray[i].days);
  }), PROPS);
});

test("property: free time never overlaps a busy block, stays inside the window, in order, 15+ minutes each", () => {
  const block = fc.tuple(fc.integer({ min: 0, max: 1440 }), fc.integer({ min: 0, max: 300 })).map(([a, len]): [number, number] => [a, a + len]);
  fc.assert(fc.property(fc.integer({ min: 0, max: 1440 }), fc.integer({ min: 0, max: 1440 }), fc.array(block, { maxLength: 10 }), (from, to, busy) => {
    const free = subtractBusy(from, to, busy);
    free.forEach(([a, z], i) => {
      assert.ok(a >= from && z <= to && z - a >= 15 && a % 5 === 0, `[${a}, ${z}] in [${from}, ${to}]`);
      for (const [bs, be] of busy) assert.ok(be <= a || bs >= z, `[${a}, ${z}] overlaps busy [${bs}, ${be}]`);
      if (i > 0) assert.ok(free[i - 1][1] <= a, "free intervals are in order and apart");
    });
  }), PROPS);
});

// lean/Praxis/Place.lean proves these for a model of the planner, for any way of choosing a place that stays inside the free
// time. This checks the real buildPlan, with all its ways of choosing (time windows, peak hours, contexts, energy).
test("property: the auto-planner never double-books, never lands on a busy block, and keeps every task", (t) => {
  // Saturday Nov 28 2026, 5 in the morning: the calendar's events are read for "today".
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 28, 5, 0) });
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const KINDS = { plain: [[], "Plan the trip"], deep: [["deep"], "Write the essay"], light: [["light"], "Answer email"],
    read: [[], "Read 30 pages"], chores: [[], "Clean the kitchen"] } as const;
  const arb = fc.record({
    tasks: fc.array(fc.record({ dur: fc.integer({ min: 5, max: 180 }), kind: fc.constantFrom(...(Object.keys(KINDS) as (keyof typeof KINDS)[])) }), { maxLength: 10 }),
    events: fc.array(fc.record({ at: fc.integer({ min: 360, max: 1380 }), len: fc.integer({ min: 5, max: 180 }) }), { maxLength: 4 }),
    work: fc.option(fc.record({ at: fc.integer({ min: 420, max: 720 }), len: fc.integer({ min: 60, max: 480 }) }), { nil: null }),
    gap: fc.integer({ min: 0, max: 15 }), fill: fc.integer({ min: 30, max: 100 }),
    read: fc.record({ at: fc.integer({ min: 360, max: 1200 }), len: fc.integer({ min: 15, max: 180 }), strict: fc.boolean() }),
    peak: fc.boolean(), contexts: fc.boolean(), energy: fc.constantFrom<Energy>("full", "full", "low"),
  });
  fc.assert(fc.property(arb, (x) => {
    const now = new Date();
    const cfg = { ...PLANNER_DEFAULTS, dayStart: "08:00", dayEnd: "21:30", milestoneSteps: 0, learn: false, gap: x.gap, fill: x.fill,
      workDays: x.work ? [6] : [], workStart: hhmm(x.work?.at ?? 0), workEnd: hhmm(Math.min(1380, (x.work?.at ?? 0) + (x.work?.len ?? 0))),
      peakWeekday: x.peak ? "09:00-11:00" : "", peakWeekend: x.peak ? "09:00-11:00" : "" };
    const today = x.tasks.map((k, i): Task => ({ id: `t${i}`, content: KINDS[k.kind][1], project_id: "p", priority: 1,
      labels: [...KINDS[k.kind][0]], due: { date: ymd(now) }, duration: { amount: k.dur, unit: "minute" } } as unknown as Task));
    const events = x.events.map((e, i): CalEvent => ({ title: `e${i}`, location: "", allDay: false, transparent: false,
      start: new Date(2026, 10, 28, 0, e.at).toISOString(), end: new Date(2026, 10, 28, 0, e.at + e.len).toISOString() }));
    const range = `${hhmm(x.read.at)}-${hhmm(x.read.at + x.read.len)}`;
    const windows: TimeWindow[] = [
      { id: "r", name: "Reading", match: "read", work: range, off: range, strict: x.read.strict },
      { id: "c", name: "Chores", match: "clean", work: "17:30-20:00", off: "09:00-12:30" }];
    const input = { cfg, today, events, active: [], tray: new Set<string>(), slips: () => 0, now, windows, energy: x.energy,
      contextOf: x.contexts ? (task: Task) => task.content.split(" ")[0] : undefined };
    const plan = buildPlan(input);
    const items = plan.items.map((it) => [it.start, it.start + it.dur] as const);
    // No two planned tasks overlap.
    items.forEach(([a, z], i) => items.forEach(([b, y], j) => {
      if (i < j) assert.ok(z <= b || y <= a, `[${a}, ${z}] and [${b}, ${y}] overlap`);
    }));
    // None lands on an event (with the gap kept clear) or in work hours.
    const busy = [...x.events.map((e) => [e.at - x.gap, Math.min(1440, e.at + e.len) + x.gap]),
      ...(x.work ? [[x.work.at, Math.min(1380, x.work.at + x.work.len) + cfg.afterWork]] : [])];
    for (const [a, z] of items) for (const [bs, be] of busy) assert.ok(z <= bs || be <= a, `[${a}, ${z}] lands on busy [${bs}, ${be}]`);
    // Every task it could plan is either planned or left unplaced, exactly once. (On a low-energy day, Deep work without
    // a tiny version is set aside before planning, on purpose, and shows in neither list.)
    const ids = [...plan.items, ...plan.unplaced].map((c) => c.task.id).sort();
    const setAside = (c: { task: Task }) => x.energy !== "full" && (c.task.labels || []).includes("deep");
    assert.deepEqual(ids, candidates(input).filter((c) => !setAside(c)).map((c) => c.task.id).sort());
  }), PROPS);
});

test("property: batching by context keeps every task once, groups contexts, keeps the ranking, caps the contexts", () => {
  const cand = fc.constantFrom("a", "b", "c", "d", "e", "f");
  fc.assert(fc.property(fc.array(cand, { maxLength: 20 }), fc.integer({ min: 0, max: 6 }), (ctxs, max) => {
    const cands = ctxs.map((ctx, i) => ({ task: task(`t${i}`, "2026-01-01", { description: ctx } as Partial<Task>), rank: i }));
    const ctxOf = (t: Task) => (t as Task & { description: string }).description;
    const { kept, waiting } = batchByContext(cands, ctxOf, max);
    assert.deepEqual([...kept, ...waiting].map((c) => c.rank).sort((x, y) => x - y), cands.map((c) => c.rank));
    const order = kept.map((c) => ctxOf(c.task)).filter((k, i, a) => a.indexOf(k) === i);
    if (max > 0) assert.ok(order.length <= max);
    for (const k of order) {
      const at = kept.map((c, i) => (ctxOf(c.task) === k ? i : -1)).filter((i) => i >= 0);
      assert.equal(at[at.length - 1] - at[0] + 1, at.length, `context ${k} is split`);
      const ranks = at.map((i) => kept[i].rank);
      assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y), `context ${k} lost its ranking`);
    }
    for (const w of waiting) assert.ok(!order.includes(ctxOf(w.task)), "a waiting task's context was kept");
  }), PROPS);
});

test("property: 'every month on the Nth' lands on the Nth, or the month's last day when it is shorter", () => {
  fc.assert(fc.property(moment, fc.integer({ min: 1, max: 31 }), fc.integer({ min: 30, max: 800 }), (start, day, span) => {
    const first = ymd(start), to = addDays(start, span);
    const dates = datesOf(task("t", first, { due: { date: first, string: `every ${day}th`, is_recurring: true } } as Partial<Task>), to);
    for (let i = 0; i < dates.length; i++) {
      const d = fromYmd(dates[i]), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      assert.equal(d.getDate(), Math.min(day, last), `${dates[i]} for "every ${day}th"`);
      assert.ok(dates[i] >= first && d <= to);
      if (i > 0) assert.ok(dates[i - 1] < dates[i], "dates go forward");
    }
  }), PROPS);
});
