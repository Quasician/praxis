// Edit a task where it is. A click on a task opens its editor beside it; a right-click opens a short menu of the
// things you do most (today, tomorrow, next week, start, skip). Everything goes to Todoist in one change, with undo.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { addDays, startOfToday, ymd } from "../lib/dates";
import type { Task } from "../lib/types";
import { plain } from "../lib/text";
import { useData } from "../data/useData";
import { completeTask, editTask, moveToSomeday, setTaskDate } from "../data/actions";
import { runCommand } from "../data/commands";
import { editOf, formOf, LENGTHS, type TaskForm } from "../domain/taskEdit";
import { toast, useUi } from "../state/ui";
import { draggedJustNow } from "./drag";
import { Icon } from "./Icon";

const PRIORITIES = [{ p: 4, label: "Urgent" }, { p: 3, label: "High" }, { p: 2, label: "Medium" }, { p: 1, label: "Normal" }] as const;

/** Open a task's editor from a click, unless the press was the start of a drag or landed on a button or link. */
export function onTaskClick(e: ReactMouseEvent, task: Task) {
  if (e.button !== 0 || draggedJustNow() || (e.target as HTMLElement).closest("button, a, input, .check, .blk-check")) return;
  useUi.getState().openTaskPop({ kind: "edit", task, x: e.clientX, y: e.clientY });
}
/** The quick menu, from a right-click. */
export function onTaskMenu(e: ReactMouseEvent, task: Task) {
  e.preventDefault();
  useUi.getState().openTaskPop({ kind: "menu", task, x: e.clientX, y: e.clientY });
}

export function TaskPop() {
  const pop = useUi((s) => s.taskPop);
  const close = () => useUi.getState().openTaskPop(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // Beside the pointer, kept inside the window, and kept there as it grows (notes, a wrapped row).
  useLayoutEffect(() => {
    const el = box.current;
    if (!pop || !el) { setPos(null); return; }
    const place = () => {
      const r = el.getBoundingClientRect(), m = 12;
      const left = Math.max(m, Math.min(pop.x + 8, window.innerWidth - r.width - m));
      const top = Math.max(m, Math.min(pop.y + 8, window.innerHeight - r.height - m));
      setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pop]);
  useEffect(() => {
    if (!pop) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [pop]);
  if (!pop) return null;
  return (
    <>
      <div className="tp-scrim" onPointerDown={close} onContextMenu={(e) => { e.preventDefault(); close(); }} />
      <div ref={box} id={pop.kind === "edit" ? "task-editor" : "task-menu"} className={`tp ${pop.kind === "edit" ? "edit" : "menu-kind"}`} role="dialog" aria-label={pop.kind === "edit" ? "Edit task" : "Task"}
           style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden", left: 0, top: 0 }}>
        {pop.kind === "edit" ? <Editor key={pop.task.id} task={pop.task} onClose={close} /> : <QuickMenu task={pop.task} onClose={close} />}
      </div>
    </>
  );
}

function Editor({ task, onClose }: { task: Task; onClose: () => void }) {
  const { projects } = useData();
  const [f, setF] = useState<TaskForm>(() => formOf(task));
  const set = <K extends keyof TaskForm>(k: K, v: TaskForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const edit = useMemo(() => editOf(task, f), [task, f]);
  const changed = !!(edit.update || edit.moveTo);
  const today = ymd(new Date()), tomorrow = ymd(addDays(startOfToday(), 1));
  const projectList = [...projects.values()].filter((p) => !p.is_archived).sort((a, b) => (a.inbox_project || a.is_inbox_project ? -1 : b.inbox_project || b.is_inbox_project ? 1 : a.name.localeCompare(b.name)));
  const save = async () => { onClose(); if (changed) await editTask(task, edit); };
  return (
    <form className="tp-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input id="te-name" className="te-name" value={f.content} onChange={(e) => set("content", e.target.value)} aria-label="Task" autoFocus />
      <textarea id="te-notes" className="te-notes" value={f.description} placeholder="Notes" rows={2} onChange={(e) => set("description", e.target.value)} aria-label="Notes" />

      <div className="te-row">
        <span className="te-label">When</span>
        <div className="te-chips">
          <button type="button" className={`te-chip ${f.date === today ? "on" : ""}`} onClick={() => set("date", today)}>Today</button>
          <button type="button" className={`te-chip ${f.date === tomorrow ? "on" : ""}`} onClick={() => set("date", tomorrow)}>Tomorrow</button>
          <input id="te-date" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} aria-label="Date" />
          <input id="te-time" type="time" value={f.time} step={300} disabled={!f.date} onChange={(e) => set("time", e.target.value)} aria-label="Time" />
          {(f.date || f.time) && !f.repeat && <button type="button" className="te-chip ghost" onClick={() => setF((x) => ({ ...x, date: "", time: "" }))}>No date</button>}
        </div>
      </div>

      <div className="te-row">
        <span className="te-label">Length</span>
        <div className="te-chips">
          {LENGTHS.map((m) => <button key={m} type="button" className={`te-chip ${f.minutes === m ? "on" : ""}`} onClick={() => set("minutes", f.minutes === m ? 0 : m)}>{m < 60 ? `${m}m` : `${m / 60}h`.replace(".5h", "½h")}</button>)}
          <input id="te-minutes" type="number" min={0} step={5} value={f.minutes || ""} placeholder="min" onChange={(e) => set("minutes", Number(e.target.value) || 0)} aria-label="Minutes" />
        </div>
      </div>

      <div className="te-row">
        <span className="te-label">Priority</span>
        <div className="te-chips">
          {PRIORITIES.map(({ p, label }) => <button key={p} type="button" className={`te-chip prio p${p} ${f.priority === p ? "on" : ""}`} onClick={() => set("priority", p)}>{label}</button>)}
        </div>
      </div>

      <div className="te-row">
        <span className="te-label">Project</span>
        <select id="te-project" value={f.projectId} onChange={(e) => set("projectId", e.target.value)}>
          {projectList.map((p) => <option key={p.id} value={p.id}>{p.inbox_project || p.is_inbox_project ? "Inbox" : p.name}</option>)}
        </select>
      </div>

      <div className="te-row">
        <span className="te-label">Repeats</span>
        <input id="te-repeat" className="te-repeat" value={f.repeat} placeholder="e.g. every weekday at 9am" onChange={(e) => set("repeat", e.target.value)} />
      </div>

      <div className="te-actions">
        <a className="te-link" href={`https://app.todoist.com/app/task/${encodeURIComponent(task.id)}`} target="_blank" rel="noopener">Open in Todoist <Icon name="arrow-up-right" /></a>
        <span className="te-gap" />
        <button type="button" className="ghost-btn" onClick={onClose}>Cancel</button>
        <button type="submit" id="te-save" className="primary" disabled={!changed || !f.content.trim()}>Save</button>
      </div>
    </form>
  );
}

function QuickMenu({ task, onClose }: { task: Task; onClose: () => void }) {
  const today = startOfToday();
  const toMonday = ((8 - today.getDay()) % 7) || 7;
  const run = (fn: () => Promise<unknown>) => () => { onClose(); fn().catch((e: Error) => toast(e.message)); };
  const cmd = (kind: "focus" | "skip") => run(async () => { const r = await runCommand("", { cmd: { kind, q: "" }, task }); if (r.msg) toast(r.msg); });
  const edit = () => { const p = useUi.getState().taskPop; useUi.getState().openTaskPop(p && { ...p, kind: "edit" }); };
  return (
    <div className="menu tp-menu">
      <div className="tp-title">{plain(task.content).slice(0, 60)}</div>
      <button id="tm-edit" onClick={edit}>Edit…</button>
      <button id="tm-start" onClick={cmd("focus")}>Start now</button>
      <button id="tm-done" onClick={run(() => completeTask(task))}>Done</button>
      <hr />
      <button id="tm-today" onClick={run(() => setTaskDate(task, ymd(today), "today"))}>Today</button>
      <button id="tm-tomorrow" onClick={run(() => setTaskDate(task, ymd(addDays(today, 1)), "tomorrow"))}>Tomorrow</button>
      <button id="tm-next-week" onClick={run(() => setTaskDate(task, ymd(addDays(today, toMonday)), "next week"))}>Next week</button>
      {!task.due?.is_recurring && <button id="tm-someday" onClick={run(() => moveToSomeday(task))}>Someday</button>}
      <hr />
      <button id="tm-skip" onClick={cmd("skip")} title="Mark it skipped today; it stays open">Skip today</button>
      <a href={`https://app.todoist.com/app/task/${encodeURIComponent(task.id)}`} target="_blank" rel="noopener">Open in Todoist <Icon name="arrow-up-right" /></a>
    </div>
  );
}
