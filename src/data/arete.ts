// Arete's side, in the window: asked of its engine inside Praxis's server (dayView, weekReview, trainingHistory) and read
// again when the engine's change counter moves; ticks, a sick day and a wanted sync are told to it (tickHabitTask in
// actions.ts, setSickDay in sick.ts, syncIfStale here). It answers the check-in for a habit block from the real workout
// (Hevy, Concept2 or Garmin) instead of asking you; if you answered first, the workout's real length replaces the
// length you gave once it syncs. With the engine off (PRAXIS_COMBINED=off), there is no Arete side.
import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { areteEngineState, areteOp, ENGINE_KEY, type AreteEngineState } from "./areteEngine";
import { ymd } from "../lib/dates";
import type { Config } from "../lib/types";
import { actualsOf, withActual, withWorkoutLength, type EndedBlock } from "../domain/actuals";
import { matchWorkouts, parseAreteToday, todaysBlocks, wantSync, type AreteToday, type HabitTick } from "../domain/arete";
import { answerBlock } from "./actuals";
import { updateConfigFresh } from "./actions";
import { queryClient } from "./queries";
import { useData } from "./useData";
import { parseAreteTraining, type AreteTraining } from "../domain/training";
import { writtenAtOf } from "../domain/bridgeQuiet";
import { useNow } from "../components/useNow";
import { sickTell } from "../domain/sick";

const AK = ["arete"] as const;

/** Arete's side from its engine: the three answers, read into the shape the window uses. */
async function fromEngine(today: string) {
  const [day, week, training] = await Promise.all([areteOp("dayView"), areteOp("weekReview"), areteOp("trainingHistory")]);
  const { ticks, ...rest } = day;
  const raw = { ...rest, training, ...(week ? { week } : {}) };
  // Ticks told to the engine that it hasn't closed in Todoist yet: their tasks stay out of the lists meanwhile.
  const waiting: HabitTick[] = ticks.map((t) => ({ taskId: t.taskId, how: t.how === "skip" ? "skip" : "done", at: t.at }));
  return { bridge: true, engine: true, arete: parseAreteToday(raw, today), training: parseAreteTraining(raw, today), writtenAt: writtenAtOf(raw), ticks: waiting };
}

/** Arete's side for today, from its engine, or nothing with the engine off. Refreshed every minute. */
export function useArete(enabled = true) {
  return useQuery({
    queryKey: AK, enabled, refetchInterval: 60_000, refetchIntervalInBackground: true, staleTime: 30_000,
    queryFn: async () => {
      const today = ymd(new Date());
      const state = await areteEngineState().catch(() => null);
      if (state) queryClient.setQueryData(ENGINE_KEY, state);
      if (state?.mode === "on") return fromEngine(today);
      return { bridge: false, engine: false, arete: parseAreteToday(null, today), training: parseAreteTraining(null, today), writtenAt: writtenAtOf(null), ticks: [] as HabitTick[] };
    },
  });
}
/** The same, outside React (for tiny versions). */
export const areteNow = (): AreteToday | null => queryClient.getQueryData<{ arete: AreteToday | null }>(AK)?.arete || null;
/** The last four weeks of sleep and training, outside React (for the planner's short-night capacity). */
export const areteTrainingNow = (): AreteTraining | null => queryClient.getQueryData<{ training: AreteTraining | null }>(AK)?.training || null;

export function useAreteBridge() {
  const { connected, today, config, cfg } = useData();
  const q = useArete(connected);
  const now = useNow();
  const arete = q.data?.arete || null, engine = !!q.data?.engine;
  const day = ymd(now), rec = config?.history?.[day];
  const minute = Math.floor(now.getTime() / 60_000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blocks = useMemo(() => todaysBlocks(today, rec, now), [today, rec, minute]);
  const answered = actualsOf(config, day);
  const want = wantSync(blocks, arete, answered, now.getTime());

  // Waiting on a workout asks the engine to sync (it honours that at most every three minutes), and
  // when its change counter moves (a sync finished, a change made anywhere) Arete's side is read again.
  useEffect(() => {
    if (engine && want) areteOp("syncIfStale").catch(() => undefined);
  }, [engine, want]);
  const counter = useQuery({
    queryKey: ENGINE_KEY, enabled: connected && engine, queryFn: areteEngineState,
    refetchInterval: 15_000, refetchIntervalInBackground: true,
  });
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const s: AreteEngineState | undefined = counter.data;
    if (!engine || !s) return;
    if (seen.current !== null && seen.current !== s.changes) void queryClient.invalidateQueries({ queryKey: AK });
    seen.current = s.changes;
  }, [engine, counter.data]);

  // A habit block that a real workout answers: recorded as done with the workout's length, no question asked.
  const busy = useRef(new Set<string>());
  useEffect(() => {
    if (!arete || !config) return;
    for (const m of matchWorkouts(blocks, arete, answered, now.getTime())) {
      if (busy.current.has(m.id)) continue;
      busy.current.add(m.id);
      const b = blocks.find((x) => x.id === m.id)!;
      const done = m.correct
        // You answered before the workout synced: keep your answer, with the workout's real length.
        ? updateConfigFresh((c: Config) => withWorkoutLength(c, day, b.id, m.minutes, m.why, m.src))
        : b.task
        // Still open in Todoist: Done ticks it off, as your answer would (Arete sees the workout is already logged).
        ? answerBlock(b as EndedBlock, "done", m.minutes, cfg, true, m.why)
        // Arete already ticked it off: just record how it went.
        : updateConfigFresh((c: Config) => withActual(c, day, { id: b.id, min: b.min }, "done", m.minutes, b.wp || 2, new Date(), m.why));
      done.catch(() => busy.current.delete(m.id));
    }
  }, [arete, blocks, answered, config, cfg, day, now]);

  // Praxis's day record owns the sick day and tells the engine (sick.ts). If the engine's mark ever says otherwise
  // (a tell that didn't arrive), tell it again, once per difference.
  const told = useRef("");
  useEffect(() => {
    if (!engine || !arete) return;
    const tell = sickTell(day, rec, arete.sick);
    if (!tell) { told.current = ""; return; }
    if (told.current === tell.key) return;
    told.current = tell.key;
    areteOp("setSickDay", tell.on).then(() => queryClient.invalidateQueries({ queryKey: AK })).catch(() => { told.current = ""; });
  }, [engine, arete, rec, day]);
}
