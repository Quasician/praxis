// 5.3 The bridge to Arete: two small files on this PC, one written by each app. Arete writes what it knows about today
// (its habits and their minimum versions, today's workouts from Hevy and Concept2, how many meals are logged) to
// %APPDATA%\Arete\bridge\arete-today.json; Praxis writes its plan for the day to %APPDATA%\Praxis\bridge\praxis-today.json.
// Each app only reads the other's. No keys, weights or meal descriptions go in either file.
// Pure functions: reading Arete's file, what Praxis writes, and matching workouts to blocks.
import { blockOf, type Actual } from "./actuals";
import { parseDue, sameDay } from "../lib/dates";
import { plain } from "../lib/text";
import type { DayRecord, Task } from "../lib/types";

export const BRIDGE_VERSION = 1;

export interface AreteHabit {
  id: string; name: string; kind: string; context: "body" | "creative";
  taskIds: string[];            // the recurring Todoist tasks this habit comes from
  scheduledToday: boolean; doneToday: "full" | "minimum" | "none";
  fullMinutes: number; minimumMinutes: number;
  minimum: string;              // "Just 5 minutes: Morning row": shown as the habit's tiny version
  stage: string; strength: number;
  dontMissTwice: boolean;       // today is scheduled, not done yet, and the last scheduled day was missed
}
export interface AreteSession { kind: string; context: string; source: string; startedAt: string | null; minutes: number | null; title: string | null }
export interface AreteToday { version: number; appVersion: string; writtenAt: string; date: string; habits: AreteHabit[]; sessions: AreteSession[]; food: { meals: number } }

export interface PraxisBlock { id: string; title: string; start: string; end: string; ctx: string }
export interface PraxisToday {
  version: number; app: "praxis"; appVersion: string; writtenAt: string; date: string;
  energy: "full" | "low" | "slammed" | null;
  blocks: PraxisBlock[];
  tinyDone: string[];           // tasks whose tiny version you did today: Arete logs those as the minimum, not the full length
  wantSync: string | null;      // a block for one of Arete's habits ended with no workout to match yet: Arete syncs once per new value
}

const str = (v: unknown): v is string => typeof v === "string";
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);

/** Arete's file for today, or null when Arete isn't installed, hasn't written today, or wrote a shape this version doesn't know. */
export function parseAreteToday(raw: unknown, today: string): AreteToday | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.app !== "arete" || num(r.version) < 1 || r.date !== today) return null;
  const habits = (Array.isArray(r.habits) ? r.habits : []).flatMap((x): AreteHabit[] => {
    const h = x as Record<string, unknown>;
    if (!h || !str(h.id) || !str(h.name) || !str(h.kind) || !str(h.minimum)) return [];
    return [{
      id: h.id, name: h.name, kind: h.kind, context: h.context === "creative" ? "creative" : "body",
      taskIds: Array.isArray(h.taskIds) ? h.taskIds.filter(str) : [],
      scheduledToday: h.scheduledToday === true, doneToday: h.doneToday === "full" || h.doneToday === "minimum" ? h.doneToday : "none",
      fullMinutes: num(h.fullMinutes), minimumMinutes: num(h.minimumMinutes), minimum: h.minimum.slice(0, 160),
      stage: str(h.stage) ? h.stage : "", strength: num(h.strength), dontMissTwice: h.dontMissTwice === true,
    }];
  });
  const sessions = (Array.isArray(r.sessions) ? r.sessions : []).flatMap((x): AreteSession[] => {
    const s = x as Record<string, unknown>;
    if (!s || !str(s.kind) || !str(s.source)) return [];
    return [{ kind: s.kind, context: str(s.context) ? s.context : "body", source: s.source, startedAt: str(s.startedAt) ? s.startedAt : null,
      minutes: typeof s.minutes === "number" && s.minutes > 0 ? s.minutes : null, title: str(s.title) ? s.title : null }];
  });
  const food = r.food && typeof r.food === "object" ? { meals: num((r.food as Record<string, unknown>).meals) } : { meals: 0 };
  return { version: num(r.version), appVersion: str(r.appVersion) ? r.appVersion : "", writtenAt: str(r.writtenAt) ? r.writtenAt : "", date: today, habits, sessions, food };
}

/** The Arete habit a task is (by its recurring Todoist task), if any. */
export const areteHabitFor = (taskId: string, arete: AreteToday | null | undefined): AreteHabit | undefined =>
  arete?.habits.find((h) => h.taskIds.includes(taskId));

/** An Arete habit's minimum, used as its tiny version: Arete owns it, so it wins over a written one. */
export const areteTiny = (taskId: string, arete: AreteToday | null | undefined) => areteHabitFor(taskId, arete)?.minimum;

export interface BlockLike { id: string; start: number; end: number; min: number }
export interface Match { id: string; minutes: number; why: string }

const SOURCE: Record<string, string> = { hevy: "Hevy", concept2: "Concept2", manual: "Arete" };
const NEAR = 90 * 60_000;   // a workout counts for a block if it started within 90 minutes of it

/**
 * Ended blocks for Arete's habits that a real workout answers: same kind, started near the block (or, with no start time,
 * the only one of that kind today). Each workout answers one block. Blocks already answered are left alone.
 */
export function matchWorkouts(blocks: BlockLike[], arete: AreteToday | null | undefined, answered: Record<string, Actual | undefined>, now: number): Match[] {
  if (!arete) return [];
  const used = new Set<number>(), out: Match[] = [];
  for (const b of [...blocks].sort((x, y) => x.start - y.start)) {
    if (answered[b.id] || b.end > now) continue;
    const h = areteHabitFor(b.id, arete);
    if (!h) continue;
    const same = arete.sessions.map((s, i) => ({ s, i })).filter(({ s, i }) => s.kind === h.kind && !used.has(i));
    const timed = same.filter(({ s }) => s.startedAt && Math.abs(Date.parse(s.startedAt) - b.start) <= NEAR + (b.end - b.start));
    const pick = timed.sort((x, y) => Math.abs(Date.parse(x.s.startedAt!) - b.start) - Math.abs(Date.parse(y.s.startedAt!) - b.start))[0]
      || (same.length === 1 && !same[0].s.startedAt ? same[0] : undefined);
    if (!pick) continue;
    used.add(pick.i);
    const minutes = pick.s.minutes ? Math.round(pick.s.minutes) : b.min;
    out.push({ id: b.id, minutes, why: `From ${SOURCE[pick.s.source] || "Arete"}${pick.s.title ? `: ${pick.s.title}` : ""}` });
  }
  return out;
}

const SYNC_STEP = 10 * 60_000, SYNC_FOR = 60 * 60_000;

/**
 * Ask Arete to sync when a block for one of its habits ended in the last hour with no workout to match yet. The value moves on
 * every 10 minutes while that lasts, so Arete tries again a few times as Hevy or Concept2 catch up, then stops.
 */
export function wantSync(blocks: BlockLike[], arete: AreteToday | null | undefined, answered: Record<string, Actual | undefined>, now: number): string | null {
  if (!arete) return null;
  const waiting = blocks.some((b) => b.end <= now && now - b.end < SYNC_FOR && !answered[b.id] && areteHabitFor(b.id, arete)?.context === "body"
    && !matchWorkouts([b], arete, {}, now).length);
  return waiting ? new Date(Math.floor(now / SYNC_STEP) * SYNC_STEP).toISOString() : null;
}

/** What Praxis writes for Arete. */
export function praxisToday(o: { appVersion: string; date: string; energy?: PraxisToday["energy"]; blocks: PraxisBlock[]; tinyDone?: string[]; wantSync: string | null }, now = new Date()): PraxisToday {
  return {
    version: BRIDGE_VERSION, app: "praxis", appVersion: o.appVersion, writtenAt: now.toISOString(), date: o.date,
    energy: o.energy || null, blocks: o.blocks.slice(0, 60), tinyDone: [...new Set(o.tinyDone || [])].slice(0, 100), wantSync: o.wantSync,
  };
}

/** Today's blocks: timed tasks still open, plus planned ones already ticked off (Arete may have ticked a workout itself). */
export function todaysBlocks(today: Task[], rec: DayRecord | undefined, now: Date): (BlockLike & { title: string; task?: Task; wp: number })[] {
  const open = today.filter((t) => { const d = parseDue(t.due); return d?.hasTime && sameDay(d.d, now); })
    .map((t) => ({ ...blockOf(t, now), title: plain(t.content), task: t, wp: 0 }));
  const have = new Set(open.map((b) => b.id));
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  const done = (rec?.planned || []).filter((p) => !have.has(p.id) && p.start != null && p.min)
    .map((p) => { const start = midnight.getTime() + p.start! * 60_000; return { id: p.id, title: plain(p.content), start, end: start + p.min! * 60_000, min: p.min!, wp: p.wp }; });
  return [...open, ...done];
}
