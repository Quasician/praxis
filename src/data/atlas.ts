// The atlas's side of the window: what is kept in settings (atlas), read through the rules (domain/atlas.ts), and the
// proof that comes in from your workouts without typing (domain/atlasMeasures.ts).
import { useEffect, useMemo } from "react";
import { addProof, emptyAtlas, lookAt, readAtlas, unlocks, type Atlas, type AtlasLook, type Unlock } from "../domain/atlas";
import { STARTER_CHART } from "../domain/atlasCharts";
import { measuredProofs, type LiftDone, type RowDone } from "../domain/atlasMeasures";
import { ymd } from "../lib/dates";
import type { Config } from "../lib/types";
import { updateConfig } from "./actions";
import { areteOp } from "./areteEngine";
import { useData } from "./useData";

export const CHART = STARTER_CHART;
/** The island before one has been grown (the first look, for a moment). */
const FIRST_SEED = 1;

const two = (n: number) => String(n).padStart(2, "0");
/** Now, as the atlas keeps times: local, to the minute. */
export const atNow = (d = new Date()) => `${ymd(d)}T${two(d.getHours())}:${two(d.getMinutes())}`;
const kept = (c: Config | undefined): Atlas => readAtlas(CHART, c?.atlas, FIRST_SEED);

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
  return useMemo(() => lookAt(CHART, atlas, today), [atlas, today]);
}

/** Changes what is kept, and says what the change uncovered (nothing when it changed nothing). */
export async function changeAtlas(change: (a: Atlas) => Atlas, today = ymd(new Date())): Promise<Unlock[]> {
  let got: Unlock[] = [];
  await updateConfig((c) => {
    const before = kept(c), after = change(before);
    if (after === before) return c;
    got = unlocks(CHART, before, after, today);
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
  return changeAtlas((a) => proofs.reduce((acc, p) => (acc.proofs.some((x) => x.place === p.place && x.from) ? acc : addProof(CHART, acc, p)), a), today);
}
