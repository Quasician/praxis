// 5.6 The connections panel's data: Todoist, calendars, the wallpaper and its weather, Claude, Arete and what Arete syncs.
import { connections, syncSaid, worst, type Row } from "../domain/health";
import { useArete } from "./arete";
import { areteOp, engineOn } from "./areteEngine";
import { qk, queryClient } from "./queries";
import { useData } from "./useData";
import { useNow } from "../components/useNow";

export function useConnections(): { rows: Row[]; worst: ReturnType<typeof worst> } {
  const { status, connected, todayQ, eventsQ, config } = useData();
  const arete = useArete(connected);
  const now = useNow();
  const err = todayQ.error as Error | null;
  const rows = connections({
    now: now.getTime(),
    todoist: { connected, error: err ? `Couldn't load today's tasks: ${err.message}` : null, at: todayQ.dataUpdatedAt || undefined },
    calendars: eventsQ.data ? { calendars: eventsQ.data.calendars, errors: eventsQ.data.errors } : null,
    wallpaper: (config?.wallpaper as Parameters<typeof connections>[0]["wallpaper"]) || null,
    claude: status.data?.claude,
    arete: arete.data || null,
  });
  return { rows, worst: worst(rows) };
}

/**
 * 6.2 Sync now (the button in Connections): Todoist, the calendars and, once Arete lives in Praxis, Arete's syncs
 * (Withings, Garmin, Hevy, Concept2 and its habits), all at once instead of waiting for their timers. Says what happened.
 */
export async function syncEverything(): Promise<string> {
  const arete = engineOn()
    ? areteOp("syncNow").then((r) => ({ said: syncSaid(r?.results ?? {}) }), (e: unknown) => ({ said: `The other syncs didn't run: ${e instanceof Error ? e.message : String(e)}` }))
    : Promise.resolve({ said: syncSaid(null) });
  const [{ said }] = await Promise.all([arete, ...[qk.today, qk.inbox, qk.status, ["events"]].map((queryKey) => queryClient.refetchQueries({ queryKey }))]);
  await queryClient.invalidateQueries({ queryKey: ["arete"] });
  return said;
}
