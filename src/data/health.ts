// 5.5 The connections panel's data: Todoist, calendars, the wallpaper and its weather, Claude, Arete and what Arete syncs.
import { connections, worst, type Row } from "../domain/health";
import { useArete } from "./arete";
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
