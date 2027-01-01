// Recent changes: what you and Praxis changed in your tasks, newest first, each with its own Undo.
import { useState } from "react";
import { fmtDayShort, fmtTime, sameDay } from "../lib/dates";
import { plain } from "../lib/text";
import type { Recent } from "../domain/recent";
import { undoRecent, useRecent } from "../data/recent";
import { useUi } from "../state/ui";
import { Dialog } from "./common";
import { useNow } from "./useNow";

export function RecentDialog() {
  return (
    <Dialog name="recent" id="recent-dialog" className="recent-dialog">
      <RecentList />
    </Dialog>
  );
}

function RecentList() {
  const close = useUi((s) => s.closeDialog);
  const list = useRecent(), now = useNow();
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const undo = async (r: Recent) => {
    setBusy(r.id);
    const note = await undoRecent(r);
    setNotes((n) => ({ ...n, [r.id]: note ?? "" }));
    setBusy(null);
  };
  const days: { label: string; rows: Recent[] }[] = [];
  for (const r of list.data ?? []) {
    const at = new Date(r.at), label = sameDay(at, now) ? "Today" : fmtDayShort(at);
    const last = days.at(-1);
    if (last?.label === label) last.rows.push(r); else days.push({ label, rows: [r] });
  }
  return (
    <div className="help-form">
      <h2>Recent changes</h2>
      <p className="dialog-sub">Undo leaves alone anything that has changed since.</p>
      {list.isError && <p className="dialog-sub">Couldn't read your recent changes. Close this and try again.</p>}
      {list.data?.length === 0 && <p id="recent-none">Nothing changed in the last 30 days.</p>}
      {days.length > 0 && <div className="recent-list">{days.map((d) => (
        <section key={d.label} className="recent-day">
          <h3>{d.label}</h3>
          <ul>{d.rows.map((r) => (
            <li key={r.id} data-change={r.what} className={r.undone ? "undone" : ""}>
              <div className="recent-what">
                <span className="recent-names">{r.names.map(plain).join(", ") || "A task"}{r.count > r.names.length ? ` and ${r.count - r.names.length} more` : ""}</span>
                <span className="recent-said">{r.said} · {fmtTime(new Date(r.at))}{r.waiting ? " · waiting for Todoist" : ""}</span>
                {notes[r.id] && <span className="recent-note" role="status">{notes[r.id]}</span>}
              </div>
              {r.undone ? <span className="recent-undone">Undone</span>
                : r.undo && <button type="button" className="ghost-btn" disabled={busy !== null} onClick={() => void undo(r)}>Undo</button>}
            </li>
          ))}</ul>
        </section>
      ))}</div>}
      <div className="dialog-actions"><button type="button" className="primary" onClick={() => close("recent")}>Close</button></div>
    </div>
  );
}
