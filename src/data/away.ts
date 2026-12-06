// 6.4 Time away in the window: set a stay, change it, or come back early. The rules are in domain/away.ts. With Arete's
// engine on, Praxis owns the stay and tells the engine, which rests the chosen habits; if the engine ever says
// otherwise (a tell that didn't arrive), it is told again, once per difference.
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ymd } from "../lib/dates";
import type { Config, TimeAway } from "../lib/types";
import { awayToTell, endStay, withAway } from "../domain/away";
import { plannerCfg } from "../domain/planner";
import { updateConfigFresh } from "./actions";
import { queryClient } from "./queries";
import { useData } from "./useData";
import { areteOp, engineOn, useAreteEngine } from "./areteEngine";

/** Arete's settings as the engine has them (the same query + Log uses). */
export const ARETE_SETTINGS = ["areteSettings"] as const;

/** Sets the stay (or changes it). */
export async function setAway(next: TimeAway): Promise<void> {
  const today = ymd(new Date());
  await updateConfigFresh((c: Config) => ({ ...c, planner: { ...withAway(c.planner || {}, next, today) } as Config["planner"] }));
  await tell(next);
}

/** Back early, or the stay called off before it began: the days already away stay away. */
export async function endAway(): Promise<void> {
  const today = ymd(new Date());
  await updateConfigFresh((c: Config) => ({ ...c, planner: { ...endStay(c.planner || {}, today) } as Config["planner"] }));
  await tell(null);
}

async function tell(away: TimeAway | null) {
  if (!engineOn()) return;
  await areteOp("setAway", away);
  await queryClient.invalidateQueries({ queryKey: ARETE_SETTINGS });
}

/** Keeps the engine's stay the same as Praxis's (mounted once, in App). */
export function useAwayTell() {
  const on = useAreteEngine().mode === "on";
  const { config } = useData();
  const cfg = plannerCfg(config);
  const mine = cfg.away ?? null;
  // Only once time away has been used: until then there's nothing to keep the same, and no reason to wake the engine.
  const used = cfg.away !== undefined;
  const settings = useQuery({ queryKey: ARETE_SETTINGS, queryFn: () => areteOp("getSettings"), enabled: on && used, staleTime: 5 * 60_000 });
  const told = useRef("");
  useEffect(() => {
    if (!on || !used || !settings.data) return;
    const next = awayToTell(mine, settings.data.away);
    if (next === undefined) { told.current = ""; return; }
    const key = JSON.stringify(next);
    if (told.current === key) return;
    told.current = key;
    tell(next).catch(() => { told.current = ""; });
  }, [on, used, settings.data, mine]);
}
