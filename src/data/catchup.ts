// Catching up after falling behind (it replaced self-healing days and missed routines moving by themselves).
// The first time Praxis opens each day, whatever was left on past days is sorted by one rule (domain/catchup.ts): a repeat
// that comes round often is recorded missed and waits for its next turn, training too (never doubled up), a rare repeat
// stays on today, and one-off tasks go to days with room this week. One Catch up card says what happened, with one undo.
// One-offs move only once you've said yes (asked once, on the card, the first time); repeats always catch up.
import { undoNote } from "../domain/changes";
import { changeOrThrow, uuid } from "../lib/api";
import { addDays, parseDue, sameDay, startOfToday, ymd } from "../lib/dates";
import type { CalEvent, CatchUpNote, Config, DayRecord, Due, Task } from "../lib/types";
import { dueBack } from "../lib/tasks";
import { catchUpMoves, catchUpPlan } from "../domain/catchup";
import { plannerCfg } from "../domain/planner";
import { fitTasks } from "../domain/week";
import { patchTask, reconcileSoon, takeBack, updateConfigFresh } from "./actions";
import { addLeftovers } from "./spread";
import { AWAY_DAYS, daysAway, overdueNow } from "./habits";
import { queryClient, qk, type EventsResult } from "./queries";
import { toast } from "../state/ui";

type Moved = CatchUpNote["moved"][number];
const rec = (c: Config, day: string): DayRecord => c.history?.[day] || { planned: [] };
const put = (c: Config, day: string, r: DayRecord): Config => ({ ...c, history: { ...c.history, [day]: r } });
const onToday = (due: Due | null) => { const d = parseDue(due); return !!d && (sameDay(d.d, new Date()) || d.d < startOfToday()); };
const selfHeal = (c: Config | undefined) => (c?.planner as { selfHeal?: boolean } | undefined)?.selfHeal;
const caughtUpOn = (c: Config | undefined) => (c?.planner as { healedOn?: string } | undefined)?.healedOn;

/** Tasks left on past days that catching up would sort, or none: already done today, or back from days away (that's the fresh start's). */
export function catchUpDue(config: Config | undefined, today: Task[], now = new Date()): Task[] {
  if (!config || caughtUpOn(config) === ymd(now) || daysAway(config) >= AWAY_DAYS) return [];
  const p = catchUpPlan(overdueNow(today), now);
  return [...p.wait.map((w) => w.task), ...p.today, ...p.oneOff];
}

/** The card is waiting: today's catch-up moved something, or asks about the one-offs, and you haven't said OK. */
export function catchUpNoteDue(config: Config | undefined, now = new Date()): boolean {
  const n = config?.history?.[ymd(now)]?.catchUp;
  return !!n && !n.seen && (n.moved.length > 0 || !!n.ask?.length);
}

/** Shows the new dues in the lists on screen at once (a task no longer due today leaves Today); returns the way back. */
function showDues(pairs: [string, Due | null][]): () => void {
  const undos = pairs.map(([id, due]) => patchTask(id, () => ({ due })));
  const gone = new Set(pairs.filter(([, due]) => !onToday(due)).map(([id]) => id));
  queryClient.setQueryData<Task[]>(qk.today, (ts) => ts?.filter((t) => !gone.has(t.id)));
  return () => undos.reverse().forEach((u) => u());
}
/** Sends the new dues to Todoist. */
async function sendDues(pairs: [string, Due | null][], change?: string) {
  await changeOrThrow("catchup", pairs.map(([id, due]) => ({ id, due })), change);
  reconcileSoon(0);
}
async function setDues(pairs: [string, Due | null][], change?: string) {
  if (!pairs.length) return;
  const back = showDues(pairs);
  try { await sendDues(pairs, change); } catch (e) { back(); throw e; }
}

const openTasks = () => queryClient.getQueryData<Task[]>(qk.active) || [];
const calendar = (): CalEvent[] => queryClient.getQueriesData<EventsResult>({ queryKey: ["events"] }).flatMap(([, d]) => d?.events || []);

/** One-off tasks to days with room over the next week (never today: it's already full of the day's own). What fits nowhere waits for you. */
function spreadOneOffs(config: Config | undefined, tasks: Task[]): { placed: [Task, string][]; homeless: Task[] } {
  if (!tasks.length) return { placed: [], homeless: [] };
  const days = Array.from({ length: 7 }, (_, i) => addDays(startOfToday(), i + 1));
  return fitTasks(plannerCfg(config), tasks, days, openTasks(), calendar());
}

/**
 * Catches up on the tasks left on past days, once a day (the main window and the Now pop-out never both do it), and
 * notes what moved for the card. Returns how many moved.
 */
export async function catchUp(today: Task[]): Promise<number> {
  const day = ymd(new Date());
  const config = queryClient.getQueryData<Config>(qk.config);
  const plan = catchUpPlan(overdueNow(today));
  const on = selfHeal(config);
  const spread = on ? spreadOneOffs(config, plan.oneOff) : { placed: [], homeless: [] };
  const moved: Moved[] = catchUpMoves(plan, day, spread.placed);
  const ask = on === undefined ? plan.oneOff.map((t) => t.id) : [];
  const pairs = moved.map((m): [string, Due | null] => [m.id, m.to]);
  // On screen first, then the claim and the note in one write: nothing that looks at today (the day limit's spreading)
  // ever sees the claim with the old pile still on today.
  const back = showDues(pairs), change = uuid();
  let claimed = false;
  await updateConfigFresh((c) => {
    if (caughtUpOn(c) === day) return c;
    claimed = true;
    const next = put({ ...c, planner: { ...(c.planner || {}), healedOn: day } }, day, { ...rec(c, day), catchUp: { moved, ...(moved.length ? { changes: [change] } : {}), ...(ask.length ? { ask } : {}) } });
    return spread.homeless.length ? addLeftovers(next, day, spread.homeless.map((t) => t.id)) : next;
  }).catch((e: unknown) => { back(); throw e; });
  if (!claimed) { back(); return 0; }
  try { await sendDues(pairs, change); }
  catch (e) {
    back();
    await updateConfigFresh((c) => { const r = rec(c, day); return r.catchUp ? put(c, day, { ...r, catchUp: { ...r.catchUp, moved: [], undone: true, seen: true } }) : c; }).catch(() => undefined);
    toast(`Couldn't catch up: ${(e as Error).message}`);
    return 0;
  }
  return moved.length;
}

/** The card's question, the first time: spread the one-offs now and from now on (or leave them, and never ask again). */
export async function answerCatchUp(yes: boolean) {
  const day = ymd(new Date());
  const config = queryClient.getQueryData<Config>(qk.config);
  const note = config?.history?.[day]?.catchUp;
  const today = queryClient.getQueryData<Task[]>(qk.today) || [];
  const tasks = (note?.ask || []).map((id) => today.find((t) => t.id === id)).filter((t): t is Task => !!t);
  const spread = yes ? spreadOneOffs(config, tasks) : { placed: [], homeless: [] };
  const moves = catchUpMoves({ wait: [], today: [], oneOff: [] }, day, spread.placed);
  const change = uuid();
  try { await setDues(moves.map((m): [string, Due | null] => [m.id, m.to]), change); }
  catch (e) { toast(`Couldn't spread them: ${(e as Error).message}`); return; }
  await updateConfigFresh((c) => {
    const r = rec(c, day), n = r.catchUp || { moved: [] };
    const next = put({ ...c, planner: { ...(c.planner || {}), selfHeal: yes } }, day, { ...r, catchUp: { ...n, moved: [...n.moved, ...moves], ...(moves.length ? { changes: [...(n.changes || []), change] } : {}), ask: [] } });
    return spread.homeless.length ? addLeftovers(next, day, spread.homeless.map((t) => t.id)) : next;
  });
}

/** Puts everything today's catch-up moved back where it was. */
export async function undoCatchUp(say: (msg: string) => void = toast) {
  const day = ymd(new Date());
  const note = queryClient.getQueryData<Config>(qk.config)?.history?.[day]?.catchUp;
  if (!note || note.undone || !note.moved.length) return;
  // Marked first, so the day limit's spreading (which waits on an undone catch-up) never sees the pile back without it.
  const mark = (undone: boolean) => updateConfigFresh((c) => { const r = rec(c, day); return r.catchUp ? put(c, day, { ...r, catchUp: { ...r.catchUp, undone } }) : c; });
  await mark(true);
  const pairs = note.moved.map((m): [string, Due | null] => [m.id, dueBack(m.from)]);
  let said: string | null = null;
  try {
    if (note.changes) {
      const back = showDues(pairs);
      try { said = undoNote(await takeBack(...note.changes)); } catch (e) { back(); throw e; }
      reconcileSoon(0);
    } else await setDues(pairs);   // a note made before changes were remembered
  }
  catch (e) { await mark(false).catch(() => undefined); say(`Couldn't undo: ${(e as Error).message}`); return; }
  say(said ?? `Put ${note.moved.length} task${note.moved.length === 1 ? "" : "s"} back where they were.`);
}

export const seeCatchUp = () => { const day = ymd(new Date()); return updateConfigFresh((c) => { const r = rec(c, day); return r.catchUp ? put(c, day, { ...r, catchUp: { ...r.catchUp, seen: true } }) : c; }); };
