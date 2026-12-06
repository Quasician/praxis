// 6.15 One "+" for everything: type it in plain words and Praxis knows what you mean. A task, a meal, a weigh-in, a
// session, a project, a habit, a note or a brain dump; the line under the box says which before you press Enter, and
// "Add as a task instead" is there when it guessed wrong. Replaces + Log, Brain dump and New project in the top bar.
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ADD_EXAMPLES, describeAdd, readAdd, type Added } from "../domain/addAnything";
import { addAnything } from "../data/addAnything";
import { areteOp, useAreteEngine } from "../data/areteEngine";
import { toast, useUi } from "../state/ui";
import { Icon } from "./Icon";

/** Reads what's typed the way the "+" box does, with your weight units and whether Arete takes logs. */
export function useAddReader(): (text: string) => Added | null {
  const log = useAreteEngine().mode === "on";
  const settings = useQuery({ queryKey: ["areteSettings"], queryFn: () => areteOp("getSettings"), enabled: log, staleTime: 5 * 60_000 });
  const units = settings.data?.units ?? "lb";
  return (text) => readAdd(text, { now: new Date(), units, log });
}

export const openAdd = (text = "") => useUi.setState({ addOpen: true, addText: text });

export function AddBox() {
  const open = useUi((s) => !!s.addOpen);
  if (!open) return null;
  return <AddPanel />;
}

function AddPanel() {
  const [text, setText] = useState(() => useUi.getState().addText ?? "");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const read = useAddReader();
  const added = read(text);
  const close = () => useUi.setState({ addOpen: false, addText: "" });
  useEffect(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, []);
  useEffect(() => { const el = box.current; if (el) { el.style.height = "auto"; el.style.height = `${Math.min(220, el.scrollHeight)}px`; } }, [text]);

  const go = async (a: Added | null) => {
    if (!a || busy) return;
    setBusy(true);
    try { close(); await addAnything(a); }
    catch (e) { toast(`Couldn't add that: ${(e as Error).message}`); useUi.setState({ addOpen: true, addText: text }); }
    finally { setBusy(false); }
  };

  return (
    <div className="log-panel add-panel" id="add-panel" role="dialog" aria-label="Add anything" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
      <div className="log-head"><h3>Add anything</h3><button type="button" className="icon-btn" aria-label="Close" onClick={close}><Icon name="x" /></button></div>
      <form onSubmit={(e) => { e.preventDefault(); void go(added); }}>
        <textarea ref={box} id="add-text" className="log-input add-input" rows={1} value={text} disabled={busy} spellCheck={false}
          placeholder="A task, a meal, a weigh-in, a session, a project…" aria-label="What to add"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void go(added); } }} />
        {added ? (
          <div className="add-reads" id="add-reads" data-kind={added.kind}>
            <span>{describeAdd(added)}</span>
            {added.kind !== "task" && added.kind !== "dump" && (
              <button type="button" className="link-like" id="add-as-task" onClick={() => void go({ kind: "task", text: text.trim().replace(/\s+/g, " ") })}>Add as a task instead</button>
            )}
          </div>
        ) : (
          <div className="cmd-hints add-hints">{ADD_EXAMPLES.map((x) => <button type="button" key={x} className="cmd-hint" onClick={() => { setText(x); box.current?.focus(); }}>{x}</button>)}</div>
        )}
        <div className="log-foot">
          <span>Enter adds it · Shift+Enter for another line</span>
          <button type="submit" className="primary" id="add-save" disabled={!added || busy}>{busy ? "Adding…" : "Add"}</button>
        </div>
      </form>
    </div>
  );
}
