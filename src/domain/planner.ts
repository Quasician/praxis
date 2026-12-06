// Auto-planner: fills free time hardest work first.
//   1. Free time = planning window − work hours (work days) − existing blocks and events, with gaps.
//   2. Candidates = today's/overdue tasks without a time + the next step of the nearest milestones.
//   3. Rank by willpower (@deep > unlabelled > @light) + a boost for tasks that slipped before,
//      then priority and overdue age; the hardest work gets the earliest slots.
import { ceilTo, minOfDay, parseDue, sameDay, startOfToday, toMin, ymd } from "../lib/dates";
import { isMilestone, willpower } from "../lib/tasks";
import type { CalEvent, Config, Energy, PlannerSettings, Task, TimeWindow } from "../lib/types";
import { layoutBlocks, visibleEvents } from "./layout";
import { learnedMinutes, type Learned } from "./progress";
import { parseWindow } from "./contexts";
import { rangeOn, windowOf } from "./windows";
import { willMove } from "./routines";
import { isWorkDay } from "./away";

export const PLANNER_DEFAULTS: PlannerSettings = {
  auto: true,
  dayStart: "07:00",
  dayEnd: "21:30",
  workDays: [1, 2, 3, 4, 5],
  workStart: "07:00",
  workEnd: "15:00",
  afterWork: 30,
  gap: 10,
  keepFree: 20,
  milestoneSteps: 2,
  deepLabel: "deep",
  lightLabel: "light",
  lastAuto: null,
  weeklyAuto: true,
  weeklyDay: 5,
  lastWeekPlan: null,
  lastWeekPrompt: null,
  shutdownAt: "21:00",
  lastShutdown: null,
  fill: 60,
  adaptive: true,
  commitCount: 3,
  morningCommit: true,
  learn: true,
  batch: true,
  maxContexts: 4,
  seam: 10,
  peakWeekday: "15:30-18:00",
  peakWeekend: "08:30-12:00",
  dayLimit: 300,
};
export const plannerCfg = (config?: Config | null): PlannerSettings => ({ ...PLANNER_DEFAULTS, ...((config && config.planner) || {}) });

export function workBand(cfg: PlannerSettings, day = new Date()): [number, number] | null {
  return isWorkDay(cfg, day) ? [toMin(cfg.workStart), toMin(cfg.workEnd)] : null;
}

/**
 * Free intervals (minutes of day) between `from` and the day's end, avoiding `busy` (already padded). Modelled in
 * lean/Praxis/Free.lean, where it is proved never to overlap a busy block and to stay inside `from`..`to`.
 */
export function subtractBusy(from: number, to: number, busy: [number, number][]): [number, number][] {
  let free: [number, number][] = from < to ? [[from, to]] : [];
  for (const [bs, be] of busy) {
    free = free.flatMap(([fs, fe]): [number, number][] => (be <= fs || bs >= fe) ? [[fs, fe]] : [[fs, bs], [be, fe]]);
  }
  return free.map(([a, z]): [number, number] => [ceilTo(a, 5), z]).filter(([a, z]) => z - a >= 15);
}

/** Today's free time for planning. */
export function freeIntervals(cfg: PlannerSettings, todayTasks: Task[], events: CalEvent[], span?: [number, number], now = new Date()) {
  const start = Math.max(span ? span[0] : toMin(cfg.dayStart), ceilTo(minOfDay(now) + 5, 15));
  const busy: [number, number][] = [];
  const work = workBand(cfg, now);
  if (work) busy.push([work[0], work[1] + cfg.afterWork]);
  for (const b of layoutBlocks(todayTasks, visibleEvents(events, todayTasks).filter((e) => !e.transparent))) {
    busy.push([b.start - cfg.gap, b.end + cfg.gap]);
  }
  return subtractBusy(start, span ? span[1] : toMin(cfg.dayEnd), busy);
}

/**
 * 5.9: where `dur` minutes fit in the free time, inside `allowed` (null: anywhere), as [slot index, start] candidates.
 * Modelled in lean/Praxis/Place.lean; change the two together (see lean/README.md).
 */
export function fitsIn(free: [number, number][], dur: number, allowed: [number, number][] | null): { slot: number; a: number; z: number }[] {
  const out: { slot: number; a: number; z: number }[] = [];
  free.forEach(([fa, fz], slot) => {
    for (const [ra, rz] of allowed || [[fa, fz]]) {
      const a = ceilTo(Math.max(fa, ra), 5), z = Math.min(fz, rz);
      if (z - a >= dur) out.push({ slot, a, z });
    }
  });
  return out.sort((x, y) => x.a - y.a);
}

/**
 * The free time left once `dur` minutes are placed at `start` in free piece `slot`: what's before and after it, with
 * `gap` minutes kept clear each side, each kept only if it's 15 minutes or more. A slot that isn't there changes nothing.
 * Modelled in lean/Praxis/Place.lean, where it is proved that planning this way never double-books.
 */
export function carve(free: [number, number][], slot: number, start: number, dur: number, gap: number): [number, number][] {
  const piece = free[slot];
  if (slot < 0 || !piece) return free;
  const [a, z] = piece;
  const pieces: [number, number][] = [];
  if (start - gap - a >= 15) pieces.push([a, start - gap]);
  if (z - (start + dur + gap) >= 15) pieces.push([ceilTo(start + dur + gap, 5), z]);
  return [...free.slice(0, slot), ...pieces, ...free.slice(slot + 1)];
}



/** window (5.9): it waits for another day because its time window had no room (a strict window). */
/** setAside: a low-energy day leaves Deep work without a tiny version for a fuller day; it is listed, not planned. */
export interface Candidate { task: Task; source: "today" | "milestone"; overdueDays: number; milestone?: Task; target?: string; window?: string; setAside?: boolean }
/** late (4.0): it only fitted in the hours where your blocks rarely get done. */
/** inWindow (5.9): the name of the time window it was planned in. */
export interface PlanItem extends Candidate { start: number; dur: number; committed?: boolean; star?: boolean; tiny?: string; late?: boolean; inWindow?: string }
/** weakAll (4.0): all of today's free time is in your weak hours, so nothing could be moved out of them. */
export interface Plan { items: PlanItem[]; unplaced: Candidate[]; freeMin: number; weakAll?: boolean }

export interface PlanInput {
  cfg: PlannerSettings;
  today: Task[];              // today | overdue
  events: CalEvent[];
  active: Task[];             // all open tasks (for milestones)
  tray: Set<string>;          // tasks that need a decision first
  slips: (id: string) => number;
  seed?: number;              // non-zero = reshuffle within willpower levels
  fill?: number;              // % of free time to fill (defaults to cfg.fill)
  learned?: Learned | null;   // best Deep hours + real durations
  energy?: Energy;            // low: light work + tiny versions; slammed: one tiny thing
  tiny?: Record<string, string>;
  // 4.0, from the record (domain/record.ts); all three are skipped when "learn" is off.
  capacityMin?: number | null; // what you usually finish on a day like today: commitments stop there, the rest is bonus
  weakFrom?: number | null;    // minutes of the day after which your blocks rarely get done: work goes before it when it can
  resting?: Set<string>;       // projects set down in a weekly review: their steps aren't pulled into the plan
  contextOf?: (t: Task) => string;  // 5.2: what headspace a task needs (domain/contexts.ts)
  now?: Date;                  // for tests: which day it is (work day or day off)
  windows?: TimeWindow[];      // 5.9: when kinds of tasks belong (domain/windows.ts)
  projectOf?: (t: Task) => string;  // 5.9: a task's project name, for #Project in a window
}

/** 5.2: today's peak-energy window from the settings (work day or day off), minutes of the day, or null. */
export function peakWindow(cfg: PlannerSettings, day = new Date()): [number, number] | null {
  return parseWindow(workBand(cfg, day) ? cfg.peakWeekday : cfg.peakWeekend);
}

/**
 * 5.2: the same context together. Candidates keep their ranking inside a context, and contexts come in the order of their
 * best task, so the hardest work still leads. Contexts past the day's limit wait (unplaced) instead of adding a switch.
 */
export function batchByContext<T extends { task: Task }>(cands: T[], ctxOf: (t: Task) => string, max: number): { kept: T[]; waiting: T[] } {
  const order: string[] = [];
  for (const c of cands) { const k = ctxOf(c.task); if (!order.includes(k)) order.push(k); }
  const allowed = max > 0 ? order.slice(0, max) : order;
  const kept = allowed.flatMap((k) => cands.filter((c) => ctxOf(c.task) === k));
  return { kept, waiting: cands.filter((c) => !allowed.includes(ctxOf(c.task))) };
}

export function candidates({ cfg, today, active, tray, resting, now = new Date() }: PlanInput): Candidate[] {
  const t0 = startOfToday(now);
  const list: Candidate[] = [];
  for (const t of today) {
    const d = parseDue(t.due);
    if (!d || tray.has(t.id)) continue;
    if (d.hasTime && sameDay(d.d, now)) continue; // already has a slot
    if (d.d < t0 && willMove(t, now)) continue; // 5.17: a missed routine goes to the weekend, not today
    list.push({ task: t, source: "today", overdueDays: d.d < t0 ? Math.round((+t0 - +d.d) / 864e5) : 0 });
  }
  if (cfg.milestoneSteps > 0) {
    const milestones = active.filter((m) => isMilestone(m) && !resting?.has(m.id)).flatMap((m) => {
      const next = active.filter((t) => t.parent_id === m.id).sort((a, b) => (a.child_order ?? 0) - (b.child_order ?? 0))[0];
      return next ? [{ m, target: (m.deadline && m.deadline.date) || (m.due && m.due.date) || "9999", next }] : [];
    }).sort((a, b) => a.target.localeCompare(b.target));
    let added = 0;
    for (const x of milestones) {
      if (added >= cfg.milestoneSteps) break;
      if (list.some((c) => c.task.id === x.next.id) || today.some((t) => t.id === x.next.id)) continue;
      if (x.next.due && x.next.due.is_recurring) continue;
      list.push({ task: x.next, source: "milestone", milestone: x.m, overdueDays: 0, target: x.target });
      added++;
    }
  }
  return list;
}

function rng(seed: number) { let s = seed || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export const TINY_MIN = 10;

export function buildPlan(input: PlanInput): Plan {
  const { slips } = input;
  const energy = input.energy || "full";
  // Low energy: two commitments, Deep work only as its tiny version. Slammed: one tiny thing, nothing else.
  const cfg = energy === "full" ? input.cfg : { ...input.cfg, commitCount: energy === "low" ? Math.min(2, input.cfg.commitCount) : 1 };
  const tinyOf = (t: Task) => input.tiny?.[t.id] || "";
  const now = input.now || new Date();
  let cands = candidates({ ...input, now });
  const setAside: Candidate[] = [];
  if (energy !== "full") {
    for (const c of cands) if (willpower(c.task, cfg) === 3 && !tinyOf(c.task)) setAside.push({ ...c, setAside: true });
    cands = cands.filter((c) => willpower(c.task, cfg) < 3 || tinyOf(c.task));
  }
  const rand = rng(input.seed || 0);
  const jitter = new Map(cands.map((c) => [c.task.id, input.seed ? rand() : 0]));
  // Tasks that slipped before rank higher so they stop sinking.
  const rank = (c: Candidate) => energy === "slammed"
    ? (tinyOf(c.task) ? 2 : 0) + (c.task.priority || 1) * 0.3 + (c.overdueDays > 0 ? 0.25 : 0)   // the easiest meaningful thing
    : willpower(c.task, cfg) + Math.min(1.5, 0.5 * slips(c.task.id)) + (c.overdueDays > 0 ? 0.25 : 0);
  cands.sort((a, b) =>
    rank(b) - rank(a) ||
    willpower(b.task, cfg) - willpower(a.task, cfg) ||
    jitter.get(a.task.id)! - jitter.get(b.task.id)! ||
    (b.task.priority || 1) - (a.task.priority || 1) ||
    b.overdueDays - a.overdueDays ||
    (a.target || "9999").localeCompare(b.target || "9999") ||
    (a.task.child_order ?? 0) - (b.task.child_order ?? 0));

  // 5.2: one context at a time, and only so many contexts in a day.
  let waiting: Candidate[] = [];
  const unplacedEarly: Candidate[] = [];
  const ctxOf = input.contextOf;
  if (ctxOf && cfg.batch !== false && energy === "full") ({ kept: cands, waiting } = batchByContext(cands, ctxOf, cfg.maxContexts ?? 4));
  const seam = ctxOf && cfg.batch !== false ? cfg.seam ?? 10 : 0;
  const peak = peakWindow(cfg, now);
  let last: { end: number; ctx: string } | null = null;

  // 5.9: time windows. Each candidate's window today; the day opens earlier or later for windows that need it.
  const day = now;
  const winOf = new Map<string, { name: string; range: [number, number]; strict: boolean }>();
  for (const c of cands) {
    const w = windowOf(c.task, input.windows, input.projectOf?.(c.task) || "");
    const r = w ? rangeOn(w, cfg, day) : null;
    if (w && r) winOf.set(c.task.id, { name: w.name, range: r, strict: !!w.strict });
  }
  const dayFrom = toMin(cfg.dayStart), dayTo = toMin(cfg.dayEnd);
  const spans = [...winOf.values()].map((w) => w.range);
  const span: [number, number] = [Math.min(dayFrom, ...spans.map((r) => r[0])), Math.max(dayTo, ...spans.map((r) => r[1]))];
  // Strict ones whose window is already behind you today wait for another day.
  const nowMin = minOfDay(now);
  for (const c of [...cands]) {
    const w = winOf.get(c.task.id);
    if (w?.strict && w.range[1] <= nowMin) { cands = cands.filter((x) => x !== c); unplacedEarly.push({ ...c, window: w.name }); }
  }

  let free = freeIntervals(cfg, input.today, input.events, span, now);
  const freeMin = freeIntervals(cfg, input.today, input.events, undefined, now).reduce((s, [a, z]) => s + (z - a), 0);
  const budget = Math.floor(freeMin * ((input.fill ?? cfg.fill) / 100)) +
    free.reduce((s, [a, z]) => s + Math.max(0, Math.min(z, dayFrom) - a) + Math.max(0, z - Math.max(a, dayTo)), 0);   // the opened-up time is for windows only
  const learned = cfg.learn ? input.learned : null;
  let weakFrom = cfg.learn && energy === "full" && input.weakFrom != null ? input.weakFrom : null;
  // With no free time before the weak hours there is nothing to choose between: say so once instead of marking every block.
  const weakAll = weakFrom !== null && free.length > 0 && free.every(([a]) => a >= weakFrom!);
  if (weakAll) weakFrom = null;
  const capacity = cfg.learn && energy === "full" && input.capacityMin != null ? input.capacityMin : null;
  let used = 0, committedMin = 0;
  const items: PlanItem[] = [], unplaced: Candidate[] = [...waiting, ...unplacedEarly, ...setAside];
  let committed = 0, deepCommitted = 0;
  for (const c of cands) {
    if (energy === "slammed" && items.length >= 1) { unplaced.push(c); continue; }
    const tiny = energy !== "full" && tinyOf(c.task) ? tinyOf(c.task) : "";
    const dur = tiny ? TINY_MIN : energy === "slammed" ? Math.min(15, learnedMinutes(c.task, cfg, learned)) : learnedMinutes(c.task, cfg, learned);
    if (used + dur > budget) { unplaced.push(c); continue; }
    const deep = willpower(c.task, cfg) === 3;
    // Deep work goes into your peak hours (5.2), or else as close as possible to the hours you actually finish Deep work;
    // the rest takes the earliest slot.
    const pref = deep && peak ? peak[0] : deep && learned?.deepHour != null ? learned.deepHour : null;
    // 5.9: where it may go, in order of preference. Its own window first. Without one (or a soft one that's full): the
    // normal day, keeping clear the windows of tasks still waiting their turn, then the normal day as it is.
    const win = winOf.get(c.task.id);
    // Tasks still waiting for a window: what each window needs left over, so others only take what it can spare.
    const needs = new Map<string, { range: [number, number]; need: number }>();
    for (const x of cands.slice(cands.indexOf(c) + 1)) {
      const w = winOf.get(x.task.id);
      if (!w) continue;
      const k = w.range.join("-"), n = needs.get(k) || { range: w.range, need: 0 };
      n.need += learnedMinutes(x.task, cfg, learned) + cfg.gap; needs.set(k, n);
    }
    const spares = (s0: number) => [...needs.values()].every(({ range, need }) =>
      free.reduce((sum, [fa, fz]) => {
        const a = Math.max(fa, range[0]), z = Math.min(fz, range[1]);
        if (z <= a) return sum;
        const cut = Math.max(0, Math.min(z, s0 + dur + cfg.gap) - Math.max(a, s0 - cfg.gap));
        return sum + (z - a) - cut;
      }, 0) >= need);
    const tries: { allowed: [number, number][]; inWindow?: string; spare?: boolean }[] = [];
    if (win) tries.push({ allowed: [win.range], inWindow: win.name });
    if (!win?.strict) {
      if (needs.size) tries.push({ allowed: [[dayFrom, dayTo]], spare: true });
      tries.push({ allowed: [[dayFrom, dayTo]] });
    }
    let slot = -1, start = 0, inWindow: string | undefined;
    for (const tr of tries) {
      let fits = fitsIn(free, dur, tr.allowed);
      // Keeping room: also try just before or just after each waiting window, then keep the starts that spare it.
      if (tr.spare) fits = fits.flatMap((f) => [f.a, ...[...needs.values()].flatMap(({ range }) => [ceilTo(range[1] + cfg.gap, 5), range[0] - cfg.gap - dur - ((range[0] - cfg.gap - dur) % 5)])]
        .filter((a, i, all) => a >= f.a && a + dur <= f.z && all.indexOf(a) === i).map((a) => ({ ...f, a })))
        .filter((f) => spares(f.a)).sort((x, y) => x.a - y.a);
      if (!fits.length) continue;
      inWindow = tr.inWindow;
      if (pref === null || tr.inWindow) {
        // The earliest slot that starts before your weak hours, if there is one; otherwise the earliest slot.
        const f = (weakFrom !== null && !tr.inWindow && fits.find((x) => x.a < weakFrom!)) || fits[0];
        if (!f) continue;   // never: `fits` isn't empty here
        slot = f.slot; start = f.a;
        // 5.2: a short seam when the context changes, so you land before the next thing starts.
        const ctx = ctxOf ? ctxOf(c.task) : "";
        if (last && seam > 0 && ctx !== last.ctx && start >= last.end && start < last.end + cfg.gap + seam) {
          const later = ceilTo(last.end + cfg.gap + seam, 5);
          if (later + dur <= f.z) start = later;
        }
      } else {
        let bestDist = Infinity;
        for (const f of fits) {
          const s0 = Math.min(ceilTo(Math.min(Math.max(pref, f.a), f.z - dur), 5), f.z - dur);
          const dist = Math.abs(s0 - pref);
          if (dist < bestDist) { bestDist = dist; slot = f.slot; start = s0; }
        }
      }
      break;
    }
    if (slot === -1 && win?.strict) { unplaced.push({ ...c, window: win.name }); continue; }
    if (slot === -1) { unplaced.push(c); continue; }
    // The first few you place are your commitments (at most one Deep); the rest are bonus.
    // 4.0: a commitment has to fit in what you usually finish, and not sit in your weak hours (the first one always counts).
    const late = weakFrom !== null && start >= weakFrom;
    const fits = committed === 0 || ((capacity === null || committedMin + dur <= capacity) && !late);
    const commit = committed < cfg.commitCount && (!deep || deepCommitted === 0) && fits;
    if (commit) { committed++; committedMin += dur; if (deep) deepCommitted++; }
    items.push({ ...c, start, dur, committed: commit, ...(tiny ? { tiny } : {}), ...(late ? { late } : {}), ...(inWindow ? { inWindow } : {}) });
    if (!last || start + dur >= last.end) last = { end: start + dur, ctx: ctxOf ? ctxOf(c.task) : "" };
    used += dur;
    free = carve(free, slot, start, dur, cfg.gap);
  }
  items.sort((x, y) => x.start - y.start);
  return { items, unplaced, freeMin, ...(weakAll ? { weakAll } : {}) };
}

/**
 * 4.6: which planned blocks still make sense to save, given a fresh look at their tasks (null: couldn't look, keep them all).
 * Out: a task that's gone (finished or deleted), and one whose date changed to after today since the plan was drafted (a
 * repeating task ticked off elsewhere has moved to its next date; saving would pull that one back). The kept blocks carry the
 * fresh task, so the time is written onto what Todoist holds now.
 */
export function stillToPlan<T extends { task: Task }>(items: T[], fresh: Task[] | null, now: Date): { kept: T[]; dropped: T[] } {
  if (!fresh) return { kept: items, dropped: [] };
  const byId = new Map(fresh.filter((t) => !t.checked && !t.is_deleted).map((t) => [t.id, t]));
  const today = ymd(now), kept: T[] = [], dropped: T[] = [];
  for (const it of items) {
    const t = byId.get(it.task.id);
    const was = it.task.due?.date, d = t ? parseDue(t.due) : null;
    if (!t || (d && t.due?.date !== was && ymd(d.d) > today)) dropped.push(it);
    else kept.push({ ...it, task: t });
  }
  return { kept, dropped };
}
