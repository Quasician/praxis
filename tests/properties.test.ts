// Property tests: instead of a few hand-picked examples, each rule is checked against hundreds of random inputs
// (dates across DST changes and leap years, random busy blocks, random task lists). fast-check shrinks any failure to
// the smallest input that breaks the rule and prints a seed to replay it. Most functions take `now` so no clock is faked.
import test from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { addDays, daysOverdue, fromYmd, startOfToday, ymd } from "../src/lib/dates";
import { ageText, nextDate, SLIP_LIMIT, TRIAGE_DAYS, triageItems, type TriageItem } from "../src/domain/triage";
import { batchByContext, subtractBusy } from "../src/domain/planner";
import { datesOf } from "../src/domain/collisions";
import type { Task } from "../src/lib/types";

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
