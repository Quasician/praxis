// 6.4 Time away: the days you're away (they plan as days off and your streaks step over them) and, with Arete in Praxis,
// which habits rest meanwhile (no misses; all of them unless you untick some). One stay at a time.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, ymd } from "../lib/dates";
import { useUi, toast } from "../state/ui";
import { useData } from "../data/useData";
import { useNow } from "./useNow";
import { Dialog } from "./common";
import { areteOp, useAreteEngine } from "../data/areteEngine";
import { ARETE_SETTINGS, endAway, setAway } from "../data/away";
import { currentStay, stayLabel, stayProblem } from "../domain/away";
import { sickOn } from "../domain/sick";
import { takeSickDay } from "../data/sick";

export function AwayDialog() {
  return (
    <Dialog name="away" id="away-dialog" className="away-dialog">
      <AwayForm />
    </Dialog>
  );
}

function AwayForm() {
  const { cfg, config, today: todayTasks } = useData();
  const close = useUi((s) => s.closeDialog);
  const today = ymd(useNow());
  const stay = currentStay(cfg, today);
  const on = useAreteEngine().mode === "on";
  const settings = useQuery({ queryKey: ARETE_SETTINGS, queryFn: () => areteOp("getSettings"), enabled: on, staleTime: 5 * 60_000 });
  const habits = (settings.data?.habits ?? []).filter((h) => h.active && !h.queued);
  const [from, setFrom] = useState(stay?.from ?? ymd(addDays(new Date(), 1)));
  const [to, setTo] = useState(stay?.to ?? ymd(addDays(new Date(), 7)));
  // Every habit rests until you untick one; a stay already set keeps its own choice.
  const [picked, setPicked] = useState<Set<string> | null>(() => (stay ? new Set(stay.habits) : null));
  const rests = (id: string) => (picked ? picked.has(id) : true);
  const toggle = (id: string, yes: boolean) => setPicked((s) => {
    const n = new Set(s ?? habits.map((h) => h.id));
    if (yes) n.add(id); else n.delete(id);
    return n;
  });
  const [busy, setBusy] = useState(false);
  const problem = stayProblem(from, to, today);

  const save = async () => {
    if (problem || busy) return;
    setBusy(true);
    try {
      await setAway({ from, to, habits: habits.filter((h) => rests(h.id)).map((h) => h.id) });
      close("away");
      toast(`Away ${stayLabel({ from, to })}. Those days plan as days off${on ? " and your habits rest" : ""}.`);
    } catch (e) { toast(`Couldn't save your time away: ${(e as Error).message}`); }
    finally { setBusy(false); }
  };
  const end = async () => {
    setBusy(true);
    try { await endAway(); close("away"); toast(stay && stay.from <= today ? "Welcome back. Today plans as usual." : "Time away called off."); }
    catch (e) { toast(`Couldn't change your time away: ${(e as Error).message}`); }
    finally { setBusy(false); }
  };

  return (
    <form className="help-form away-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2>Sick day or time away</h2>
      {!sickOn(config, today) && (
        <div className="away-sick">
          <span>Not well today? The plan is cleared, today's tasks move to the coming days, reminders stay quiet and your streaks wait.</span>
          <button type="button" className="ghost-btn" id="sick-btn" disabled={busy} onClick={() => { close("away"); void takeSickDay(todayTasks); }}>Take a sick day</button>
        </div>
      )}
      <h3 className="away-h">Time away</h3>
      <p className="dialog-sub">The days you're away plan as days off, without work hours, and they don't count against your streaks.</p>
      <div className="away-dates">
        <label>First day <input type="date" id="away-from" value={from} min={today} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Last day <input type="date" id="away-to" value={to} min={from || today} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {on && habits.length > 0 && (
        <fieldset className="away-habits" id="away-habits">
          <legend>Habits that rest (no misses)</legend>
          {habits.map((h) => (
            <label key={h.id}>
              <input type="checkbox" checked={rests(h.id)} onChange={(e) => toggle(h.id, e.target.checked)} />
              {h.name}
            </label>
          ))}
        </fieldset>
      )}
      {problem && <p className="dialog-sub" id="away-problem">{problem}</p>}
      <div className="dialog-actions">
        {stay && <button type="button" className="ghost-btn" id="away-end" disabled={busy} onClick={() => void end()}>{stay.from <= today ? "I'm back" : "Call it off"}</button>}
        <span className="spacer" />
        <button type="button" className="ghost-btn" onClick={() => close("away")}>Cancel</button>
        <button type="submit" className="primary" id="away-save" disabled={!!problem || busy}>{stay ? "Save" : "Set time away"}</button>
      </div>
    </form>
  );
}
