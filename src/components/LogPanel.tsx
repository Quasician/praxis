// The combined app's "+ Log" (switch on): a meal, a weigh-in or a session in a few words, from anywhere, without opening
// Progress. Each goes to Arete's engine as Arete's own screens would send it; Progress and "This morning" show it.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ACTIVITY_KINDS, type ActivityKind } from "../../arete/src/shared/types";
import { KG_PER_LB } from "../../arete/src/shared/logic";
import { minutesOf, slotAt, weightOf, type LogKind, type MealSlotName } from "../domain/logEntry";
import { ymd } from "../lib/dates";
import { areteOp, ENGINE_KEY } from "../data/areteEngine";
import { queryClient } from "../data/queries";
import { toast } from "../state/ui";

const KINDS: { id: LogKind; label: string }[] = [{ id: "meal", label: "Meal" }, { id: "weight", label: "Weigh-in" }, { id: "session", label: "Session" }];
const SLOTS: MealSlotName[] = ["breakfast", "lunch", "dinner", "snack"];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const SESSION_KINDS = ACTIVITY_KINDS.filter((k) => k !== "read");

export function LogPanel({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<LogKind>("meal");
  const [text, setText] = useState("");
  const [slot, setSlot] = useState<MealSlotName>(() => slotAt(new Date()));
  const [activity, setActivity] = useState<ActivityKind>("lift");
  const [minutes, setMinutes] = useState("");
  const [busy, setBusy] = useState(false);
  const settings = useQuery({ queryKey: ["areteSettings"], queryFn: () => areteOp("getSettings"), staleTime: 5 * 60_000 });
  const units = settings.data?.units ?? "lb";

  const weight = kind === "weight" ? weightOf(text, units) : null;
  const mins = kind === "session" ? minutesOf(minutes) : null;
  const ok = kind === "meal" ? text.trim().length >= 2 : kind === "weight" ? weight !== null : mins !== null;

  const save = async () => {
    if (!ok || busy) return;
    setBusy(true);
    const date = ymd(new Date());
    try {
      if (kind === "meal") {
        const meal = await areteOp("addMeal", { date, slot, description: text.trim().slice(0, 500), portion: "normal" });
        onClose();
        toast(`${cap(slot)} logged. Estimating it…`);
        const est = await areteOp("estimateMeal", meal.id).catch(() => null);
        toast(est?.kcal != null ? `${cap(slot)}: about ${Math.round(est.kcal)} kcal${est.proteinG != null ? `, ${Math.round(est.proteinG)} g protein` : ""}.`
          : `${cap(slot)} logged. Claude couldn't estimate it; try again in Progress › Food.`);
      } else if (kind === "weight" && weight !== null) {
        await areteOp("addWeight", { date, kg: units === "lb" ? weight * KG_PER_LB : weight });
        onClose();
        toast(`Weigh-in logged: ${weight} ${units}.`);
      } else if (kind === "session" && mins !== null) {
        await areteOp("addActivity", { kind: activity, date, title: text.trim().slice(0, 120) || null, durationSec: mins * 60 });
        onClose();
        toast(`${cap(activity)} logged: ${mins} minutes.`);
      }
    } catch (e) {
      toast(`Couldn't log that: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ENGINE_KEY });
      void queryClient.invalidateQueries({ queryKey: ["areteMorning"] });
    }
  };

  return (
    <div className="log-panel" id="log-panel" role="dialog" aria-label="Log something" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className="log-head"><h3>Log something</h3><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>✕</button></div>
      <div className="log-kinds" role="tablist">
        {KINDS.map((k) => <button type="button" role="tab" key={k.id} data-kind={k.id} className={`log-kind ${k.id === kind ? "on" : ""}`} onClick={() => { setKind(k.id); setText(""); }}>{k.label}</button>)}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {kind === "meal" && <>
          <input className="log-input" id="log-text" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="What you ate, in your own words" aria-label="What you ate" />
          <div className="log-row">
            <select id="log-slot" value={slot} onChange={(e) => setSlot(e.target.value as MealSlotName)} aria-label="Meal">{SLOTS.map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select>
            <span className="log-note">Claude estimates the calories and protein.</span>
          </div>
        </>}
        {kind === "weight" && <div className="log-row">
          <input className="log-input" id="log-text" autoFocus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder={units === "lb" ? "181.4" : "82.3"} aria-label="Weight" />
          <span className="log-unit">{units}</span>
        </div>}
        {kind === "session" && <>
          <div className="log-row">
            <select id="log-activity" value={activity} onChange={(e) => setActivity(e.target.value as ActivityKind)} aria-label="Kind">{SESSION_KINDS.map((k) => <option key={k} value={k}>{cap(k)}</option>)}</select>
            <input className="log-input" id="log-minutes" autoFocus value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="Minutes, e.g. 45" aria-label="How long" />
          </div>
          <input className="log-input" id="log-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="A note (optional)" aria-label="Note" />
        </>}
        <div className="log-foot">
          <span>Shows in Progress{kind === "meal" ? " › Food" : kind === "weight" ? " › Body" : " › Training"}.</span>
          <button type="submit" className="primary" id="log-save" disabled={!ok || busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </div>
  );
}
