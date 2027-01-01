// A skipped routine goes to the weekend (domain/routines.ts); the rest of the week stays put. Today's record keeps
// what moved, for the toast's undo. One left on a past day is caught up instead (data/catchup.ts).
import { undoNote } from "../domain/changes";
import { dueBack } from "../lib/tasks";
import { changeOrThrow, uuid } from "../lib/api";
import { parseDue, sameDay, startOfToday, ymd } from "../lib/dates";
import type { Config, DayRecord, Due, Task } from "../lib/types";
import { routineMoveFor, type RoutineMove } from "../domain/routines";
import { dayLabel } from "../domain/week";
import { patchTask, reconcileSoon, takeBack, updateConfigFresh } from "./actions";
import { queryClient, qk } from "./queries";
import { toast } from "../state/ui";

const rec = (c: Config, day: string): DayRecord => c.history?.[day] || { planned: [] };
const put = (c: Config, day: string, r: DayRecord): Config => ({ ...c, history: { ...c.history, [day]: r } });
type Moved = RoutineMove & { change: string };
export const moveKey = (m: RoutineMove) => `${m.id}@${m.day}`;
const onToday = (due: Due) => { const d = parseDue(due); return !!d && (sameDay(d.d, new Date()) || d.d < startOfToday()); };

/** Shows the dues in the lists at once (a task no longer due today leaves Today) while `send` changes them in Todoist. */
async function setDues<T>(pairs: [string, Due][], send: () => Promise<T>): Promise<T> {
  const undos = pairs.map(([id, due]) => patchTask(id, () => ({ due })));
  const gone = new Set(pairs.filter(([, due]) => !onToday(due)).map(([id]) => id));
  queryClient.setQueryData<Task[]>(qk.today, (ts) => ts?.filter((t) => !gone.has(t.id)));
  try { const r = await send(); reconcileSoon(0); return r; }
  catch (e) { undos.reverse().forEach((u) => u()); throw e; }
}

/** Notes the moves in today's record (once each, so the main window and the Now pop-out never both move one). */
async function claim(moves: Moved[], seen: boolean): Promise<Moved[]> {
  const day = ymd(new Date());
  let fresh: Moved[] = [];
  await updateConfigFresh((c) => {
    const r = rec(c, day), have = new Set((r.routines?.moved || []).map(moveKey));
    fresh = moves.filter((m) => !have.has(moveKey(m)));
    return fresh.length ? put(c, day, { ...r, routines: { moved: [...(r.routines?.moved || []), ...fresh], seen } }) : c;
  });
  return fresh;
}
const unclaim = (moves: RoutineMove[]) => {
  const day = ymd(new Date()), drop = new Set(moves.map(moveKey));
  return updateConfigFresh((c) => { const r = rec(c, day); return r.routines ? put(c, day, { ...r, routines: { ...r.routines, moved: r.routines.moved.filter((m) => !drop.has(moveKey(m))) } }) : c; });
};

/** "Upper A → Sat, Dec 5" (or "→ its next day, Mon, Dec 7" when that comes before the weekend). */
export const moveText = (m: RoutineMove) => `${m.name} → ${m.ownDay ? "its next day, " : ""}${dayLabel(m.to.date.slice(0, 10))}`;

/** Skipping a routine moves it to the weekend instead of closing it. False when it isn't one (skip as usual). */
export async function skipToWeekend(task: Task): Promise<boolean> {
  const m = routineMoveFor(task, queryClient.getQueryData<Task[]>(qk.active) || []);
  if (!m) return false;
  const [mine] = await claim([{ ...m, change: uuid() }], true);
  if (!mine) return true;   // already moved today
  try { await setDues([[mine.id, mine.to]], () => changeOrThrow("routine", [{ id: mine.id, due: mine.to }], mine.change)); }
  catch (e) { await unclaim([mine]).catch(() => undefined); toast(`Couldn't skip it: ${(e as Error).message}`); return true; }
  toast(`Skipped. ${moveText(mine)}.`, { label: "Undo", run: () => { undoMoves(moveKey(mine)).catch(() => undefined); } });
  return true;
}

/** Puts one move (or all of today's) back where it was. */
export async function undoMoves(k?: string, say: (msg: string) => void = toast) {
  const day = ymd(new Date());
  const list = (queryClient.getQueryData<Config>(qk.config)?.history?.[day]?.routines?.moved || []).filter((m) => !m.undone && (!k || moveKey(m) === k));
  if (!list.length) return;
  const ids = list.flatMap((m) => m.change ? [m.change] : []), old = list.filter((m) => !m.change);   // old: made before changes were remembered
  let said: string | null;
  try {
    said = await setDues(list.map((m): [string, Due] => [m.id, m.from]), async () => {
      if (old.length) await changeOrThrow("routine", old.map((m) => ({ id: m.id, due: dueBack(m.from) })));
      return undoNote(await takeBack(...ids));
    });
  }
  catch (e) { say(`Couldn't undo: ${(e as Error).message}`); return; }
  const keys = new Set(list.map(moveKey));
  await updateConfigFresh((c) => { const r = rec(c, day); return r.routines ? put(c, day, { ...r, routines: { ...r.routines, moved: r.routines.moved.map((m) => (keys.has(moveKey(m)) ? { ...m, undone: true } : m)) } }) : c; });
  if (said) say(said);
}
