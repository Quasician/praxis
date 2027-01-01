// The atlas's side of the window: what is kept in settings (atlas), read through the rules (domain/atlas.ts), and the
// proof that comes in from your workouts without typing (domain/atlasMeasures.ts).
import { useEffect, useMemo } from "react";
import { addProof, charted, emptyAtlas, lookAt, placeOfTask, projectFor, readAtlas, setTonight, setTonightTask, SITTING_MIN, taskName, unlocks,
  type Atlas, type AtlasLook, type Chart, type Hobby, type Place, type Redrawn, type Unlock } from "../domain/atlas";
import { STARTER_CHART } from "../domain/atlasCharts";
import { measuredProofs, type LiftDone, type RowDone } from "../domain/atlasMeasures";
import { ABOUT_MAX, fitRedrawn, outlineOf, redraw, unredraw } from "../domain/atlasRedraw";
import { api, sendChange, uuid } from "../lib/api";
import { ymd } from "../lib/dates";
import type { Config } from "../lib/types";
import { reconcileSoon, undoAction, updateConfig } from "./actions";
import { qk, queryClient } from "./queries";
import { toast, useUi } from "../state/ui";
import { areteOp } from "./areteEngine";
import { useData } from "./useData";

/** The breakdown every hobby starts on. */
const BASE = STARTER_CHART;
/** The chart as it stands for you: the starting one under the names your redrawn hobbies were given. */
const chartOf = (a: Atlas): Chart => charted(BASE, a.charts);
/** The island before one has been grown (the first look, for a moment). */
const FIRST_SEED = 1;

const two = (n: number) => String(n).padStart(2, "0");
/** Now, as the atlas keeps times: local, to the minute. */
export const atNow = (d = new Date()) => `${ymd(d)}T${two(d.getHours())}:${two(d.getMinutes())}`;
const kept = (c: Config | undefined): Atlas => readAtlas(BASE, c?.atlas, FIRST_SEED);

/** The map as it stands today. The island is grown once, the first time the atlas opens, and never reshuffled. */
export function useAtlas(today: string): AtlasLook {
  const { config } = useData();
  const grown = typeof (config?.atlas as { seed?: unknown } | undefined)?.seed === "number";
  useEffect(() => {
    if (!config || grown) return;
    const seed = 1 + Math.floor(Math.random() * 9998);
    updateConfig((c) => (c.atlas ? c : { ...c, atlas: emptyAtlas(seed) })).catch(() => undefined);
  }, [config, grown]);
  const atlas = useMemo(() => kept(config), [config]);
  return useMemo(() => lookAt(chartOf(atlas), atlas, today), [atlas, today]);
}

/** Changes what is kept, and says what the change uncovered (nothing when it changed nothing). */
export async function changeAtlas(change: (a: Atlas) => Atlas, today = ymd(new Date())): Promise<Unlock[]> {
  let got: Unlock[] = [];
  await updateConfig((c) => {
    const before = kept(c), after = change(before);
    if (after === before) return c;
    got = unlocks(chartOf(after), before, after, today);
    return { ...c, atlas: after };
  });
  return got;
}

/** Reads your rows, lifts and weigh-ins and hangs whatever proof they hold that isn't on the map yet. Quiet when there
 *  is nothing to read. Returns what it uncovered. */
export async function takeMeasuredProof(today = ymd(new Date())): Promise<Unlock[]> {
  const [activities, weighIns] = await Promise.all([areteOp("listActivities", "2000-01-01", today), areteOp("listWeights", "2000-01-01", today)]);
  const rows: RowDone[] = activities.filter((a) => a.kind === "row").map((a) => ({ date: a.date, distanceM: a.distanceM, durationSec: a.durationSec, strokeRate: a.detail.strokeRate }));
  const lifts: LiftDone[] = activities.filter((a) => a.kind === "lift").flatMap((a) => (a.detail.lifts ?? []).map((l) => ({ date: a.date, name: l.name, topKg: l.topWeightKg })));
  const proofs = measuredProofs({ rows, lifts, weights: weighIns.map((w) => ({ date: w.date, kg: w.kg })) });
  if (!proofs.length) return [];
  // Easiest first, so proof at one place can chart the way for the next.
  return changeAtlas((a) => proofs.reduce((acc, p) => (acc.proofs.some((x) => x.place === p.place && x.from) ? acc : addProof(chartOf(acc), acc, p)), a), today);
}

/** Asks Claude to redraw a hobby's places from what you say about it. Nothing is kept yet: the answer comes back fitted
 *  to the hobby (places that are yours keep their names), to look over first. */
export async function askChart(look: AtlasLook, h: Hobby, about: string): Promise<Redrawn> {
  const answer = await api<unknown>("/api/claude/chart", { method: "POST", body: { ...outlineOf(look.chart, look.atlas, h), about: about.slice(0, ABOUT_MAX) } });
  const fitted = fitRedrawn(look.chart, look.atlas, h, answer);
  if (!fitted) throw new Error("Claude’s places didn’t fit this hobby. Ask again, with a little more about where you are.");
  return fitted;
}
/** Keeps a redrawn hobby as the map from now on. */
export const keepChart = (hobby: string, r: Redrawn) => changeAtlas((a) => redraw(BASE, a, hobby, r));
/** Back to the starting places for a hobby; places that are yours keep their names. */
export const startChartOver = (hobby: string) => changeAtlas((a) => unredraw(BASE, a, hobby));
/** The hobby as it would stand with a redrawn chart, everything in view: for looking it over before keeping it. */
export function previewChart(look: AtlasLook, hobby: string, r: Redrawn): AtlasLook {
  const a = redraw(BASE, look.atlas, hobby, r);
  return lookAt(chartOf(a), a, look.today);
}

/** Makes a place today's, and puts it on today's list as a task with half an hour, so the day's plan gives it time. The
 *  task goes through the one path for task changes, so Undo takes it back. Returns false when Todoist didn't take it
 *  (the place is still today's). */
export async function addPlaceToToday(look: AtlasLook, place: Place, projects: readonly { id: string; name: string }[]): Promise<boolean> {
  const today = look.today, key = uuid(), project = projectFor(place.hobby, projects);
  const lit = (task?: string) => changeAtlas((a) => { const t = setTonight(chartOf(a), a, place.id, today); return task ? setTonightTask(t, place.id, today, task) : t; }, today);
  let r: Awaited<ReturnType<typeof sendChange>>;
  try {
    r = await sendChange("add", { adds: [{ key, content: taskName(place), due: { date: today }, duration: { amount: SITTING_MIN, unit: "minute" }, ...(project ? { project_id: project } : {}) }] });
  } catch { await lit(); return false; }
  if (r.rejected.includes(key)) { await lit(); return false; }
  await lit(r.ids[key]);
  toast(r.waiting ? "Todoist is down right now, so it's saved here and will be added when it's back." : `“${place.name}” is on today’s list`, undoAction(r.id));
  reconcileSoon(0);
  return true;
}

/** A task was finished: when it was today's place, the atlas opens at that place, to hang what came of it. */
export function askForProof(taskId: string, today = ymd(new Date())): void {
  const a = kept(queryClient.getQueryData<Config>(qk.config)), place = placeOfTask(chartOf(a), a, taskId, today);
  if (place) useUi.getState().openAtlasAt(place.id);
}
