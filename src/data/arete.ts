// 5.3 The bridge to Arete, in the window: reads Arete's file every minute, writes Praxis's when the day changes, and answers
// the check-in for a habit block from the real workout (Hevy, Concept2 or Garmin, through Arete) instead of asking you. 5.8: if you
// answered first, the workout's real length replaces the length you gave once it syncs.
import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, closeTask } from "../lib/api";
import { ymd } from "../lib/dates";
import type { Config, Project, Task } from "../lib/types";
import { VERSION } from "../lib/version";
import { actualsOf, withActual, withWorkoutLength, type EndedBlock } from "../domain/actuals";
import { CONTEXTS, contextOf } from "../domain/contexts";
import { awaitingArete, matchWorkouts, parseAreteToday, praxisToday, staleTicks, todaysBlocks, wantSync, type AreteToday, type PraxisBlock } from "../domain/arete";
import { answerBlock } from "./actuals";
import { reconcileSoon, updateConfigFresh } from "./actions";
import { qk, queryClient } from "./queries";
import { useData } from "./useData";
import { parseAreteTraining } from "../domain/training";
import { writtenAtOf } from "../domain/bridgeQuiet";
import { useNow } from "../components/useNow";
import { sickFromArete, sickMark } from "../domain/sick";
import { followAreteSick } from "./sick";

const AK = ["arete"] as const;

/** Arete's file for today, or null (no Arete, or nothing written today). Refreshed every minute. */
export function useArete(enabled = true) {
  return useQuery({
    queryKey: AK, enabled, refetchInterval: 60_000, refetchIntervalInBackground: true, staleTime: 30_000,
    queryFn: async () => {
      const r = await api<{ bridge: boolean; arete: unknown }>("/api/arete");
      const today = ymd(new Date());
      // 5.14: the training history still counts from a file a day or two old, for the weekly planner.
      // 5.16: and when Arete last wrote, whatever day, so a quiet Arete is told apart from one that was never installed.
      return { bridge: r.bridge, arete: parseAreteToday(r.arete, today), training: parseAreteTraining(r.arete, today), writtenAt: writtenAtOf(r.arete) };
    },
  });
}
/** The same, outside React (for tiny versions). */
export const areteNow = (): AreteToday | null => queryClient.getQueryData<{ arete: AreteToday | null }>(AK)?.arete || null;

export function useAreteBridge() {
  const { connected, today, config, cfg } = useData();
  const q = useArete(connected);
  const now = useNow();
  const bridge = !!q.data?.bridge, arete = q.data?.arete || null;
  const day = ymd(now), rec = config?.history?.[day];
  const minute = Math.floor(now.getTime() / 60_000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blocks = useMemo(() => todaysBlocks(today, rec, now), [today, rec, minute]);
  const answered = actualsOf(config, day);

  // Praxis's file: written when something in it changes (the server skips writes that change nothing).
  const projects = queryClient.getQueryData<Project[]>(qk.projects);
  const want = wantSync(blocks, arete, answered, now.getTime());
  const payload = useMemo(() => {
    if (!bridge || !config) return null;
    const names = new Map((projects || []).map((p) => [p.id, p.name]));
    const out: PraxisBlock[] = blocks.map((b) => ({
      id: b.id, title: b.title, start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString(),
      ctx: b.task ? CONTEXTS[contextOf(b.task, names.get(b.task.project_id) || "")].name : "",
    }));
    return praxisToday({ appVersion: VERSION, date: day, energy: rec?.energy || null, blocks: out, tinyDone: rec?.tinyDone, wantSync: want, vault: config.vault?.path, habitTicks: rec?.habitTicks, sick: sickMark(rec) });
  }, [bridge, config, blocks, projects, day, rec, want]);
  const sent = useRef("");
  useEffect(() => {
    if (!payload) return;
    const key = JSON.stringify({ ...payload, writtenAt: "" });
    if (key === sent.current) return;
    sent.current = key;
    api("/api/arete", { method: "POST", body: payload }).catch(() => { sent.current = ""; });
  }, [payload]);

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
  useEffect(() => {
    const change = sickFromArete(rec, arete?.sick);
    if (!change) return;
    const key = `${change.on} ${change.at}`;
    if (followed.current === key) return;
    followed.current = key;
    followAreteSick(change.on, change.at).catch(() => { followed.current = ""; });
  }, [arete, rec]);

  // 5.13: a habit tick Arete hasn't acted on within 10 minutes (it was closed, or couldn't reach Todoist) is closed here
  // instead, once, so it's never lost. Arete logs it from Todoist's completions when it next runs, as before.
  const fellBack = useRef(new Set<string>());
  useEffect(() => {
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
  }, [rec?.habitTicks, minute]); // eslint-disable-line react-hooks/exhaustive-deps
}
