// 5.9 Time windows in Planner settings: drafts from your own tasks the first time, then a row per window. Below them,
// timed repeats that sit outside a strict window, with a button that changes the repeat's time in Todoist.
import { useMemo, useState } from "react";
import { useData } from "../data/useData";
import { useActive } from "../data/queries";
import { setRepeat } from "../data/actions";
import { draftWindows, fmtRange, matches, misfits, TEMPLATES } from "../domain/windows";
import { parseWindow } from "../domain/contexts";
import { plain } from "../lib/text";
import { toast } from "../state/ui";
import type { PlannerSettings, Task, TimeWindow } from "../lib/types";

const names = (ts: Task[], n = 4) => ts.slice(0, n).map((t) => plain(t.content)).join(" · ") + (ts.length > n ? ` · +${ts.length - n} more` : "");

/** A window that doesn't read right, as a sentence for the toast (null: fine). */
export function windowProblem(w: TimeWindow): string | null {
  if (!w.name.trim() || !w.match.trim()) return "Each time window needs a name and the words to look for.";
  for (const [k, v] of [["work days", w.work], ["days off", w.off]] as const) if (v.trim() && !parseWindow(v)) return `“${w.name}” on ${k}: write the hours like 06:00-07:00.`;
  if (!w.work.trim() && !w.off.trim()) return `“${w.name}” needs hours on work days, days off, or both.`;
  return null;
}

export function WindowsSettings({ s, set }: { s: PlannerSettings; set: (w: TimeWindow[]) => void }) {
  const { connected, projects } = useData();
  const active = useActive(connected);
  const all = active.data || [];
  const projectOf = (t: Task) => projects.get(t.project_id)?.name || "";
  const drafts = useMemo(() => draftWindows(all, projectOf), [all, projects]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState<Set<string>>(() => new Set(drafts.map((d) => d.window.id)));
  const wins = s.windows;
  const shown = wins ?? drafts.filter((d) => picked.has(d.window.id)).map((d) => d.window);
  const off = misfits(all, shown, s, projectOf);
  const edit = (i: number, patch: Partial<TimeWindow>) => set((wins || []).map((w, j) => (j === i ? { ...w, ...patch } : w)));
  const [fixing, setFixing] = useState<string | null>(null);

  return (
    <div id="ps-windows">
      <h3 className="ps-h">Time windows</h3>
      <p className="dialog-sub">Some things belong at a time of day. The plan puts each in its window and keeps the window clear for it. <b>Only here</b> means it's never planned anywhere else: with no room in the window, it waits for another day. A window can start before your day starts or end after it ends; that time opens for these tasks only.</p>

      {!wins && (drafts.length ? <>
        <p className="dialog-sub">Drafted from your tasks. Keep the ones that fit; you can change the hours after.</p>
        <ul className="ps-drafts" id="ps-drafts">
          {drafts.map((d) => (
            <li key={d.window.id} data-id={d.window.id}>
              <label className="switch-row"><input type="checkbox" checked={picked.has(d.window.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(d.window.id); else n.delete(d.window.id); return n; })} />
                <span><b>{d.window.name}</b>{d.window.strict ? <span className="ps-only"> only here</span> : null} · work days {fmtRange(parseWindow(d.window.work))}, days off {fmtRange(parseWindow(d.window.off))}
                  {d.window.why && <span className="ps-hint"> · {d.window.why}</span>}<br /><span className="ps-hint">Your tasks: {names(d.tasks)}</span></span>
              </label>
            </li>
          ))}
        </ul>
        <div className="ol-row">
          <button type="button" className="primary" id="ps-windows-use" onClick={() => set(drafts.filter((d) => picked.has(d.window.id)).map((d) => ({ ...d.window })))}>Use {picked.size === drafts.length ? "these" : `these ${picked.size}`}</button>
          <button type="button" className="ghost-btn" id="ps-windows-none" onClick={() => set([])}>No time windows</button>
        </div>
      </> : <button type="button" className="ghost-btn" id="ps-windows-start" onClick={() => set([])}>Set up time windows</button>)}

      {wins && <div className="ps-windows" id="ps-window-rows">
        {wins.length > 0 && <div className="ps-window-row ps-window-head"><span>Name</span><span>Words, @labels, #Projects</span><span>Work days</span><span>Days off</span><span>Only here</span><span /></div>}
        {wins.map((w, i) => {
          const n = all.filter((t) => matches(t, w, projectOf(t))).length;
          return (
            <div className="ps-window-row" key={w.id} data-id={w.id}>
              <input type="text" aria-label="Name" value={w.name} onChange={(e) => edit(i, { name: e.target.value })} />
              <span><input type="text" aria-label="Words to look for" value={w.match} onChange={(e) => edit(i, { match: e.target.value })} /><span className="ps-hint">{n} open task{n === 1 ? "" : "s"}</span></span>
              <input type="text" aria-label="Hours on work days" placeholder="06:00-07:00" value={w.work} onChange={(e) => edit(i, { work: e.target.value })} />
              <input type="text" aria-label="Hours on days off" placeholder="08:00-11:00" value={w.off} onChange={(e) => edit(i, { off: e.target.value })} />
              <input type="checkbox" aria-label="Only plan it in this window" checked={!!w.strict} onChange={(e) => edit(i, { strict: e.target.checked })} />
              <button type="button" className="icon-btn" aria-label="Remove" title="Remove" onClick={() => set(wins.filter((_, j) => j !== i))}>×</button>
            </div>
          );
        })}
        <div className="ol-row">
          {wins.length < 20 && <button type="button" className="ghost-btn" id="ps-window-add" onClick={() => set([...wins, { id: `w${Date.now().toString(36)}`, name: "", match: "", work: "", off: "", strict: false }])}>+ Time window</button>}
          {TEMPLATES.filter((t) => !wins.some((w) => w.id === t.id)).length > 0 && (
            <select aria-label="Add a suggested window" value="" onChange={(e) => { const t = TEMPLATES.find((x) => x.id === e.target.value); if (t) set([...wins, { ...t }]); }}>
              <option value="">+ A suggested one…</option>
              {TEMPLATES.filter((t) => !wins.some((w) => w.id === t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
        </div>
      </div>}

      {off.length > 0 && <div className="ps-misfits" id="ps-misfits">
        <p className="dialog-sub">These repeat at a set time outside their window, and the plan leaves set times alone. Change the repeat?</p>
        <ul>
          {off.map((m) => (
            <li key={m.task.id} data-id={m.task.id}>
              <span><b>{plain(m.task.content)}</b> <span className="ps-hint">{m.task.due?.string} · {m.window.name} is {fmtRange(parseWindow(m.window.work))} on work days, {fmtRange(parseWindow(m.window.off))} on days off</span></span>
              {m.newString
                ? <button type="button" className="ghost-btn" disabled={fixing === m.task.id} onClick={async () => {
                    setFixing(m.task.id);
                    try { await setRepeat(m.task, m.newString!); toast(`“${plain(m.task.content).slice(0, 40)}” now repeats ${m.newString}.`); }
                    catch (e) { toast(`Couldn't change it: ${(e as Error).message}`); }
                    finally { setFixing(null); }
                  }}>Change to “{m.newString}”</button>
                : <span className="ps-hint">Its days' windows don't overlap: split it into one task per day in Todoist, or widen a window.</span>}
            </li>
          ))}
        </ul>
      </div>}
    </div>
  );
}
