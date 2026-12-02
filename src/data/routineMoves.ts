// 5.17 Missed routines go to the weekend (domain/routines.ts); the rest of the week stays put. Praxis does it by itself
// once it sees one (a lift left on a past day), and when you skip one. Today's record keeps what moved, for the note at
// the top of Today and its undo.
import { itemUpdate, syncOrThrow } from "../lib/api";
import { parseDue, sameDay, startOfToday, ymd } from "../lib/dates";
import type { Config, DayRecord, Due, Task } from "../lib/types";
import { routineMoveFor, routineMoves, type RoutineMove } from "../domain/routines";
import { dayLabel } from "../domain/week";
import { patchTask, reconcileSoon, updateConfigFresh } from "./actions";
import { queryClient, qk } from "./queries";
import { toast } from "../state/ui";

const rec = (c: Config, day: string): DayRecord => c.history?.[day] || { planned: [] };
const put = (c: Config, day: string, r: DayRecord): Config => ({ ...c, history: { ...c.history, [day]: r } });
export const moveKey = (m: RoutineMove) => `${m.id}@${m.day}`;
const onToday = (due: Due) => { const d = parseDue(due); return !!d && (sameDay(d.d, new Date()) || d.d < startOfToday()); };

/** Sets the dues in Todoist, and in the lists on screen at once (a task no longer due today leaves Today). */
async function setDues(pairs: [string, Due][]) {
  const undos = pairs.map(([id, due]) => patchTask(id, () => ({ due })));
  const gone = new Set(pairs.filter(([, due]) => !onToday(due)).map(([id]) => id));
  queryClient.setQueryData<Task[]>(qk.today, (ts) => ts?.filter((t) => !gone.has(t.id)));
  try { await syncOrThrow(pairs.map(([id, due]) => itemUpdate({ id, due }))); }
  catch (e) { undos.reverse().forEach((u) => u()); throw e; }
  reconcileSoon(0);
}

/** Notes the moves in today's record (once each, so the main window and the Now pop-out never both move one). */
async function claim(moves: RoutineMove[], seen: boolean): Promise<RoutineMove[]> {
  const day = ymd(new Date());
  let fresh: RoutineMove[] = [];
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

/** Moves every routine left on a past day. Returns how many moved. */
export async function moveMissed(active: Task[]): Promise<number> {
  const found = routineMoves(active);
  if (!found.length) return 0;
  const moves = await claim(found, false);
  if (!moves.length) return 0;
  try { await setDues(moves.map((m): [string, Due] => [m.id, m.to])); }
  catch (e) { await unclaim(moves).catch(() => undefined); toast(`Couldn't move a missed routine: ${(e as Error).message}`); return 0; }
  return moves.length;
}

/** Skipping a routine moves it to the weekend instead of closing it. False when it isn't one (skip as usual). */
export async function skipToWeekend(task: Task): Promise<boolean> {
  const m = routineMoveFor(task, queryClient.getQueryData<Task[]>(qk.active) || []);
  if (!m) return false;
  const [mine] = await claim([m], true);
  if (!mine) return true;   // already moved today
  try { await setDues([[mine.id, mine.to]]); }
  catch (e) { await unclaim([mine]).catch(() => undefined); toast(`Couldn't skip it: ${(e as Error).message}`); return true; }
  toast(`Skipped. ${moveText(mine)}.`, { label: "Undo", run: () => { undoMoves(moveKey(mine)).catch(() => undefined); } });
  return true;
}

/** Puts one move (or all of today's) back where it was. */
export async function undoMoves(k?: string) {
  const day = ymd(new Date());
  const list = (queryClient.getQueryData<Config>(qk.config)?.history?.[day]?.routines?.moved || []).filter((m) => !m.undone && (!k || moveKey(m) === k));
  if (!list.length) return;
  try { await setDues(list.map((m): [string, Due] => [m.id, m.from])); }
  catch (e) { toast(`Couldn't undo: ${(e as Error).message}`); return; }
  const keys = new Set(list.map(moveKey));
  await updateConfigFresh((c) => { const r = rec(c, day); return r.routines ? put(c, day, { ...r, routines: { ...r.routines, moved: r.routines.moved.map((m) => (keys.has(moveKey(m)) ? { ...m, undone: true } : m)) } }) : c; });
}

export const seeMoves = () => { const day = ymd(new Date()); return updateConfigFresh((c) => { const r = rec(c, day); return r.routines ? put(c, day, { ...r, routines: { ...r.routines, seen: true } }) : c; }); };
