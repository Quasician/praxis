// 5.6 One stale task at a time, in the ask slot: do it today, make it smaller, park it in Someday, or it's done already.
import { recordUse } from "../domain/usage";
import { useState } from "react";
import { staleTasks } from "../domain/stale";
import { useData } from "../data/useData";
import { completeTask, reconcileSoon, updateConfigFresh } from "../data/actions";
import { setTiny } from "../data/habits";
import { changeOrThrow } from "../lib/api";
import { SOMEDAY_LABEL } from "../lib/tasks";
import { plain } from "../lib/text";
import { ymd } from "../lib/dates";
import { toast } from "../state/ui";
import type { Config, Task } from "../lib/types";

export function useStale(): Task[] {
  const { today, config } = useData();
  return staleTasks(today, config?.taskMemory, config?.staleDecided);
}

const decide = (id: string) => updateConfigFresh((c: Config) => {
  const mem = c.taskMemory?.[id];
  return { ...c, staleDecided: { ...(c.staleDecided || {}), [id]: ymd(new Date()) }, usage: recordUse(c.usage, "ask:stale", ymd(new Date())) || c.usage, ...(mem ? { taskMemory: { ...c.taskMemory, [id]: { ...mem, moves: 0 } } } : {}) };
});

export function StaleCard({ more }: { more: number }) {
  const list = useStale();
  const [busy, setBusy] = useState(false);
  const [shrink, setShrink] = useState(false);
  const t = list[0];
  if (!t) return null;
  const others = list.length - 1 + more;
  const age = t.added_at ? Math.round((Date.now() - Date.parse(t.added_at)) / 864e5) : null;
  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    setBusy(true);
    try { await fn(); if (msg) toast(msg); } catch (e) { toast(`Couldn't do that: ${(e as Error).message}`); } finally { setBusy(false); setShrink(false); }
  };
  return (
    <div className="stale" id="stale" role="status" data-task={t.id}>
      <div className="ol-q">“{plain(t.content)}” keeps rolling forward{age && age >= 7 ? ` (on your list for ${age} days)` : ""}.</div>
      <p className="ol-sub">Decide once, so it stops padding every day.</p>
      {!shrink ? (
        <div className="ol-row">
          <button type="button" className="primary" id="stale-today" disabled={busy} onClick={() => run(() => decide(t.id), "Kept for today")}>Do it today</button>
          <button type="button" className="ghost-btn" id="stale-shrink" disabled={busy} onClick={() => setShrink(true)}>Make it smaller</button>
          <button type="button" className="ghost-btn" id="stale-someday" disabled={busy} onClick={() => run(async () => {
            await changeOrThrow("someday", [{ id: t.id, due: null, labels: [...new Set([...(t.labels || []), SOMEDAY_LABEL])] }]);
            await decide(t.id); reconcileSoon(0);
          }, "Parked in Someday (no date)")}>Someday</button>
          <button type="button" className="ghost-btn" id="stale-done" disabled={busy} onClick={() => run(async () => { await completeTask(t); await decide(t.id); })}>Done already</button>
        </div>
      ) : (
        <form className="ol-row" onSubmit={(e) => {
          e.preventDefault();
          const v = String(new FormData(e.currentTarget).get("tiny") || "").trim();
          if (v) void run(async () => { await setTiny(t.id, v); await decide(t.id); }, "Saved the smaller version: it's what the start card asks for");
        }}>
          <input name="tiny" className="ci-note-input" id="stale-tiny" autoFocus maxLength={160} placeholder="The 2-minute version, e.g. “Put the shoe brush by the door”" />
          <button type="submit" className="primary" disabled={busy}>Save</button>
          <button type="button" className="ghost-btn" onClick={() => setShrink(false)}>Back</button>
        </form>
      )}
      {others > 0 && <div className="ci-more">{others} more thing{others === 1 ? "" : "s"} after this</div>}
    </div>
  );
}
