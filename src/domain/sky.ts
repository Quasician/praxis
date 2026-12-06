// The night sky: your projects as constellations.
//   • Each @milestone task is a constellation; its sub-tasks are the stars.
//   • Finished steps are lit stars, joined by lines. Steps still to do are faint, so the whole shape shows from day one.
//   • A project's height is its deadline: the closer it is, the lower it sinks toward the horizon.
//   • Bigger steps (longer duration) are brighter stars.
//   • Finished projects drift up into the Milky Way; finished loose tasks are stardust.
// Todoist only serves ~3 months of completed tasks, so the sky keeps its own record of every star (in the config).
// 6.7: your goals for the body (strength goals, the weight goal, the reading plan, habits still forming, sleep) join
// them, in a region of their own. Arete's engine works them out fresh each time (`skyGoals`); they are never saved here.
import { isMilestone } from "../lib/tasks";
import type { Area, Task } from "../lib/types";
import { dimOf, quietDays, standing, type Standing } from "./review";
import { forecast, isBehind, whenText } from "./forecast";
import type { SkyGoal, SkyGoalKind } from "../../arete/src/shared/skyGoals";

/** lit (6.7): a goal's star that is lit but has no day to it (a tenth of a habit's strength). */
export interface SkyStep { id: string; title: string; min: number; done?: string; lit?: boolean }
/** A goal's own parts (6.7): what it is, its line, and whether it's behind the pace it set itself. */
export interface SkyGoalInfo { kind: SkyGoalKind; line: string; behind: boolean }
/** rest (4.0): set down in a weekly review (when). kept (4.0): the last time a review chose to keep going, which restarts its clock. */
export interface SkyConstellation { name: string; area?: string; steps: SkyStep[]; since: string; finished?: string; target?: string | null; seed?: string; legend?: string; rest?: string; kept?: string; goal?: SkyGoalInfo }
export interface SkyRecord { cons: Record<string, SkyConstellation>; dust: Record<string, number> }

export const EMPTY_SKY: SkyRecord = { cons: {}, dust: {} };
const DUST_KEEP = 400;   // days of stardust kept
const DEFAULT_MIN = 20;  // a step with no duration
const JUST_MADE = 10 * 60_000; // a project made in Praxis is kept this long while Todoist's lists catch up

const plainTitle = (s: string) => String(s || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").trim();
const minutesOf = (t: Task) => {
  const d = t.duration;
  if (!d) return DEFAULT_MIN;
  const m = d.unit === "day" ? d.amount * 1440 : d.amount;
  return m > 0 && m < 1440 ? m : DEFAULT_MIN;
};
const ymdOf = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const targetOf = (m: Task) => (m.deadline && m.deadline.date) || (m.due && m.due.date && m.due.date.slice(0, 10)) || null;

/**
 * Brings the saved sky up to date with Todoist. Pure: returns a new record (or the same object if nothing changed).
 * Steps keep the order they were first seen in, so a constellation's shape never reshuffles: new steps add stars.
 */
export function mergeSky(prev: SkyRecord | undefined, active: Task[], completed: Task[], areas: Area[], now = new Date()): SkyRecord {
  const old = prev || EMPTY_SKY;
  const cons: Record<string, SkyConstellation> = {};
  const areaOf = (projectId: string) => areas.find((a) => a.projects.includes(projectId))?.id;
  const activeById = new Map(active.map((t) => [t.id, t]));
  const doneById = new Map(completed.map((t) => [t.id, t]));
  const childrenOpen = new Map<string, Task[]>(), childrenDone = new Map<string, Task[]>();
  for (const t of active) if (t.parent_id) childrenOpen.set(t.parent_id, [...(childrenOpen.get(t.parent_id) || []), t]);
  for (const t of completed) if (t.parent_id) childrenDone.set(t.parent_id, [...(childrenDone.get(t.parent_id) || []), t]);

  const build = (id: string, m: Task | undefined, was: SkyConstellation | undefined, finishedAt?: string): SkyConstellation => {
    const open = (childrenOpen.get(id) || []).sort((a, b) => (a.child_order ?? 0) - (b.child_order ?? 0));
    const done = (childrenDone.get(id) || []).sort((a, b) => (a.completed_at || "").localeCompare(b.completed_at || ""));
    const steps: SkyStep[] = [];
    // Keep every star we already know about, in its original place.
    for (const s of was?.steps || []) {
      const a = activeById.get(s.id), c = doneById.get(s.id);
      if (a) steps.push({ id: s.id, title: plainTitle(a.content), min: minutesOf(a) });                       // open (maybe reopened)
      else if (c) steps.push({ id: s.id, title: plainTitle(c.content), min: minutesOf(c), done: s.done || c.completed_at || now.toISOString() });
      else if (s.done) steps.push(s);                                                                           // done long ago: kept forever
      else if (finishedAt) steps.push({ ...s, done: finishedAt });                                              // the project was finished with it
      // else: deleted in Todoist, so the star goes too
    }
    const known = new Set(steps.map((s) => s.id));
    // New stars: ones already finished first (in the order you did them), then the open ones in Todoist's order.
    for (const c of done) if (!known.has(c.id)) steps.push({ id: c.id, title: plainTitle(c.content), min: minutesOf(c), done: c.completed_at || now.toISOString() });
    for (const a of open) if (!known.has(a.id)) steps.push({ id: a.id, title: plainTitle(a.content), min: minutesOf(a) });
    const src = m || doneById.get(id);
    const area = (src && areaOf(src.project_id)) || was?.area;
    return {
      name: src ? plainTitle(src.content) : was?.name || "Project",
      ...(area ? { area } : {}),
      since: was?.since || now.toISOString(),
      steps,
      ...(finishedAt ? { finished: finishedAt } : {}),
      target: src ? targetOf(src) : was?.target ?? null,
      ...(was?.seed ? { seed: was.seed } : {}),
      ...(was?.legend ? { legend: was.legend } : {}),
      ...(was?.rest && !finishedAt ? { rest: was.rest } : {}),
      ...(was?.kept ? { kept: was.kept } : {}),
    };
  };

  for (const m of active.filter(isMilestone)) cons[m.id] = build(m.id, m, old.cons[m.id]);
  for (const [id, was] of Object.entries(old.cons)) {
    if (cons[id]) continue;
    if (was.finished) { cons[id] = was; continue; }                                    // already in the Milky Way
    const c = doneById.get(id);
    if (c) cons[id] = build(id, undefined, was, c.completed_at || now.toISOString());   // just finished
    else if (!was.steps.length && now.getTime() - Date.parse(was.since) < JUST_MADE) cons[id] = was; // just created here: Todoist hasn't caught up yet
    // else: deleted (or no longer a milestone): it leaves the sky
  }
  // Milestones finished before Praxis ever saw them still belong in the Milky Way.
  for (const c of completed) {
    if (cons[c.id] || !isMilestone(c)) continue;
    if ((childrenDone.get(c.id) || []).length) cons[c.id] = build(c.id, undefined, undefined, c.completed_at || now.toISOString());
  }

  // Stardust: finished tasks that aren't project steps, counted per day. Max keeps days that rolled out of Todoist's window.
  const stepIds = new Set(Object.values(cons).flatMap((x) => x.steps.map((s) => s.id)));
  const counts: Record<string, number> = {};
  for (const t of completed) {
    if (!t.completed_at || stepIds.has(t.id) || cons[t.id] || t.parent_id && cons[t.parent_id]) continue;
    const k = ymdOf(t.completed_at); counts[k] = (counts[k] || 0) + 1;
  }
  const dust: Record<string, number> = { ...old.dust };
  for (const [k, n] of Object.entries(counts)) dust[k] = Math.max(dust[k] || 0, n);
  const cutoff = ymdOf(new Date(now.getTime() - DUST_KEEP * 864e5).toISOString());
  for (const k of Object.keys(dust)) if (k < cutoff) delete dust[k];

  const next = { cons, dust };
  return JSON.stringify(next) === JSON.stringify(old) ? old : next;
}

// ---------------------------------------------------------------- layout

/** Same seed, same numbers: shapes are stable across sessions and machines. */
export function seeded(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * A constellation's shape: star i depends only on the project's id and the stars before it,
 * so adding a step adds a star without moving the others. Mostly a winding path, with the odd branch.
 */
export function shapeOf(id: string, n: number): { pts: { x: number; y: number }[]; links: [number, number][] } {
  const rnd = seeded(id);
  const pts = [{ x: 0, y: 0 }];
  const links: [number, number][] = [];
  let ang = rnd() * Math.PI * 2;
  for (let i = 1; i < n; i++) {
    const branch = i > 2 && rnd() < 0.25;
    const from = branch ? Math.floor(rnd() * (i - 1)) : i - 1;
    // Real constellations zig-zag: turn 35-110 degrees each step, left or right.
    const turn = (0.6 + rnd() * 1.3) * (rnd() < 0.5 ? -1 : 1);
    const len = 0.85 + rnd() * 0.4;
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    let best: { x: number; y: number } | null = null, bestScore = Infinity, a = ang + turn;
    // Try a few directions; keep stars apart and the shape compact (close to its middle).
    const base = pts[from];
    if (!base) break;   // never: `from` is always an earlier star
    for (let k = 0; k < 8; k++, a += 0.8) {
      const p = { x: base.x + Math.cos(a) * len, y: base.y + Math.sin(a) * len * 0.85 };
      const crowd = pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.62) ? 100 : 0;
      const score = crowd + Math.hypot(p.x - cx, (p.y - cy) * 1.5) * 0.6 + k * 0.05;
      if (score < bestScore) { bestScore = score; best = p; if (!crowd && k === 0) break; }
    }
    if (!best) break;   // never: the first direction always scores below Infinity
    ang = Math.atan2(best.y - base.y, best.x - base.x);
    pts.push(best);
    links.push([from, i]);
  }
  return { pts, links };
}

export interface StarView { id: string; x: number; y: number; r: number; lit: boolean; next: boolean; today: boolean; fresh: boolean; title: string; done?: string | undefined; min: number }
export interface ConstellationView {
  id: string; name: string; color: string; areaName: string;
  x: number; y: number; w: number; h: number;          // bounds, for the label and clicking
  stars: StarView[]; links: { a: number; b: number; lit: boolean }[];
  lit: number; total: number; daysLeft: number | null; late: boolean; finished?: string | undefined; target: string | null; legend?: string | undefined;
  dim: number; standing: Standing; quiet: number;
  /** 6.7: one of your goals rather than a project (its kind, line and whether it's behind). */
  goal?: SkyGoalInfo | undefined;
  pace: { when: string; behind: boolean } | null;      // 4.2: when it finishes at this pace (null: not enough stars yet)      // 4.0: how faded it is (0 = bright), and how many days since a star was lit
  nextStep: StarView | null;
  /** The line under the name ("2 of 4 · due Dec 10"), and how much of the label fits without touching a neighbour. */
  sub: string; label: LabelMode;
}
/**
 * full: name and the line under it; name: the name only; side: the name only, beside the stars (for a short band of
 * sky); none: just the stars (the name shows on hover).
 */
export type LabelMode = "full" | "name" | "side" | "none";
export interface DustView { x: number; y: number; r: number; o: number; fresh: boolean }
export interface SkyLayout {
  width: number; height: number; horizon: number; constellations: ConstellationView[]; milky: ConstellationView[]; dust: DustView[];
  regions: { id?: string | undefined; name: string; color: string; x: number; w: number }[];
  /** Projects left out of a compact sky because there wasn't room for them at a readable size (the full Sky shows them). */
  hidden: number;
}

export interface LayoutOpts {
  width: number;                  // viewBox units (height is fixed)
  areas: Area[];
  colorOf: (c?: string) => string;
  now?: Date;
  nextIds: Map<string, string>;   // milestone id -> its next open step (Todoist order)
  todayIds: Set<string>;          // steps due today
  seenAt: number;                 // stars lit after this get the "just lit" animation
  allAreas?: boolean;             // 3.8: every area gets its region, even with nothing in the sky yet
  /** 6.7: Arete's goals, drawn beside the projects in a region of their own. */
  goals?: SkyGoal[] | undefined;
  /** Sky units per screen pixel: labels and halos are drawn this many units per pixel, so their size depends on it. */
  labelScale?: number;
  /**
   * The small sky behind Day and Week: only the open band between `top` and `floor` (sky units, above the mountains) is
   * used, names are smaller and halos tighter, shapes never shrink below a readable size, and when not every project
   * fits that way the ones that matter least right now are left out (counted in `hidden`).
   */
  compact?: { top: number; floor: number } | undefined;
}

/** The region your goals sit in, to the right of your areas. */
export const GOALS_REGION = { id: "praxis:goals", name: "Body and mind", color: "#f2b880" } as const;
export const GOAL_KIND_NAMES: Record<SkyGoalKind, string> = { lift: "Strength goal", weight: "Weight goal", reading: "Reading plan", habit: "Habit forming", sleep: "Sleep" };

/**
 * Arete's goals as constellations, keyed like projects: a star per step, lit as you get there. A goal you've reached
 * goes up into the Milky Way like a finished project.
 */
export function goalConstellations(goals: SkyGoal[], now = new Date()): Record<string, SkyConstellation> {
  const out: Record<string, SkyConstellation> = {};
  for (const g of goals) {
    if (!g.stars.length) continue;
    out[g.id] = {
      name: g.name, area: GOALS_REGION.id, since: now.toISOString(), target: g.target,
      steps: g.stars.map((st, i) => ({ id: `${g.id}#${i}`, title: st.title, min: 30, ...(st.on ? { done: st.on } : {}), ...(st.lit && !st.on ? { lit: true } : {}) })),
      ...(g.reached ? { finished: g.reached } : {}),
      goal: { kind: g.kind, line: g.line, behind: g.behind },
    };
  }
  return out;
}

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);
const shortDate = (iso: string) => new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The line under a constellation's name. */
export function subLine(c: Pick<ConstellationView, "lit" | "total" | "pace" | "standing" | "target" | "late" | "daysLeft" | "quiet"> & { goal?: SkyGoalInfo | undefined }): string {
  if (c.goal) return c.goal.line + (c.target && c.daysLeft !== null && c.daysLeft >= 0 ? ` · by ${shortDate(c.target)}` : "");
  return `${c.lit} of ${c.total}`
    + (c.pace && c.standing !== "stalled" && c.standing !== "resting" ? ` · ${c.pace.when} at this pace` : "")
    + (c.target ? ` · ${c.late ? `${days(-(c.daysLeft ?? 0))} late` : c.daysLeft === 0 ? "due today" : `due ${shortDate(c.target)}`}` : "")
    + (c.standing === "resting" ? " · set down" : c.standing === "stalled" || c.standing === "quiet" ? ` · quiet ${days(c.quiet)}` : "");
}

export interface SkyBox { x: number; y: number; w: number; h: number }
/** Widest a character of the label gets, as a share of the font size (generous, so an estimate never undershoots). */
const CHAR_W = 0.62;
/**
 * Everything a constellation draws, in sky units: its stars with their halos, and its label underneath (as the canvas
 * draws them: name about 24px below the lowest star at up to 16px, the line under it 19px lower at 13px, and the sky's progress bar under that). Two constellations
 * clash when these boxes meet.
 */
export function skyBox(v: Pick<ConstellationView, "x" | "y" | "w" | "h" | "name" | "sub" | "label">, k = 1, compact = false): SkyBox {
  const halo = (compact ? COMPACT.halo : 18) * k;
  const nameW = v.label === "none" ? 0 : v.name.length * (compact ? COMPACT.font : 16) * k * CHAR_W;
  if (v.label === "side") {
    const h = Math.max(v.h + 2 * halo, 22 * k);
    return { x: v.x - halo, y: v.y + v.h / 2 - h / 2, w: halo + v.w + COMPACT.beside * k + nameW + 4 * k, h };
  }
  const subW = v.label === "full" ? Math.max(v.sub.length * 13 * k * CHAR_W, 90 * k) : 0;
  const labelH = v.label === "full" ? 56 * k : v.label === "name" ? (compact ? COMPACT.below + 6 : 32) * k : 0;
  return { x: v.x - halo, y: v.y - halo, w: Math.max(v.w + 2 * halo, Math.max(nameW, subW) + halo + 4 * k), h: v.h + halo + Math.max(halo, labelH) };
}
/** How the compact sky draws a constellation, in screen pixels: halo radius, name size, the name's baseline below the
 * lowest star (or its gap beside the shape), and the smallest a shape's step may be. */
export const COMPACT = { halo: 10, font: 13, below: 18, beside: 9, minStep: 15, more: [150, 40] as const };
const meet = (a: SkyBox, b: SkyBox, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

export const SKY_H = 420;
const HORIZON = 372;
const TOP = 96;                   // below the Milky Way
/** Tried in order until every constellation has a place of its own: smaller shapes first, then shorter labels. */
const FITS: [LabelMode, number][] = [["full", 1], ["full", 0.85], ["full", 0.72], ["full", 0.6], ["full", 0.5], ["full", 0.42], ["full", 0.35],
  ["name", 0.35], ["name", 0.28], ["none", 0.28], ["none", 0.22], ["none", 0.16]];

/** Where everything goes. Areas are regions of the sky, left to right; deadlines set the height. */
export function layoutSky(sky: SkyRecord, o: LayoutOpts): SkyLayout {
  const now = o.now || new Date();
  const W = Math.max(600, o.width);
  const cons = o.goals?.length ? { ...sky.cons, ...goalConstellations(o.goals, now) } : sky.cons;
  const live = Object.entries(cons).filter(([, c]) => !c.finished && c.steps.length);
  const done = Object.entries(cons).filter(([, c]) => c.finished).sort((a, b) => (a[1].finished || "").localeCompare(b[1].finished || ""));

  // Regions: the areas that have a project in the sky, in your area order; then everything else.
  const used = o.allAreas ? o.areas : o.areas.filter((a) => live.some(([, c]) => c.area === a.id));
  const isOther = (c: SkyConstellation) => c.area !== GOALS_REGION.id && (!c.area || !o.areas.some((a) => a.id === c.area));
  const hasOther = live.some(([, c]) => isOther(c));
  const hasGoals = live.some(([, c]) => c.area === GOALS_REGION.id);
  const regionList = [...used.map((a) => ({ id: a.id as string | undefined, name: a.name, color: o.colorOf(a.color) })), ...(hasOther ? [{ id: undefined, name: "Other", color: "#c9cfdc" }] : []),
    ...(hasGoals ? [{ id: GOALS_REGION.id as string | undefined, name: GOALS_REGION.name, color: GOALS_REGION.color }] : [])];
  // Each area gets an equal share; your goals get one each, up to as many as the areas have between them (they keep to
  // their own region).
  const goalCount = live.filter(([, c]) => c.area === GOALS_REGION.id).length;
  const shareOf = (id: string | undefined) => (id === GOALS_REGION.id ? Math.max(1, Math.min(goalCount, regionList.length - 1)) : 1);
  const unit = (W - 80) / Math.max(1, regionList.reduce((n, r) => n + shareOf(r.id), 0));
  const regionW = unit;
  let at = 40;
  const regions = regionList.map((r) => { const w = unit * shareOf(r.id); const out = { id: r.id, name: r.name, color: r.color, x: at, w }; at += w; return out; });
  const goalsRegion = regions.find((r) => r.id === GOALS_REGION.id);

  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const daysTo = (t?: string | null) => (t ? Math.round((new Date(t.length <= 10 ? `${t}T00:00:00` : t).getTime() - day0.getTime()) / 864e5) : null);
  const heightFor = (d: number | null) => (d === null ? TOP + 40 : d < 0 ? HORIZON - 34 : HORIZON - 50 - (Math.min(d, 60) / 60) * (HORIZON - 50 - TOP));

  const build = (id: string, c: SkyConstellation, scale: number, color: string): ConstellationView => {
    const { pts, links } = shapeOf(c.seed || id, c.steps.length);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const nextId = o.nextIds.get(id);
    const stars = c.steps.map((s, i): StarView => {
      const lit = !!s.done || !!s.lit;
      return {
        id: s.id, title: s.title, done: s.done, min: s.min, lit,
        x: ((pts[i]?.x ?? minX) - minX) * scale, y: ((pts[i]?.y ?? minY) - minY) * scale,
        r: lit ? 3.2 + Math.min(4.2, Math.sqrt(s.min / 9)) : 2.4,
        next: !lit && s.id === nextId, today: !lit && o.todayIds.has(s.id),
        fresh: lit && !!s.done && Date.parse(s.done) > o.seenAt,
      };
    });
    const w = (Math.max(...xs) - minX) * scale, h = (Math.max(...ys) - minY) * scale;
    const d = daysTo(c.target);
    return {
      id, name: c.name, color, areaName: o.areas.find((a) => a.id === c.area)?.name || "",
      x: 0, y: 0, w, h, stars, links: links.map(([a, b]) => ({ a, b, lit: !!(stars[a]?.lit && stars[b]?.lit) })),
      lit: stars.filter((s) => s.lit).length, total: stars.length, daysLeft: d, late: d !== null && d < 0,
      // A goal keeps its own pace (its line says it): no finish forecast, no fading, never quiet.
      pace: c.goal ? null : (() => { const f = forecast(c, now.getTime()); return f ? { when: whenText(f), behind: isBehind(f) } : null; })(),
      dim: c.goal ? 0 : dimOf(c, now.getTime()), standing: c.goal ? (c.finished ? "finished" : "moving") : standing(c, now.getTime()), quiet: c.goal ? 0 : quietDays(c, now.getTime()),
      goal: c.goal,
      finished: c.finished, legend: c.legend, target: c.target ?? null, nextStep: stars.find((s) => s.next) || stars.find((s) => !s.lit) || null,
      sub: "", label: "full",
    };
  };
  const k = o.labelScale ?? 1;
  const gap = 8 * k;
  const cmp = o.compact;
  const top = cmp ? cmp.top : TOP, floor = cmp ? cmp.floor : HORIZON;
  // A compact band keeps the same order (sooner deadlines lower), squeezed into its own height.
  const inBand = (y: number) => (cmp ? top + ((y - TOP) / (HORIZON - TOP)) * (floor - top) : y);

  // Each region's projects, nearest deadline first; each wants a height (sooner is lower) and a side of its region.
  const all = regions.flatMap((r) => live
    .filter(([, c]) => (r.id ? c.area === r.id : isOther(c)))
    .map(([id, c]) => ({ id, c, r, want: inBand(heightFor(daysTo(c.target))) }))
    .sort((a, b) => a.want - b.want)
    .map((it, i, list) => ({ ...it, side: list.length > 1 ? (i % 2 ? 0.58 : 0.08) : -1 })));
  type Item = (typeof all)[number];
  const base = Math.min(96, regionW / 4.6, (floor - top) / 3.2);

  /**
   * Places every constellation where it wants to be, or as near as there's room for: no two of them (stars, halos or
   * labels) ever meet, and each stays inside the band (between the Milky Way and the horizon). Null when they don't all
   * fit this way.
   */
  const place = (mode: LabelMode, scale: number, items: Item[]): ConstellationView[] | null => {
    const placed: { v: ConstellationView | null; box: SkyBox }[] = [];
    // The compact band keeps its bottom-right corner free for the "+N more in Sky" button.
    if (cmp) placed.push({ v: null, box: { x: W - COMPACT.more[0] * k, y: floor - COMPACT.more[1] * k, w: COMPACT.more[0] * k, h: COMPACT.more[1] * k } });
    const stepX = Math.max(6, W / 240), stepY = Math.max(3, Math.min(6, (floor - top) / 40));
    for (const it of items) {
      const v = build(it.id, it.c, scale, it.r.color);
      v.label = mode; v.sub = subLine(v);
      const b0 = skyBox({ ...v, x: 0, y: 0 }, k, !!cmp);   // the box's offset from the constellation's corner, and its size
      const loX = 2, hiX = W - b0.w - 2, loY = cmp ? top : TOP - 18 * k, hiY = floor - b0.h;
      if (hiX < loX || hiY < loY) return null;
      const wantX = (it.side < 0 ? it.r.x + it.r.w / 2 - v.w / 2 : it.r.x + it.side * it.r.w) + b0.x;
      const wantY = it.want - v.h / 2 + b0.y;
      let best: SkyBox | null = null, bestScore = Infinity;
      // The last step may land a hair past the edge (adding steps drifts): it is tried at the edge itself, never beyond.
      for (let yy = loY; yy <= hiY + 0.01; yy += stepY) {
        const y = Math.min(yy, hiY);
        for (let xx = loX; xx <= hiX + 0.01; xx += stepX) {
          const x = Math.min(xx, hiX);
          const box = { x, y, w: b0.w, h: b0.h };
          const mid = x + b0.w / 2;
          // Goals never leave their region, and projects never wander into it.
          if (goalsRegion && (it.r === goalsRegion) !== (mid >= goalsRegion.x && mid <= goalsRegion.x + goalsRegion.w)) continue;
          const score = Math.abs(y - wantY) + 0.5 * Math.abs(x - wantX) + (mid < it.r.x || mid > it.r.x + it.r.w ? 400 : 0);
          if (score >= bestScore || placed.some((p) => meet(p.box, box, gap))) continue;
          best = box; bestScore = score;
        }
      }
      if (!best) return null;
      v.x = best.x - b0.x; v.y = best.y - b0.y;
      placed.push({ v, box: best });
    }
    return placed.flatMap((p) => (p.v ? [p.v] : []));
  };

  let constellations: ConstellationView[] = [];
  let hidden = 0;
  if (cmp) {
    // Readable or not at all: shapes no smaller than COMPACT.minStep pixels a step, always named. What matters most
    // right now stays (late, a step on today, the nearest deadlines); the rest wait in the full Sky.
    const minScale = COMPACT.minStep * k;
    const scales = [...new Set([1, 0.85, 0.72, 0.6, 0.5, 0.42].map((f) => base * f).filter((x) => x > minScale).concat(minScale))];
    const rank = (it: Item) => {
      const d = daysTo(it.c.target);
      const today = it.c.steps.some((st) => !st.done && o.todayIds.has(st.id));
      return (d !== null && d < 0 ? 0 : today ? 1 : d !== null && d <= 14 ? 2 : 3) * 1000 + (d ?? 900);
    };
    const byRank = [...all].sort((a, b) => rank(a) - rank(b));
    const keep = (n: number) => { const ids = new Set(byRank.slice(0, n).map((it) => it.id)); return all.filter((it) => ids.has(it.id)); };
    const fits = (n: number): ConstellationView[] | null => {
      for (const sc of scales) for (const mode of ["name", "side"] as const) { const got = place(mode, sc, keep(n)); if (got) return got; }
      return null;
    };
    // The most that fit, found by halving (fewer projects always fit if more do).
    let lo = 0, hi = all.length, best: ConstellationView[] = [];
    const whole = fits(hi);
    if (whole) best = whole;
    else {
      while (lo < hi - 1) { const mid = (lo + hi) >> 1; const got = fits(mid); if (got) { lo = mid; best = got; } else hi = mid; }
    }
    constellations = best;
    hidden = all.length - best.length;
  } else {
    for (const [mode, f] of FITS) {
      const got = place(mode, base * f, all);
      if (got) { constellations = got; break; }
    }
    // More projects than the sky can hold apart even as bare little shapes: tiny ones in rows, a whole cell each.
    if (!constellations.length && all.length) {
      const views = all.map((it) => { const v = build(it.id, it.c, 6, it.r.color); v.label = "none"; v.sub = subLine(v); return v; });
      const cell = Math.max(...views.map((v) => { const b = skyBox(v, k); return Math.max(b.w, b.h); })) + gap;
      const per = Math.max(1, Math.floor((W - 4) / cell));
      constellations = views.map((v, i) => {
        v.x = 2 + 18 * k + (i % per) * cell; v.y = TOP + Math.floor(i / per) * cell;
        return v;
      });
    }
  }

  // The Milky Way: finished projects, small, along a gentle band across the top.
  const milky = done.map(([id, c], i) => {
    const v = build(id, c, 13, "#f3e3bf");
    const t = (i + 0.5) / Math.max(done.length, 6);
    v.x = 40 + t * (W - 120);
    v.y = 18 + Math.sin(t * Math.PI) * 26 - v.h / 2 + 12;
    return v;
  });

  // Stardust: one speck per finished loose task, scattered (seeded by day), newer ones brighter.
  const dust: DustView[] = [];
  const days = Object.entries(sky.dust).sort((a, b) => b[0].localeCompare(a[0]));
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  for (const [k, n] of days) {
    const age = Math.max(0, Math.round((day0.getTime() - new Date(`${k}T00:00:00`).getTime()) / 864e5));
    const rnd = seeded(`dust:${k}`);
    for (let i = 0; i < Math.min(n, 24) && dust.length < 900; i++) {
      dust.push({ x: 10 + rnd() * (W - 20), y: 10 + rnd() * (HORIZON - 30), r: 0.6 + rnd() * 0.7, o: Math.max(0.18, 0.75 - age / 160), fresh: k === todayKey });
    }
  }
  return { width: W, height: SKY_H, horizon: HORIZON, constellations, milky, dust, regions, hidden };
}
