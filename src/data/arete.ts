// 5.3 The bridge to Arete, in the window: reads Arete's file every minute, writes Praxis's when the day changes, and answers
// the check-in for a habit block from the real workout (Hevy, Concept2 or Garmin, through Arete) instead of asking you. 5.8: if you
// answered first, the workout's real length replaces the length you gave once it syncs.
// The combined app (switch "on"): no files. Arete's side is asked of its engine (dayView, weekReview, trainingHistory) and
// read again when the engine's change counter moves; ticks, a sick day and a wanted sync are told to it (tickHabitTask in
// actions.ts, setSickDay in sick.ts, syncIfStale here). Off and look-only, the files work exactly as before.
import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { areteEngineState, areteOp, ENGINE_KEY, type AreteEngineState } from "./areteEngine";
import { api, closeTask } from "../lib/api";
import { ymd } from "../lib/dates";
import type { Config, Project, Task } from "../lib/types";
import { VERSION } from "../lib/version";
import { actualsOf, withActual, withWorkoutLength, type EndedBlock } from "../domain/actuals";
import { CONTEXTS, contextOf } from "../domain/contexts";
import { awaitingArete, matchWorkouts, parseAreteToday, praxisToday, staleTicks, todaysBlocks, wantSync, type AreteToday, type HabitTick, type PraxisBlock } from "../domain/arete";
import { answerBlock } from "./actuals";
import { reconcileSoon, updateConfigFresh } from "./actions";
import { qk, queryClient } from "./queries";
import { useData } from "./useData";
import { parseAreteTraining } from "../domain/training";
import { writtenAtOf } from "../domain/bridgeQuiet";
import { useNow } from "../components/useNow";
import { sickFromArete, sickMark, sickToTell } from "../domain/sick";
import { followAreteSick } from "./sick";

const AK = ["arete"] as const;

/** Arete's side straight from its engine: the three answers, read the way the file is until the files go (step 9). */
async function fromEngine(today: string) {
  const [day, week, training] = await Promise.all([areteOp("dayView"), areteOp("weekReview"), areteOp("trainingHistory")]);
  const { ticks, ...rest } = day;
  const raw = { ...rest, training, ...(week ? { week } : {}) };
  // Ticks told to the engine that it hasn't closed in Todoist yet: their tasks stay out of the lists meanwhile.
  const waiting: HabitTick[] = ticks.map((t) => ({ taskId: t.taskId, how: t.how === "skip" ? "skip" : "done", at: t.at }));
  return { bridge: true, engine: true, arete: parseAreteToday(raw, today), training: parseAreteTraining(raw, today), writtenAt: writtenAtOf(raw), ticks: waiting };
}

/** Arete's side for today, or null (no Arete, or nothing written today): its file, or its engine when that's on. Refreshed every minute. */
export function useArete(enabled = true) {
  return useQuery({
    queryKey: AK, enabled, refetchInterval: 60_000, refetchIntervalInBackground: true, staleTime: 30_000,
    queryFn: async () => {
      const today = ymd(new Date());
      const state = await areteEngineState().catch(() => null);
      if (state) queryClient.setQueryData(ENGINE_KEY, state);
      if (state?.mode === "on") return fromEngine(today);
      const r = await api<{ bridge: boolean; arete: unknown }>("/api/arete");
      // 5.14: the training history still counts from a file a day or two old, for the weekly planner.
      // 5.16: and when Arete last wrote, whatever day, so a quiet Arete is told apart from one that was never installed.
      return { bridge: r.bridge, engine: false, arete: parseAreteToday(r.arete, today), training: parseAreteTraining(r.arete, today), writtenAt: writtenAtOf(r.arete), ticks: [] as HabitTick[] };
    },
  });
}
/** The same, outside React (for tiny versions). */
export const areteNow = (): AreteToday | null => queryClient.getQueryData<{ arete: AreteToday | null }>(AK)?.arete || null;

export function useAreteBridge() {
  const { connected, today, config, cfg } = useData();
  const q = useArete(connected);
  const now = useNow();
  const bridge = !!q.data?.bridge, arete = q.data?.arete || null, engine = !!q.data?.engine;
  const day = ymd(now), rec = config?.history?.[day];
  const minute = Math.floor(now.getTime() / 60_000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blocks = useMemo(() => todaysBlocks(today, rec, now), [today, rec, minute]);
  const answered = actualsOf(config, day);

  // Praxis's file: written when something in it changes (the server skips writes that change nothing).
  const projects = queryClient.getQueryData<Project[]>(qk.projects);
  const want = wantSync(blocks, arete, answered, now.getTime());
  const payload = useMemo(() => {
    if (!bridge || engine || !config) return null;
    const names = new Map((projects || []).map((p) => [p.id, p.name]));
    const out: PraxisBlock[] = blocks.map((b) => ({
      id: b.id, title: b.title, start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString(),
      ctx: b.task ? CONTEXTS[contextOf(b.task, names.get(b.task.project_id) || "")].name : "",
    }));
    return praxisToday({ appVersion: VERSION, date: day, energy: rec?.energy || null, blocks: out, tinyDone: rec?.tinyDone, wantSync: want, vault: config.vault?.path, habitTicks: rec?.habitTicks, sick: sickMark(rec) });
  }, [bridge, engine, config, blocks, projects, day, rec, want]);
  const sent = useRef("");
  useEffect(() => {
    if (!payload) return;
    const key = JSON.stringify({ ...payload, writtenAt: "" });
    if (key === sent.current) return;
    sent.current = key;
    api("/api/arete", { method: "POST", body: payload }).catch(() => { sent.current = ""; });
  }, [payload]);

  // The combined app: waiting on a workout asks the engine to sync (it honours that at most every three minutes), and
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

  // 5.18: a sick day taken (or taken back) in Arete after Praxis last changed it: follow it. Once per change.
  const followed = useRef("");
  // With the engine on, Praxis's day record owns the sick day and tells the engine (sick.ts). If the engine's mark ever
  // says otherwise (a tell that didn't arrive), tell it again, once per difference.
  const told = useRef("");
  useEffect(() => {
    if (!engine || !arete) return;
    const on = sickToTell(rec, arete.sick);
    if (on === null) { told.current = ""; return; }
    const key = `${day} ${on}`;
    if (told.current === key) return;
    told.current = key;
    areteOp("setSickDay", on).then(() => queryClient.invalidateQueries({ queryKey: AK })).catch(() => { told.current = ""; });
  }, [engine, arete, rec, day]);
  // Without it, a sick day taken in Arete is followed here.
  useEffect(() => {
    if (engine) return;
    const change = sickFromArete(rec, arete?.sick);
    if (!change) return;
    const key = `${change.on} ${change.at}`;
    if (followed.current === key) return;
    followed.current = key;
    followAreteSick(change.on, change.at).catch(() => { followed.current = ""; });
  }, [arete, rec, engine]);

  // 5.13: a habit tick Arete hasn't acted on within 10 minutes (it was closed, or couldn't reach Todoist) is closed here
  // instead, once, so it's never lost. Arete logs it from Todoist's completions when it next runs, as before.
  const fellBack = useRef(new Set<string>());
  // With the engine on, ticks are told to it and kept there until it closes them, so none goes stale here.
  useEffect(() => {
    if (engine) return;
    const ticks = staleTicks(rec?.habitTicks, now.getTime()).filter((t) => !fellBack.current.has(t.taskId));
    if (!ticks.length) return;
    for (const t of ticks) fellBack.current.add(t.taskId);
    void (async () => {
      let closed = 0;
      for (const t of ticks) {
        const task = await api<Task & { checked?: boolean }>(`/api/todoist/tasks/${encodeURIComponent(t.taskId)}`).catch(() => null);
        if (!task || task.checked || !awaitingArete(task, [t], new Date())) continue;
        try { await closeTask(t.taskId); closed++; } catch { fellBack.current.delete(t.taskId); }
      }
      if (closed) reconcileSoon(0);
    })();
  }, [rec?.habitTicks, minute, engine]); // eslint-disable-line react-hooks/exhaustive-deps
}
