// 5.3 The bridge to Arete: two small files on this PC, one written by each app. Arete writes what it knows about today
// (its habits and their minimum versions, today's workouts from Hevy, Concept2 and Garmin, how many meals are logged) to
// %APPDATA%\Arete\bridge\arete-today.json; Praxis writes its plan for the day to %APPDATA%\Praxis\bridge\praxis-today.json.
// Each app only reads the other's. No keys, weights or meal descriptions go in either file.
// Pure functions: reading Arete's file, what Praxis writes, and matching workouts to blocks. Both files' fields are
// defined once in Arete's arete/src/shared/bridgeContract.ts; the types below are Praxis's view of them.
import { blockOf, type Actual } from "./actuals";
import { parseDue, sameDay } from "../lib/dates";
import { plain } from "../lib/text";
import type { DayRecord, Task } from "../lib/types";
import { parseTraining, type AreteTraining } from "./training";

import { BRIDGE_VERSION, type SickMark } from "../../arete/src/shared/bridgeContract";
export { BRIDGE_VERSION };

export interface AreteHabit {
  id: string; name: string; kind: string; context: "body" | "creative";
  taskIds: string[];            // the recurring Todoist tasks this habit comes from
  scheduledToday: boolean; doneToday: "full" | "minimum" | "none";
  fullMinutes: number; minimumMinutes: number;
  minimum: string;              // "Just 5 minutes: Morning row": shown as the habit's tiny version
  stage: string; strength: number;
  dontMissTwice: boolean;       // today is scheduled, not done yet, and the last scheduled day was missed
  last: { date: string; minutes: number | null; title: string | null; paceSecPer500: number | null } | null;   // 5.4: the last session of this kind
}
/** 5.4: a Hevy routine with its next targets and last time, already in your units. */
export interface AreteRoutine { title: string; exercises: { name: string; target: string; last: string | null }[]; goal: string | null }
export interface AreteSession { kind: string; context: string; source: string; startedAt: string | null; minutes: number | null; title: string | null }
export interface AreteToday {
  version: number; appVersion: string; writtenAt: string; date: string; habits: AreteHabit[]; sessions: AreteSession[]; food: { meals: number };
  program: { name: string; kind: string; week: number; weeks: number } | null;   // 5.4: while today is inside the training program
  routines: AreteRoutine[];                                                       // 5.4
  readiness: AreteReadiness | null;                                               // 5.5: how the morning should open, from Garmin
  sync?: Partial<Record<"hevy" | "concept2" | "todoist" | "withings" | "garmin", AreteSync>>;   // 5.6: how Arete's last syncs went
  week?: AreteWeek;                                                                  // 5.6: Arete's habit review, shown in Praxis's weekly review
  training?: AreteTraining;                                                          // 5.14: four weeks of training, the plan and the program, for the weekly planner
  sick?: SickMark;                                                                   // 5.18: a sick day taken (or taken back) in Arete, and when
}
/** 5.5: Arete's suggestion for the morning commit, from last night's sleep (Garmin) and yesterday's training. */
export interface AreteReadiness { suggest: "full" | "low"; why: string; hasSleep: boolean }
export interface AreteSync { ok: boolean; at: string; message: string }
/** 5.6 How each habit went over the last week Arete reviewed: Praxis shows it so there's one weekly review, not two. */
export interface AreteWeek { weekStart: string; keptRate: number | null; slipped: string | null;
  habits: { name: string; scheduled: number; kept: number; minimum: number }[]; suggestions: string[];
  keeping?: AreteKeeping[];   // 5.12: habits to keep first, as of today
  body?: AreteBody }          // 5.12: the body for the same week
/** 5.12 A habit Arete says needs keeping first: slipping (two planned days missed in a row) or lapsed (nothing for a week). */
export interface AreteKeeping { name: string; state: "slipping" | "lapsed"; quietDays: number }
/** 5.12 The week's body from Arete: active minutes, planned workouts, sleep, weight trend and food (each when there's data). */
export interface AreteBody {
  partial: boolean; activeMinutes: number; activeGoal: number; workoutsDone: number; workoutsPlanned: number;
  sleep: { nights: number; avgMinutes: number; atGoal: number; goal: number } | null;
  weight: { trend: number; change: number | null; units: "lb" | "kg" } | null;
  food: { days: number; kcal: number | null; proteinG: number | null } | null;
}

export interface PraxisBlock { id: string; title: string; start: string; end: string; ctx: string }
export interface PraxisToday {
  version: number; app: "praxis"; appVersion: string; writtenAt: string; date: string;
  energy: "full" | "low" | "slammed" | null;
  blocks: PraxisBlock[];
  vault?: string;               // 5.11: your Obsidian vault's folder
  tinyDone: string[];           // tasks whose tiny version you did today: Arete logs those as the minimum, not the full length
  wantSync: string | null;      // a block for one of Arete's habits ended with no workout to match yet: Arete syncs once per new value
  habitTicks?: HabitTick[];     // 5.13 one owner per habit: today's ticks of Arete's habit tasks, which Arete logs and closes
  sick?: SickMark;              // 5.18: today is a sick day (or was, and was taken back), and when that last changed
}
/** 5.13 A habit task ticked in Praxis and handed to Arete: done (a tiny version is a done tick that's also in tinyDone) or skipped. */
export interface HabitTick { taskId: string; how: "done" | "skip"; at: string }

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
      last: lastOf(h.last),
    }];
  });
  const sessions = (Array.isArray(r.sessions) ? r.sessions : []).flatMap((x): AreteSession[] => {
    const s = x as Record<string, unknown>;
    if (!s || !str(s.kind) || !str(s.source)) return [];
    return [{ kind: s.kind, context: str(s.context) ? s.context : "body", source: s.source, startedAt: str(s.startedAt) ? s.startedAt : null,
      minutes: typeof s.minutes === "number" && s.minutes > 0 ? s.minutes : null, title: str(s.title) ? s.title : null }];
  });
  const food = r.food && typeof r.food === "object" ? { meals: num((r.food as Record<string, unknown>).meals) } : { meals: 0 };
  const pg = r.program as Record<string, unknown> | null | undefined;
  const program = pg && str(pg.name) && str(pg.kind) && num(pg.week) > 0 && num(pg.weeks) > 0 ? { name: pg.name.slice(0, 60), kind: pg.kind, week: num(pg.week), weeks: num(pg.weeks) } : null;
  const routines = (Array.isArray(r.routines) ? r.routines : []).slice(0, 30).flatMap((x): AreteRoutine[] => {
    const o = x as Record<string, unknown>;
    if (!o || !str(o.title)) return [];
    const exercises = (Array.isArray(o.exercises) ? o.exercises : []).slice(0, 20).flatMap((e) => {
      const q = e as Record<string, unknown>;
      return q && str(q.name) && str(q.target) ? [{ name: q.name.slice(0, 60), target: q.target.slice(0, 40), last: str(q.last) ? q.last.slice(0, 40) : null }] : [];
    });
    return [{ title: o.title.slice(0, 60), exercises, goal: str(o.goal) ? o.goal.slice(0, 120) : null }];
  });
  const rd = r.readiness as Record<string, unknown> | null | undefined;
  const readiness = rd && (rd.suggest === "full" || rd.suggest === "low") && str(rd.why) ? { suggest: rd.suggest, why: rd.why.slice(0, 240), hasSleep: rd.hasSleep === true } as AreteReadiness : null;
  // 5.6: Arete's sync results (Arete 0.15 on), for the connections panel.
  const sync: NonNullable<AreteToday["sync"]> = {};
  if (r.sync && typeof r.sync === "object") {
    for (const k of ["hevy", "concept2", "todoist", "withings", "garmin"] as const) {
      const v = (r.sync as Record<string, unknown>)[k] as Record<string, unknown> | undefined;
      if (v && typeof v === "object" && str(v.at)) sync[k] = { ok: v.ok === true, at: v.at, message: str(v.message) ? v.message.slice(0, 160) : "" };
    }
  }
  const week = parseWeek(r.week);
  const training = parseTraining(r.training);
  const sick = parseSick(r.sick);
  return { version: num(r.version), appVersion: str(r.appVersion) ? r.appVersion : "", writtenAt: str(r.writtenAt) ? r.writtenAt : "", date: today, habits, sessions, food, program, routines, readiness,
    ...(Object.keys(sync).length ? { sync } : {}), ...(week ? { week } : {}), ...(training ? { training } : {}), ...(sick ? { sick } : {}) };
}

/** 5.18: a sick-day mark from Arete's file, or null when it's missing or malformed. */
function parseSick(v: unknown): SickMark | null {
  const s = v as Record<string, unknown> | null | undefined;
  if (!s || typeof s !== "object" || typeof s.on !== "boolean" || !str(s.at) || Number.isNaN(Date.parse(s.at))) return null;
  return { on: s.on, at: s.at };
}

function lastOf(v: unknown): AreteHabit["last"] {
  const l = v as Record<string, unknown> | null | undefined;
  if (!l || !str(l.date)) return null;
  return { date: l.date, minutes: typeof l.minutes === "number" && l.minutes > 0 ? l.minutes : null, title: str(l.title) ? l.title : null,
    paceSecPer500: typeof l.paceSecPer500 === "number" && l.paceSecPer500 > 0 ? l.paceSecPer500 : null };
}

function parseWeek(v: unknown): AreteWeek | null {
  if (!v || typeof v !== "object") return null;
  const w = v as Record<string, unknown>;
  if (!str(w.weekStart) || !Array.isArray(w.habits)) return null;
  const habits = w.habits.flatMap((x) => {
    const h = x as Record<string, unknown>;
    return h && str(h.name) ? [{ name: h.name.slice(0, 80), scheduled: num(h.scheduled), kept: num(h.kept), minimum: num(h.minimum) }] : [];
  });
  const keeping = (Array.isArray(w.keeping) ? w.keeping : []).slice(0, 12).flatMap((x): AreteKeeping[] => {
    const k = x as Record<string, unknown>;
    return k && str(k.name) && (k.state === "slipping" || k.state === "lapsed") ? [{ name: k.name.slice(0, 80), state: k.state, quietDays: num(k.quietDays) }] : [];
  });
  const body = parseBody(w.body);
  return { weekStart: w.weekStart, keptRate: typeof w.keptRate === "number" ? w.keptRate : null, slipped: str(w.slipped) ? w.slipped : null, habits,
    suggestions: (Array.isArray(w.suggestions) ? w.suggestions.filter(str) : []).slice(0, 3).map((x) => x.slice(0, 200)),
    ...(Array.isArray(w.keeping) ? { keeping } : {}), ...(body ? { body } : {}) };
}

/** 5.12: Arete's body summary, or null when it's missing or odd. */
function parseBody(v: unknown): AreteBody | null {
  const b = v as Record<string, unknown> | null | undefined;
  if (!b || typeof b !== "object" || typeof b.activeMinutes !== "number") return null;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const s = b.sleep as Record<string, unknown> | null, wt = b.weight as Record<string, unknown> | null, f = b.food as Record<string, unknown> | null;
  return {
    partial: !!b.partial, activeMinutes: Math.max(0, Math.round(b.activeMinutes)), activeGoal: num(b.activeGoal) || 150,
    workoutsDone: num(b.workoutsDone), workoutsPlanned: num(b.workoutsPlanned),
    sleep: s && n(s.avgMinutes) != null && num(s.nights) > 0 ? { nights: num(s.nights), avgMinutes: n(s.avgMinutes)!, atGoal: num(s.atGoal), goal: num(s.goal) || 480 } : null,
    weight: wt && n(wt.trend) != null ? { trend: n(wt.trend)!, change: n(wt.change), units: wt.units === "kg" ? "kg" : "lb" } : null,
    food: f && num(f.days) > 0 ? { days: num(f.days), kcal: n(f.kcal), proteinG: n(f.proteinG) } : null,
  };
}

const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
/** 5.12: the body as a few short phrases, for the weekly review. */
export function bodyPhrases(b: AreteBody): string[] {
  const out = [`${b.activeMinutes} of ${b.activeGoal} active min`];
  if (b.workoutsPlanned) out.push(`workouts ${b.workoutsDone} of ${b.workoutsPlanned}`);
  if (b.sleep) out.push(`sleep ${hm(b.sleep.avgMinutes)} a night (${b.sleep.atGoal} of ${b.sleep.nights} at goal)`);
  if (b.weight) out.push(`weight ${b.weight.trend.toFixed(1)} ${b.weight.units}${b.weight.change != null ? ` (${b.weight.change > 0 ? "+" : b.weight.change < 0 ? "−" : "±"}${Math.abs(b.weight.change).toFixed(1)})` : ""}`);
  if (b.food) out.push(`food ${b.food.days} day${b.food.days === 1 ? "" : "s"} logged${b.food.proteinG != null ? `, ${b.food.proteinG} g protein` : ""}`);
  return out;
}

/** The Arete habit a task is (by its recurring Todoist task), if any. */
export const areteHabitFor = (taskId: string, arete: AreteToday | null | undefined): AreteHabit | undefined =>
  arete?.habits.find((h) => h.taskIds.includes(taskId));

/** An Arete habit's minimum, used as its tiny version: Arete owns it, so it wins over a written one. */
export const areteTiny = (taskId: string, arete: AreteToday | null | undefined) => areteHabitFor(taskId, arete)?.minimum;

export interface BlockLike { id: string; start: number; end: number; min: number }
/** `correct`: the block was already answered by you; the workout only puts its real length in. */
export interface Match { id: string; minutes: number; why: string; src: string; correct?: true }

const SOURCE: Record<string, string> = { hevy: "Hevy", concept2: "Concept2", garmin: "Garmin", manual: "Arete" };
const NEAR = 90 * 60_000;   // a workout counts for a block if it started within 90 minutes of it

/** An answer a synced workout gave ("From Concept2: …"), as opposed to one you gave. */
export const fromWorkout = (a: Actual | undefined) => !!a?.src || (!!a?.why && /^From (Hevy|Concept2|Garmin|Arete)\b/.test(a.why));

/**
 * 5.8: whether a block is still open to a workout. Unanswered, or answered by you as done or partly: your answer stands
 * (done stays done) but its length was a guess, so the real workout's length replaces it when it syncs later. A skip, or
 * an answer a workout already gave, stays as it is.
 */
const openToWorkout = (a: Actual | undefined) => !a || (a.o !== "skipped" && !fromWorkout(a));

/**
 * Ended blocks for Arete's habits that a real workout answers: same kind, started near the block (or, with no start time,
 * the only one of that kind today). Each workout answers one block. A block you answered before the workout synced gets the
 * workout's real length (`correct`).
 */
export function matchWorkouts(blocks: BlockLike[], arete: AreteToday | null | undefined, answered: Record<string, Actual | undefined>, now: number): Match[] {
  if (!arete) return [];
  const used = new Set<number>(), out: Match[] = [];
  for (const b of [...blocks].sort((x, y) => x.start - y.start)) {
    if (!openToWorkout(answered[b.id]) || b.end > now) continue;
    const h = areteHabitFor(b.id, arete);
    if (!h) continue;
    const same = arete.sessions.map((s, i) => ({ s, i })).filter(({ s, i }) => s.kind === h.kind && !used.has(i));
    const timed = same.filter(({ s }) => s.startedAt && Math.abs(Date.parse(s.startedAt) - b.start) <= NEAR + (b.end - b.start));
    const pick = timed.sort((x, y) => Math.abs(Date.parse(x.s.startedAt!) - b.start) - Math.abs(Date.parse(y.s.startedAt!) - b.start))[0]
      || (same.length === 1 && same[0] && !same[0].s.startedAt ? same[0] : undefined);
    if (!pick) continue;
    const mine = answered[b.id];
    // Your answer already has a length and the workout has none to give: nothing to put right.
    if (mine && !pick.s.minutes) continue;
    used.add(pick.i);
    const minutes = pick.s.minutes ? Math.round(pick.s.minutes) : b.min;
    const src = SOURCE[pick.s.source] || "Arete";
    out.push({ id: b.id, minutes, why: `From ${src}${pick.s.title ? `: ${pick.s.title}` : ""}`, src, ...(mine ? { correct: true as const } : {}) });
  }
  return out;
}

const SYNC_STEP = 10 * 60_000, SYNC_FOR = 60 * 60_000;

/**
 * Ask Arete to sync when a block for one of its habits ended in the last hour with no workout to match yet. The value moves on
 * every 10 minutes while that lasts, so Arete tries again a few times as Hevy, Concept2 or Garmin catch up, then stops. A block
 * you answered yourself still asks, so the real length can replace your guess.
 */
export function wantSync(blocks: BlockLike[], arete: AreteToday | null | undefined, answered: Record<string, Actual | undefined>, now: number): string | null {
  if (!arete) return null;
  const waiting = blocks.some((b) => b.end <= now && now - b.end < SYNC_FOR && openToWorkout(answered[b.id]) && areteHabitFor(b.id, arete)?.context === "body"
    && !matchWorkouts([b], arete, {}, now).length);
  return waiting ? new Date(Math.floor(now / SYNC_STEP) * SYNC_STEP).toISOString() : null;
}

/** What Praxis writes for Arete. */
export function praxisToday(o: { appVersion: string; date: string; energy?: PraxisToday["energy"]; blocks: PraxisBlock[]; tinyDone?: string[]; wantSync: string | null; vault?: string; habitTicks?: HabitTick[]; sick?: SickMark | undefined }, now = new Date()): PraxisToday {
  return {
    version: BRIDGE_VERSION, app: "praxis", appVersion: o.appVersion, writtenAt: now.toISOString(), date: o.date,
    energy: o.energy || null, blocks: o.blocks.slice(0, 60), tinyDone: [...new Set(o.tinyDone || [])].slice(0, 100), wantSync: o.wantSync,
    ...(o.vault ? { vault: o.vault.slice(0, 500) } : {}),   // 5.11: your Obsidian vault, so Arete keeps book notes in the same place
    ...(o.habitTicks?.length ? { habitTicks: o.habitTicks.slice(0, 100).map((t) => ({ taskId: t.taskId, how: t.how, at: t.at })) } : {}),   // 5.13
    ...(o.sick ? { sick: { on: o.sick.on, at: o.sick.at } } : {}),   // 5.18
  };
}

// ---------- 5.13 one owner per habit ----------
// Arete is the only app that logs a habit and ticks off its Todoist task. Praxis used to close a habit's task too (when
// you ticked it, did its tiny version, or a block ended), so both apps could close the same repeating task and it jumped
// two dates, or a skip was logged as done. Now, while Arete is running, Praxis hands the tick over in its bridge file.

/** The first Arete version that takes Praxis's habit ticks. */
export const ARETE_TAKES_TICKS = "0.29.0";
/** Arete rewrites its file at least every 5 minutes while it runs: older than this and it's taken to be closed. */
export const ARETE_LIVE_MS = 12 * 60_000;
/** A tick Arete hasn't acted on by now (it closed, or Todoist was down for it) is closed by Praxis instead. */
export const HANDOVER_WAIT_MS = 10 * 60_000;

const verAtLeast = (v: string, min: string) => {
  const a = v.split(".").map((x) => parseInt(x, 10) || 0), b = min.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return true;
};

/** Arete's habit for this task when Arete owns its ticks right now (running, recent enough, and it's one of its habits); else null. */
export function areteOwner(taskId: string, arete: AreteToday | null | undefined, now: number): AreteHabit | null {
  if (!arete || !verAtLeast(arete.appVersion, ARETE_TAKES_TICKS)) return null;
  const written = Date.parse(arete.writtenAt);
  if (!Number.isFinite(written) || now - written > ARETE_LIVE_MS) return null;
  return arete.habits.find((h) => h.taskIds.includes(taskId)) || null;
}

/** The combined app: how a tick is told to Arete's engine. A done tick whose tiny version was done counts as tiny. */
export const engineTickOf = (taskId: string, how: HabitTick["how"], tinyDone: string[] | undefined): "done" | "tiny" | "skip" =>
  how === "skip" ? "skip" : tinyDone?.includes(taskId) ? "tiny" : "done";

/** Adds a tick for today (one per task: a later tick replaces an earlier one). */
export const withTick = (ticks: HabitTick[] | undefined, tick: HabitTick): HabitTick[] => [...(ticks || []).filter((t) => t.taskId !== tick.taskId), tick];

/** A task handed to Arete today that Arete hasn't closed yet (it's still due today or earlier): kept out of Praxis's lists meanwhile. */
export function awaitingArete(task: Task, ticks: HabitTick[] | undefined, now: Date): boolean {
  if (!ticks?.some((t) => t.taskId === task.id)) return false;
  const d = parseDue(task.due);
  return !!d && sameDayOrBefore(d.d, now);
}
const sameDayOrBefore = (d: Date, now: Date) => { const end = new Date(now); end.setHours(23, 59, 59, 999); return +d <= +end; };

/** Ticks Arete hasn't acted on in time (it closed, or couldn't reach Todoist): Praxis checks these tasks and closes any still due. */
export function staleTicks(ticks: HabitTick[] | undefined, now: number): HabitTick[] {
  return (ticks || []).filter((t) => { const at = Date.parse(t.at); return Number.isFinite(at) && now - at >= HANDOVER_WAIT_MS; });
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

// ---------- 5.4: the start card for a block of one of Arete's habits ----------

/** What the start card shows from Arete: a line of chips, today's session, and the minimum that still counts. */
export interface AreteCard {
  chips: string[];
  today?: { label: string; head?: string; sub?: string; rows?: { name: string; target: string; last: string | null }[]; more?: number };
  minimum: string;
  syncs?: string;   // which app's workout answers the check-in (Hevy, Concept2, Garmin)
}

const STAGE: Record<string, string> = { starting: "Starting", building: "Building", sticking: "Sticking", formed: "Formed" };
const KIND: Record<string, string> = { lift: "Lifting", row: "Row", walk: "Walk", run: "Run", hike: "Hike", climb: "Climb", stretch: "Stretch", meditate: "Meditation", art: "Art", music: "Music", piano: "Piano" };
const SYNCS: Record<string, string> = { lift: "Hevy", row: "Concept2 or Garmin", walk: "Garmin", run: "Garmin", hike: "Garmin", climb: "Garmin" };
const DAY = 864e5;

/** "yesterday", "Thu" within the week, else "Nov 20". */
export function whenText(date: string, today: Date) {
  const d = new Date(`${date}T12:00:00`), t = new Date(today); t.setHours(12, 0, 0, 0);
  const days = Math.round((t.getTime() - d.getTime()) / DAY);
  if (days === 1) return "yesterday";
  if (days > 1 && days < 7) return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
const pace = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")} /500 m`;

/** The Hevy routine a task is: "Hevy routine: Upper A" in its description, else the name after the colon ("Lifting: Upper A"). */
export function routineFor(task: Pick<Task, "content" | "description">, arete: AreteToday | null | undefined): AreteRoutine | undefined {
  if (!arete?.routines.length) return undefined;
  const named = (task.description || "").match(/hevy routine:\s*([^\n]+)/i)?.[1] || plain(task.content).split(":").pop() || "";
  const key = named.trim().toLowerCase();
  return key ? arete.routines.find((r) => r.title.trim().toLowerCase() === key) : undefined;
}

export function startCard(task: Pick<Task, "id" | "content" | "description">, arete: AreteToday | null | undefined, now = new Date()): AreteCard | null {
  const h = areteHabitFor(task.id, arete);
  if (!h || !arete) return null;
  const chips: string[] = [];
  if (STAGE[h.stage]) chips.push(`Arete · ${STAGE[h.stage]} · strength ${Math.round(h.strength * 100)}%`);
  if (arete.program && arete.program.kind === h.kind) chips.push(`${arete.program.name} · week ${arete.program.week} of ${arete.program.weeks}`);
  const routine = h.kind === "lift" ? routineFor(task, arete) : undefined;
  if (routine?.goal) chips.push(routine.goal);
  let today: AreteCard["today"];
  if (routine?.exercises.length) {
    today = { label: "Today's targets in Hevy", rows: routine.exercises.slice(0, 4), ...(routine.exercises.length > 4 ? { more: routine.exercises.length - 4 } : {}) };
  } else {
    const l = h.last, kind = KIND[h.kind] || "Session";
    const sub = l ? `Last ${kind.toLowerCase()} ${whenText(l.date, now)}: ${[l.minutes ? `${l.minutes} min` : "", l.paceSecPer500 ? `at ${pace(l.paceSecPer500)}` : ""].filter(Boolean).join(" ") || l.title || "done"}` : undefined;
    today = { label: "Today in Arete", head: `${kind} · ${h.fullMinutes} minutes`, ...(sub ? { sub } : {}) };
  }
  return { chips: chips.slice(0, 3), today, minimum: h.minimum, ...(SYNCS[h.kind] ? { syncs: SYNCS[h.kind] } : {}) };
}

/** The card again, checked field by field (the desktop side runs this on whatever the window sent). */
export function cleanCard(v: unknown): AreteCard | undefined {
  const c = v as Record<string, unknown> | null | undefined;
  if (!c || !str(c.minimum)) return undefined;
  const cut = (x: unknown, n: number) => (str(x) && x.trim() ? x.trim().slice(0, n) : undefined);
  const t = c.today as Record<string, unknown> | undefined;
  const rows = t && Array.isArray(t.rows) ? t.rows.slice(0, 6).flatMap((r) => {
    const o = r as Record<string, unknown>;
    const name = cut(o?.name, 60), target = cut(o?.target, 40);
    return name && target ? [{ name, target, last: cut(o.last, 40) || null }] : [];
  }) : undefined;
  const label = t && cut(t.label, 40), head = t && cut(t.head, 80), sub = t && cut(t.sub, 120), more = t?.more;
  const today = label ? { label, ...(head ? { head } : {}), ...(sub ? { sub } : {}),
    ...(rows?.length ? { rows } : {}), ...(typeof more === "number" && more > 0 ? { more: Math.min(99, Math.round(more)) } : {}) } : undefined;
  const chips = (Array.isArray(c.chips) ? c.chips : []).slice(0, 10).map((x) => cut(x, 80)).filter((x): x is string => !!x).slice(0, 3);
  const syncs = c.syncs === "Hevy" || c.syncs === "Concept2" ? c.syncs : undefined;
  return { chips, ...(today ? { today } : {}), minimum: c.minimum.trim().slice(0, 160), ...(syncs ? { syncs } : {}) };
}
