// 5.9 A day that's too busy spreads itself. Over the day's limit (domain/load.ts), Praxis moves the extras to days this
// week with real room, by itself, and leaves a note with an undo. What fits nowhere this week waits for you in the same
// card: take it today, or punt it to next week (to the day there with the most room).
// Plans do the same with what didn't fit (planActions.moveUnfit): days with room this week, the rest to you.
import { queryClient, qk } from "./queries";
import { placeQuiet, reconcileSoon, restoreDues, takeBack, undoAction, updateConfigFresh } from "./actions";
import { undoNote } from "../domain/changes";
import { fitTasks, restOfWeek, weekAfter, dayLabel } from "../domain/week";
import { plannerCfg } from "../domain/planner";
import { parseDue, ymd } from "../lib/dates";
import { plain } from "../lib/text";
import { toast } from "../state/ui";
import { recordUse } from "../domain/usage";
import type { CalEvent, Config, DayRecord, Task } from "../lib/types";

const rec = (c: Config, day: string): DayRecord => c.history?.[day] || { planned: [] };
const put = (c: Config, day: string, r: DayRecord): Config => ({ ...c, history: { ...c.history, [day]: r } });

/** Add tasks to today's leftovers (no room this week), unless you already decided about them today. */
export function addLeftovers(c: Config, day: string, ids: string[]): Config {
  const r = rec(c, day), have = new Set(r.leftovers || []);
  const fresh = ids.filter((id) => !have.has(id) && !r.decided?.[id]);
  return fresh.length ? put(c, day, { ...r, leftovers: [...(r.leftovers || []), ...fresh] }) : c;
}

/**
 * Over the limit: claim the day (so the main window and the Now pop-out never both do it), move what fits this week, and
 * note the rest. Returns false when it was already done today or there was nothing to move.
 */
export async function autoSpread(move: Task[], active: Task[], events: CalEvent[]): Promise<boolean> {
  const day = ymd(new Date());
  let claimed = false;
  await updateConfigFresh((c) => {
    const r = rec(c, day);
    if (r.overload) return c;
    claimed = true;
    return put(c, day, { ...r, overload: "auto" });
  });
  if (!claimed || !move.length) return false;
  const cfg = plannerCfg(queryClient.getQueryData<Config>(qk.config));
  // A task you gave a time today was put there on purpose: Praxis doesn't move it by itself, it asks (with the leftovers).
  const timed = move.filter((t) => parseDue(t.due)?.hasTime);
  const { placed, homeless: none } = fitTasks(cfg, move.filter((t) => !timed.includes(t)), restOfWeek(), active, events);
  const homeless = [...none, ...timed];
  let change: string;
  try { change = await placeQuiet("spread", placed); }
  catch (e) { toast(`Couldn't spread today out: ${(e as Error).message}`); return false; }
  await updateConfigFresh((c) => {
    const r = rec(c, day);
    const next = put(c, day, { ...r, spread: { moved: placed.map(([t, to]) => ({ id: t.id, content: t.content, to, due: t.due })), ...(placed.length ? { change } : {}) } });
    return { ...addLeftovers(next, day, homeless.map((t) => t.id)), usage: recordUse(c.usage, "ask:overload", day) || c.usage };
  });
  return true;
}

/** Put back what the auto-spread moved. */
export async function undoSpread(say: (msg: string) => void = toast) {
  const day = ymd(new Date());
  const note = queryClient.getQueryData<Config>(qk.config)?.history?.[day]?.spread;
  if (!note || note.undone) return;
  let said: string | null = null;
  try { if (note.change) { said = undoNote(await takeBack(note.change)); reconcileSoon(0); } else await restoreDues(note.moved); }
  catch (e) { say(`Couldn't undo: ${(e as Error).message}`); return; }
  await updateConfigFresh((c) => { const r = rec(c, day); return put(c, day, { ...r, spread: r.spread && { ...r.spread, undone: true, seen: true } }); });
  say(said ?? `Put ${note.moved.length === 1 ? "it" : `all ${note.moved.length}`} back on today.`);
}

export const seeSpread = () => { const day = ymd(new Date()); return updateConfigFresh((c) => { const r = rec(c, day); return r.spread ? put(c, day, { ...r, spread: { ...r.spread, seen: true } }) : c; }); };

/** Where "next week" would put each of these: the day next week with the most room (a full week still gets them). */
export function nextWeekFor(tasks: Task[], active: Task[], events: CalEvent[]): Map<string, string> {
  const cfg = plannerCfg(queryClient.getQueryData<Config>(qk.config));
  return new Map(fitTasks(cfg, tasks, weekAfter(), active, events, true).placed.map(([t, d]) => [t.id, d]));
}

/** Your call for leftovers: keep them on today, or move them to next week. */
export async function decideLeftovers(tasks: Task[], choice: "today" | "next", active: Task[], events: CalEvent[]) {
  if (!tasks.length) return;
  const day = ymd(new Date());
  if (choice === "next") {
    const where = nextWeekFor(tasks, active, events);
    const pairs = tasks.map((t) => [t, where.get(t.id)!] as [Task, string]).filter(([, d]) => d);
    let change: string;
    try { change = await placeQuiet("move", pairs); }
    catch (e) { toast(`Couldn't move ${tasks.length === 1 ? "it" : "them"}: ${(e as Error).message}`); return; }
    toast(pairs.length === 1 ? `“${plain(pairs[0][0].content).slice(0, 50)}” moved to ${dayLabel(pairs[0][1])}.` : `Moved ${pairs.length} to next week.`,
      { label: "Undo", run: () => { undoAction(change).run(); void undecide(tasks.map((t) => t.id)); } });
  }
  await updateConfigFresh((c) => {
    const r = rec(c, day);
    return put(c, day, { ...r, decided: { ...(r.decided || {}), ...Object.fromEntries(tasks.map((t) => [t.id, choice])) } });
  });
}
const undecide = (ids: string[]) => { const day = ymd(new Date()); return updateConfigFresh((c) => {
  const r = rec(c, day), decided = { ...(r.decided || {}) };
  ids.forEach((id) => delete decided[id]);
  return put(c, day, { ...r, decided });
}); };
