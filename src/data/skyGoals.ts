// 6.7: your goals from Arete's engine (strength goals, the weight goal, the reading plan, habits still forming, sleep),
// for the Sky to draw beside your projects. Read again when the engine's change counter moves; nothing with the
// engine off.
import { useQuery } from "@tanstack/react-query";
import type { SkyGoal } from "../../arete/src/shared/skyGoals";
import { areteOp, useAreteEngine } from "./areteEngine";

const NONE: SkyGoal[] = [];

export function useSkyGoals(enabled = true): SkyGoal[] {
  const engine = useAreteEngine(enabled);
  const on = enabled && engine.mode === "on";
  const q = useQuery({
    queryKey: ["arete", "skyGoals", engine.changes], enabled: on, staleTime: 5 * 60_000, placeholderData: (prev) => prev,
    queryFn: () => areteOp("skyGoals"), retry: false,
  });
  return on ? q.data ?? NONE : NONE;
}
