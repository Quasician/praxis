// Changes waiting for Todoist. When it can't be reached the server keeps what you change and sends it once Todoist is back
// (server/changes.ts); this shows what waits and says what became of it.
import { useSyncExternalStore } from "react";
import { api, sendChange, sendUndo, setWaitingHandler } from "../lib/api";
import { oldWaiting, sentNote, type SentReport } from "../domain/waiting";
import { queryClient, qk } from "./queries";
import { toast } from "../state/ui";

interface Waiting { key: string; ids: string[] }
let items: Waiting[] = [];
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Reads what waits. Once something has gone, says what became of it. */
async function look() {
  clearTimeout(timer);
  try {
    const next = await api<Waiting[]>("/api/changes/waiting");
    if (next.length || items.length) { items = next; subs.forEach((f) => f()); }
    const r = await api<SentReport>("/api/changes/report", { method: "POST" });
    if (r.sent || r.skipped.length || r.refused.length) {
      for (const k of [qk.today, qk.inbox, qk.active, qk.completed]) void queryClient.invalidateQueries({ queryKey: k });
      toast(sentNote(r));
    }
  } catch { /* the server is starting or stopping: look again later */ }
  timer = setTimeout(() => void look(), items.length ? 5000 : 60_000);
}

/** Tries what waits now. */
export async function flush() { await api("/api/changes/send", { method: "POST" }).catch(() => undefined); await look(); }

/** The list this window kept itself before the server did: handed over once, oldest first. */
const OLD_KEY = "praxis.pending";
async function handOver() {
  const raw = localStorage.getItem(OLD_KEY);
  if (!raw) return;
  let old: ReturnType<typeof oldWaiting> = [];
  try { old = oldWaiting(JSON.parse(raw), () => crypto.randomUUID()); } catch { /* not a list: nothing to keep */ }
  for (const o of old) await (o.undo ? sendUndo(o.undo) : o.change ? sendChange(o.change.what, o.change, o.change.id) : Promise.resolve()).catch(() => undefined);
  localStorage.removeItem(OLD_KEY);
}

/** Starts watching (main window only, so a note shows once). */
export function startPending() {
  setWaitingHandler(() => void look());
  window.addEventListener("online", () => void flush());
  void handOver().catch(() => undefined).then(look);
}

export function usePending() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => items);
  return { count: list.length, ids: new Set(list.flatMap((w) => w.ids)) };
}
