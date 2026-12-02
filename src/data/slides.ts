// 5.17 Missed routines slide to the next day of their kind (domain/routines.ts); the rest of the week stays put.
// Praxis does it by itself once it sees one (a lift left on a past day), and when you skip one. Today's record keeps what
// moved, for the note at the top of Today, its undo and the make-up day it offers.
import { itemUpdate, syncOrThrow } from "../lib/api";
import { parseDue, sameDay, startOfToday, ymd } from "../lib/dates";
import type { Config, DayRecord, Due, Task } from "../lib/types";
import { makeupOf, routineSlides, slideFor, type Slide, type SlideState } from "../domain/routines";
import { dayLabel } from "../domain/week";
import { patchTask, reconcileSoon, updateConfigFresh } from "./actions";
import { queryClient, qk } from "./queries";
import { toast } from "../state/ui";


const rec = (c: Config, day: string): DayRecord => c.history?.[day] || { planned: [] };
const put = (c: Config, day: string, r: DayRecord): Config => ({ ...c, history: { ...c.history, [day]: r } });
const key = (s: Slide) => `${s.missed.id}@${s.day}`;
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
const slideDues = (s: Slide): [string, Due][] => [[s.missed.id, s.missed.to], [s.next.id, s.next.to]];

/** Notes the slides in today's record (once each, so the main window and the Now pop-out never both move them). */
async function claim(slides: Slide[], seen: boolean): Promise<Slide[]> {
  const day = ymd(new Date());
  let fresh: Slide[] = [];
  await updateConfigFresh((c) => {
    const r = rec(c, day), have = new Set((r.slides?.moved || []).map(key));
    fresh = slides.filter((s) => !have.has(key(s)));
    return fresh.length ? put(c, day, { ...r, slides: { moved: [...(r.slides?.moved || []), ...fresh], seen } }) : c;
  });
  return fresh;
}
const unclaim = (slides: Slide[]) => {
  const day = ymd(new Date()), drop = new Set(slides.map(key));
  return updateConfigFresh((c) => { const r = rec(c, day); return r.slides ? put(c, day, { ...r, slides: { ...r.slides, moved: r.slides.moved.filter((s) => !drop.has(key(s))) } }) : c; });
};
const setState = (k: string, state: SlideState) => {
  const day = ymd(new Date());
  return updateConfigFresh((c) => { const r = rec(c, day); return r.slides ? put(c, day, { ...r, slides: { ...r.slides, moved: r.slides.moved.map((s) => (key(s) === k ? { ...s, state } : s)) } }) : c; });
};

/** Slides every routine left on a past day. Returns how many slid. */
export async function slideMissed(active: Task[]): Promise<number> {
  const found = routineSlides(active);
  if (!found.length) return 0;
  const slides = await claim(found, false);
  if (!slides.length) return 0;
  try { await setDues(slides.flatMap(slideDues)); }
  catch (e) { await unclaim(slides).catch(() => undefined); toast(`Couldn't move a missed routine: ${(e as Error).message}`); return 0; }
  return slides.length;
}

/** "Upper A moves to Thu, Dec 3, in Upper B's place; Upper B moves to Mon, Dec 7." */
export const slideText = (s: Slide) => `${s.missed.name} moves to ${dayLabel(s.missed.to.date.slice(0, 10))}, in ${s.next.name}'s place; ${s.next.name} moves to ${dayLabel(s.next.to.date.slice(0, 10))}.`;

/** Skipping a routine with a later sibling slides it instead of closing it. False when it isn't one (skip as usual). */
export async function skipBySliding(task: Task): Promise<boolean> {
  const s = slideFor(task, queryClient.getQueryData<Task[]>(qk.active) || []);
  if (!s) return false;
  const [mine] = await claim([s], true);
  if (!mine) return true;   // already slid today
  try { await setDues(slideDues(mine)); }
  catch (e) { await unclaim([mine]).catch(() => undefined); toast(`Couldn't skip it: ${(e as Error).message}`); return true; }
  toast(`Skipped. ${slideText(mine)}`, { label: "Undo", run: () => { undoSlide(key(mine)).catch(() => undefined); } });
  return true;
}

/** Puts one slide (or all of today's) back where they were. */
export async function undoSlide(k?: string) {
  const day = ymd(new Date());
  const all = queryClient.getQueryData<Config>(qk.config)?.history?.[day]?.slides?.moved || [];
  const list = all.filter((s) => !s.state && (!k || key(s) === k));
  if (!list.length) return;
  try { await setDues(list.flatMap((s): [string, Due][] => [[s.missed.id, s.missed.from], [s.next.id, s.next.from]])); }
  catch (e) { toast(`Couldn't undo: ${(e as Error).message}`); return; }
  for (const s of list) await setState(key(s), "undone");
}

/** Makes the missed routine up on its make-up day instead: the sibling goes back to its own day. */
export async function makeUp(k: string) {
  const s = queryClient.getQueryData<Config>(qk.config)?.history?.[ymd(new Date())]?.slides?.moved.find((x) => key(x) === k);
  const m = s && !s.state ? makeupOf(s) : null;
  if (!s || !m) return;
  try { await setDues([[s.missed.id, m.missed], [s.next.id, m.next]]); }
  catch (e) { toast(`Couldn't move it: ${(e as Error).message}`); return; }
  await setState(k, "madeUp");
  toast(`${s.missed.name} is on ${dayLabel(s.makeup ?? s.day)}; ${s.next.name} stays on ${dayLabel(s.next.from.date.slice(0, 10))}.`);
}

export const seeSlides = () => { const day = ymd(new Date()); return updateConfigFresh((c) => { const r = rec(c, day); return r.slides ? put(c, day, { ...r, slides: { ...r.slides, seen: true } }) : c; }); };
export const slideKey = key;
