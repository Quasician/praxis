// Preview: one box for everything Arete used to log on its own screens. Typed in plain words; Claude sorts it.
import { useState } from "react";
import { useUi } from "../state/ui";

const KINDS = ["Meal", "Weigh-in", "Session", "Pages read"] as const;

export function LogPanel() {
  const close = () => useUi.getState().setLogOpen(false);
  const [text, setText] = useState("chicken burrito bowl for lunch");
  const [kind, setKind] = useState<(typeof KINDS)[number]>("Meal");
  return (
    <div className="log-panel" id="log-panel" role="dialog" aria-label="Log something">
      <div className="log-head"><h3>Log something</h3><button type="button" className="icon-btn" aria-label="Close" onClick={close}>✕</button></div>
      <p className="log-sub">A meal, a weigh-in, a session or pages read, in your own words.</p>
      <input className="log-input" value={text} onChange={(e) => setText(e.target.value)} aria-label="What happened" />
      <div className="log-kinds">{KINDS.map((k) => <button type="button" key={k} className={`log-kind ${k === kind ? "on" : ""}`} onClick={() => setKind(k)}>{k}</button>)}</div>
      <div className="log-guess"><b>Lunch</b> · about 640 kcal · 42 g protein</div>
      <div className="log-foot"><span>Shows in Progress → Food, and in today's numbers.</span><button type="button" className="primary" onClick={close}>Save</button></div>
    </div>
  );
}
