// Proposing, adjusting and accepting the auto-planner's plan.
import { sendChange } from "../lib/api";
import { timedDue } from "../lib/tasks";
import type { Config, PlannedItem, Project, Task } from "../lib/types";
import { contextOf } from "../domain/contexts";
import { areteTiny } from "../domain/arete";
import { areteNow, areteTrainingNow } from "./arete";
import { buildPlan, plannerCfg, stillToPlan, type PlanItem } from "../domain/planner";
import { effectiveFill, learn, recordPlan } from "../domain/progress";
import { bands, capacity, recordDays, shortNightCapacity, span, weakHours } from "../domain/record";
import { willpower } from "../lib/tasks";
import { minOfDay, toMin, ymd } from "../lib/dates";
import { sickOn } from "../domain/sick";
import { unfitToMove } from "../domain/load";
import { fitTasks, restOfWeek } from "../domain/week";
import { addLeftovers } from "./spread";
import { plain } from "../lib/text";
import { placeQuiet, undoAction, updateConfig, updateConfigFresh } from "./actions";
import { triageItems } from "../domain/triage";
import { fetchCompleted, queryClient, qk, refreshTodoist } from "./queries";

import { reconcileSoon } from "./actions";
import { toast, useUi } from "../state/ui";
import { fetchAll } from "../lib/api";
import type { EventsResult } from "./queries";

function inputs() {
  const config = queryClient.getQueryData<Config>(qk.config) || {};
  const today = queryClient.getQueryData<Task[]>(qk.today) || [];
  const eventsData = queryClient.getQueriesData<EventsResult>({ queryKey: ["events"] }).map(([, d]) => d).find(Boolean);
  const memory = config.taskMemory || {};
  const cfg = plannerCfg(config);
  const completed = queryClient.getQueryData<Task[]>(qk.completed) || [];
  const fx = effectiveFill(cfg, config, completed);
  const energy = config.history?.[ymd(new Date())]?.energy || "full";
  const fill = energy === "low" ? Math.min(fx.fill, 40) : fx.fill;
  const why = energy === "low" ? "a low-energy day: light work and tiny versions" : energy === "slammed" ? "a slammed day: one small thing" : fx.why;
  // Tiny versions: Claude's, else a plain "5 minutes of …" for habits and Deep work.
  const tiny: Record<string, string> = {};
  for (const t of today) if (t.due?.is_recurring || willpower(t, cfg) === 3) tiny[t.id] = `Just 5 minutes: ${plain(t.content)}`;
  Object.assign(tiny, config.tiny || {});
  // An Arete habit's minimum wins: Arete owns it, and it logs the tiny version as that minimum.
  const arete = areteNow();
  for (const t of today) { const m = areteTiny(t.id, arete); if (m) tiny[t.id] = m; }
  // What the record says about a day like today.
  const active = queryClient.getQueryData<Task[]>(qk.active) || [];
  const record = recordDays(config, completed, active);
  const usual = capacity(record, cfg);
  // After a short night, when the record shows short nights cost you, commitments stop at what you finish on those days.
  const short = usual ? shortNightCapacity(record, areteTrainingNow()?.days ?? [], ymd(new Date())) : null;
  const cap = usual && short && short.min < usual.min ? { ...usual, min: short.min, days: short.days } : usual;
  const capacityWhy = cap !== usual && short ? `after a short night (${span(short.slept)} asleep)` : null;
  const weak = weakHours(bands(config, completed));
  const resting = new Set(Object.entries(config.sky?.cons || {}).filter(([, c]) => c.rest && !c.finished).map(([id]) => id));
  const projects = new Map((queryClient.getQueryData<Project[]>(qk.projects) || []).map((p) => [p.id, p.name]));
  return {
    contextOf: (t: Task) => contextOf(t, projects.get(t.project_id) || ""),
    windows: cfg.windows, projectOf: (t: Task) => projects.get(t.project_id) || "",   // 5.9
    cfg, today, fill, fillWhy: why, energy, tiny,
    capacityMin: cap?.min ?? null, capacityDays: cap?.days ?? 0, capacityWhy, weakFrom: weak?.from ?? null, resting,
    learned: learn(cfg, config.samples, completed),
    events: eventsData?.events || [],
    tray: new Set(triageItems(today, memory).map((x) => x.task.id)),
    slips: (id: string) => (memory[id] && memory[id].moves) || 0,
  };
}

/** Make sure we know about milestones (all open tasks) before planning; skip quietly if that fails. */
async function activeTasks(): Promise<Task[]> {
  const cached = queryClient.getQueryData<Task[]>(qk.active);
  const state = queryClient.getQueryState(qk.active);
  if (cached && state && Date.now() - state.dataUpdatedAt < 5 * 60_000) return cached;
  try {
    return await queryClient.fetchQuery({ queryKey: qk.active, queryFn: async () => (await fetchAll<Task>("/tasks")).filter((t) => !t.checked && !t.is_deleted) });
  } catch { return cached || []; }
}

/**
 * The first plan of the day, proposed by itself once a day (not on a sick day, nor late in the evening): with the morning
 * commit when that's on, else a toast. On a morning with a Catch up card, it waits for the card.
 */
export async function autoPlan() {
  const config = queryClient.getQueryData<Config>(qk.config);
  const cfg = plannerCfg(config), today = ymd(new Date());
  if (!config || !cfg.auto || cfg.lastAuto === today || sickOn(config, today)) return;   // 5.18: no plan on a sick day
  if (minOfDay(new Date()) > toMin(cfg.dayEnd) - 30) return;
  const plan = await computePlan();
  await updateConfig((c) => ({ ...c, planner: { ...(c.planner || {}), lastAuto: today } }));
  if (!plan.items.length) return;
  useUi.getState().setPlan({ ...plan, active: true });
  if (cfg.morningCommit) useUi.getState().openDialog("morning");
  else toast("Here's a plan for the rest of today. Accept it, adjust it, or discard it.");
}

export async function computePlan(reshuffle = false) {
  const ui = useUi.getState();
  const seed = reshuffle ? (ui.plan.seed || 7) * 31 + 17 : 0;
  await queryClient.ensureQueryData({ queryKey: qk.completed, queryFn: fetchCompleted }).catch(() => undefined); // for adaptive fill + learning
  const inp = inputs();
  const plan = buildPlan({ ...inp, active: await activeTasks(), seed });
  const learns = inp.cfg.learn && inp.energy === "full";
  return { ...plan, seed, fillWhy: inp.fillWhy, capacityMin: learns ? inp.capacityMin : null, capacityDays: inp.capacityDays, capacityWhy: learns ? inp.capacityWhy : null, weakFrom: learns ? inp.weakFrom : null, weakAll: !!plan.weakAll };
}

export async function proposePlan(reshuffle = false) {
  const ui = useUi.getState();
  ui.setView("day");
  const plan = await computePlan(reshuffle);
  if (!plan.items.length && !plan.unplaced.length) {
    useUi.getState().clearPlan();
    toast(plan.freeMin ? "Nothing left to plan today. Everything already has a time." : "No free time left in today's planning window.");
    return;
  }
  useUi.getState().setPlan({ ...plan, active: true });
}

/**
 * 6.15 "Plan my day" is the morning routine: before today's must-dos are picked (with the morning routine on) it opens
 * the morning panel, which plans the day; after that, or with it off, it proposes a plan on the timeline as before.
 */
export async function planDay() {
  const config = queryClient.getQueryData<Config>(qk.config);
  const cfg = plannerCfg(config), today = ymd(new Date());
  if (cfg.morningCommit && !config?.history?.[today]?.committedAt && !sickOn(config, today)) {
    useUi.getState().setView("day");
    useUi.getState().openDialog("morning");
    return;
  }
  await proposePlan();
}

export const discardPlan = () => useUi.getState().clearPlan();

/** Move/resize a proposed block, or (remove = true) take it out of the plan. */
export function adjustProposal(idx: number, target: { start: number; dur: number } | null, remove: boolean) {
  const { plan, setPlan } = useUi.getState();
  const items = plan.items.slice();
  const it = items[idx];
  if (!it) return;
  if (remove) {
    items.splice(idx, 1);
    setPlan({ items, unplaced: [it, ...plan.unplaced] });
  } else if (target) {
    items[idx] = { ...it, start: target.start, dur: target.dur };
    items.sort((a, b) => a.start - b.start);
    setPlan({ items });
  }
}

/**
 * A plan can sit open for a while, and the tasks in it can change elsewhere meanwhile. Just before saving, look again
 * and leave out a block whose task was finished or deleted, or moved past today (a repeating task ticked off on your phone
 * has moved to its next date: saving the block would pull that next one back to today). The rest carry the fresh task.
 * Couldn't look (offline)? Keep the plan as it is.
 */
export async function freshenPlan(): Promise<{ kept: PlanItem[]; dropped: PlanItem[] }> {
  const items = useUi.getState().plan.items.slice();
  if (!items.length) return { kept: [], dropped: [] };
  let fresh: Task[] | null = null;
  try { fresh = await fetchAll<Task>(`/tasks?ids=${encodeURIComponent(items.map((it) => it.task.id).join(","))}`); } catch { fresh = null; }
  const { kept, dropped } = stillToPlan(items, fresh, new Date());
  if (dropped.length) useUi.getState().setPlan({ items: kept });
  return { kept, dropped };
}

interface PlanUndo { change: string; record: () => void }
/** An undone plan leaves the day's record too, or its tasks would count as planned and not done. What was planned before stays. */
export function unplan(day: string, before: PlannedItem[], ids: string[]) {
  updateConfig((c) => {
    const r = c.history?.[day];
    if (!r) return c;
    const old = new Map(before.map((p) => [p.id, p])), mine = new Set(ids);
    return { ...c, history: { ...c.history, [day]: { ...r, planned: r.planned.flatMap((p) => (!mine.has(p.id) ? [p] : old.has(p.id) ? [old.get(p.id)!] : [])) } } };
  }).catch(() => undefined);
}

/** Saves the plan's times to Todoist and remembers what was planned (and committed) today. Returns what was saved. */
export async function acceptPlan(opts: { committed?: boolean } = {}): Promise<PlanItem[]> {
  const { kept: items, dropped } = await freshenPlan();
  if (dropped.length) {
    toast(`Left out ${dropped.length === 1 ? `“${plain(dropped[0].task.content).slice(0, 50)}”` : `${dropped.length} blocks`}: done or moved in Todoist since the plan was made.`);
    refreshTodoist();
  }
  if (!items.length) { discardPlan(); return []; }
  const cfg = plannerCfg(queryClient.getQueryData<Config>(qk.config));
  const day = ymd(new Date());
  const before = queryClient.getQueryData<Config>(qk.config)?.history?.[day]?.planned || [];
  updateConfig((c) => ({
    ...c,
    history: recordPlan(c.history, day, items.map((it) => ({
      id: it.task.id, content: it.task.content, wp: willpower(it.task, cfg), project: it.task.project_id, committed: !!it.committed, ...(it.star ? { star: true } : {}), ...(it.tiny ? { tiny: it.tiny } : {}), min: it.dur, start: it.start,
    })), opts.committed),
  })).catch(() => undefined);
  const unfit = useUi.getState().plan.unplaced.filter((c) => !c.setAside).map((c) => c.task).filter((t) => !items.some((it) => it.task.id === t.id));
  const moves = items.map((it) => ({ id: it.task.id, due: timedDue(it.task, new Date(), it.start), duration: { amount: it.dur, unit: "minute" as const } }));
  let lead = "", undoPlan: PlanUndo | null = null;
  try {
    const { id: change, rejected, gone } = await sendChange("plan", moves);
    const saved = moves.length - rejected.length - gone.length;
    discardPlan();
    undoPlan = saved ? { change, record: () => { if (!opts.committed) unplan(day, before, items.map((it) => it.task.id)); } } : null;
    const action = undoPlan ? { label: "Undo", run: () => { undoAction(change).run(); undoPlan?.record(); } } : undefined;
    toast(rejected.length
      ? `Planned ${saved} of ${moves.length}. Todoist rejected ${rejected.length}.`
      : `Planned ${saved} block${saved === 1 ? "" : "s"}. Your phone will remind you as each one starts.`, action);
    if (!rejected.length) lead = `Planned ${saved} block${saved === 1 ? "" : "s"}. `;
  } catch (e) {
    toast(`Couldn't save the plan: ${(e as Error).message}`);
    return [];
  }
  const moved = await moveUnfit(unfit, lead, undoPlan).catch(() => 0);
  if (!moved) reconcileSoon(0);
  return items;
}

/**
 * What was due today but didn't fit in the plan moves to a day with room, instead of sitting on today with no
 * time (and never showing on the timeline). Daily repeats, p1s, deadlines today and bills stay (domain/load.ts). Looks again
 * first, so a task finished or moved elsewhere meanwhile is left alone. Off in the planner settings, or on a slammed day
 * (the morning commit asks about the rest itself). Moving one counts as a slip, so a task that keeps not fitting reaches
 * triage instead of bouncing along forever.
 * Only to a day this week that really has room. What fits nowhere this week stays on today and waits for you in the
 * leftovers card (take it today, or next week).
 */
async function moveUnfit(unfit: Task[], lead: string, undoPlan: PlanUndo | null): Promise<number> {
  const config = queryClient.getQueryData<Config>(qk.config) || {};
  const cfg = plannerCfg(config);
  const energy = config.history?.[ymd(new Date())]?.energy || "full";
  if (cfg.moveUnfit === false || energy === "slammed") return 0;
  let move = unfitToMove(unfit);
  if (!move.length) return 0;
  try {
    const fresh = await fetchAll<Task>(`/tasks?ids=${encodeURIComponent(move.map((t) => t.id).join(","))}`);
    move = stillToPlan(move.map((task) => ({ task })), fresh, new Date()).kept.map((x) => x.task);
    move = unfitToMove(move);
  } catch { return 0; }   // offline: leave them on today
  if (!move.length) return 0;
  const { placed, homeless } = fitTasks(cfg, move, restOfWeek(), await activeTasks(), inputs().events);
  let change: string;
  try { change = await placeQuiet("plan", placed); }
  catch (e) { toast(`${lead}Couldn't move what didn't fit: ${(e as Error).message}`); return 0; }
  const day = ymd(new Date());
  if (homeless.length) await updateConfigFresh((c) => addLeftovers(c, day, homeless.map((t) => t.id))).catch(() => undefined);
  const parts = [placed.length ? `${placed.length} that didn't fit moved to days with room` : "", homeless.length ? `${homeless.length} with no room this week wait for you` : ""].filter(Boolean);
  toast(`${lead}${parts.join("; ")}.`, placed.length || undoPlan ? { label: "Undo", run: () => { undoAction(...(undoPlan ? [undoPlan.change] : []), ...(placed.length ? [change] : [])).run(); undoPlan?.record(); } } : undefined);
  return move.length;
}
