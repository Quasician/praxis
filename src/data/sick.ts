// 5.18 Sick days in the window: take one (the plan is cleared, today's one-off tasks move to the coming days, Arete hears of
// it through the bridge file), take it back, or follow one taken in Arete. The rules are in domain/sick.ts.
import { addDays, startOfToday, ymd } from "../lib/dates";
import { plain } from "../lib/text";
import type { Config, Task } from "../lib/types";
import { plannerCfg } from "../domain/planner";
import { spreadTasks } from "../domain/week";
import { sickMoves, withSick } from "../domain/sick";
import { placeQuiet, restoreDues, updateConfigFresh, errMsg } from "./actions";
import { unstarToday } from "./habits";
import { queryClient, qk, type EventsResult } from "./queries";
import { toast, useUi } from "../state/ui";
import { areteOp, engineOn } from "./areteEngine";

const cfgNow = () => queryClient.getQueryData<Config>(qk.config);

/** Today's one-off tasks that a sick day would move (what the button and the chip count). */
export const sickToMove = (today: Task[]) => sickMoves(today, startOfToday());

/** Moves today's one-off tasks over the next six days, with an undo in the toast. Returns how many moved. */
export async function moveForSickDay(today: Task[], lead = "Sick day. "): Promise<number> {
  const tasks = sickToMove(today);
  if (!tasks.length) return 0;
  const days = Array.from({ length: 6 }, (_, i) => addDays(startOfToday(), i + 1));
  const active = queryClient.getQueryData<Task[]>(qk.active) || [];
  const events = queryClient.getQueriesData<EventsResult>({ queryKey: ["events"] }).flatMap(([, d]) => d?.events || []);
  const pairs = spreadTasks(plannerCfg(cfgNow()), tasks, days, active, events);
  const olds = pairs.map(([t]) => ({ id: t.id, due: t.due }));
  await placeQuiet(pairs);
  const one = pairs.length === 1 && pairs[0] ? `“${plain(pairs[0][0].content).slice(0, 50)}”` : `${pairs.length} tasks`;
  toast(`${lead}Moved ${one} to the coming days. Rest.`, {
    label: "Put them back",
    run: () => { restoreDues(olds).catch((e) => toast(errMsg(e))); },
  });
  return pairs.length;
}

/** Take today as a sick day: clear the plan, move today's one-off tasks, put "the one" back to its priority. */
export async function takeSickDay(today: Task[]) {
  const day = ymd(new Date());
  useUi.getState().closeDialog("morning");
  useUi.getState().clearPlan();
  await updateConfigFresh((c) => withSick(c, day, true, new Date().toISOString()));
  tellAreteSick(true);
  await unstarToday().catch(() => undefined);
  try {
    if (!(await moveForSickDay(today))) toast("Sick day. Nothing else is due today. Rest.");
  } catch (e) { toast(`Sick day taken, but the tasks couldn't move: ${errMsg(e)}`); }
}

/** Not sick after all: the plan it cleared comes back (moved tasks stay where they went). */
export async function endSickDay() {
  const day = ymd(new Date());
  await updateConfigFresh((c) => withSick(c, day, false, new Date().toISOString()));
  tellAreteSick(false);
  toast("Not sick after all. Your plan for today is back.");
}

/**
 * The combined app: Praxis's day record owns the sick day, and Arete's engine is told (it sets today's habits aside and
 * skips their tasks). Without the engine, Arete hears of it through the bridge file as before.
 */
function tellAreteSick(on: boolean) {
  if (!engineOn()) return;
  areteOp("setSickDay", on)
    .then(() => queryClient.invalidateQueries({ queryKey: ["arete"] }))
    .catch(() => toast("Arete didn't hear of the sick day. Take it again to retry."));
}

/** Arete took (or took back) today's sick day: follow it, with Arete's time, but leave the tasks for you to move. */
export async function followAreteSick(on: boolean, at: string) {
  const day = ymd(new Date());
  if (on) { useUi.getState().closeDialog("morning"); useUi.getState().clearPlan(); }
  await updateConfigFresh((c) => withSick(c, day, on, at));
  toast(on ? "Sick day, from Arete. Today's plan is cleared." : "Arete says you're not sick after all. Your plan for today is back.");
}
