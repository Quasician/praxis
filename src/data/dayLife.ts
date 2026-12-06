// 6.7 The rest of your day for "Your day": today's meals (eaten and planned), sessions, last night and the bedtime goal,
// asked of Arete's engine and read again when its change counter moves. Nothing with the engine off.
import { useQuery } from "@tanstack/react-query";
import { areteOp, useAreteEngine } from "./areteEngine";
import { dayLife, type DayLife } from "../domain/dayLife";

const none: DayLife = { items: [], untimed: [] };

async function read(day: string): Promise<DayLife> {
  // Each answer on its own: the menu needs Todoist, the night needs Garmin; one missing leaves the rest.
  const soft = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
  const [meals, planned, sessions, nights, settings] = await Promise.all([
    soft(areteOp("listMeals", day), []),
    soft(areteOp("plannedMeals", day), []),
    soft(areteOp("listActivities", day, day), []),
    soft(areteOp("listNights", day, day), []),
    soft(areteOp("getSettings"), null),
  ]);
  const night = nights.find((n) => n.date === day) ?? null;
  return dayLife({
    meals, planned, sessions,
    night: night ? { minutes: night.minutes, start: night.start ?? null, end: night.end ?? null } : null,
    bedtime: settings?.bedtimeGoal ?? null,
  }, day);
}

/** Today's sleep, meals, workouts and bedtime, placed for the strip. */
export function useDayLife(day: string): DayLife {
  const engine = useAreteEngine();
  const on = engine.mode === "on";
  const q = useQuery({
    queryKey: ["dayLife", day, engine.changes], queryFn: () => read(day), enabled: on,
    staleTime: 60_000, refetchInterval: 5 * 60_000, placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === day ? prev : undefined),
  });
  return (on && q.data) || none;
}
