// The proposed plan's banner over the day, and the check mark the day's blocks use.
import { fmtSpan } from "../lib/dates";
import { willpower } from "../lib/tasks";
import { plain } from "../lib/text";
import type { Task } from "../lib/types";
import { acceptPlan, discardPlan, proposePlan } from "../data/planActions";
import { useData } from "../data/useData";
import { unfitToMove } from "../domain/load";
import { useUi } from "../state/ui";

export const CheckIcon = ({ size = 10 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size}><path fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

export function PlanBanner() {
  const plan = useUi((s) => s.plan);
  const { cfg } = useData();
  if (!plan.active) return null;
  const mins = plan.items.reduce((s, it) => s + it.dur, 0);
  const deep = plan.items.filter((it) => willpower(it.task, cfg) === 3).length;
  return (
    <div id="plan-banner" className="plan-banner">
      <div className="plan-line">
        <div className="plan-text"><b>Proposed plan</b> · <span id="plan-committed">★ {plan.items.filter((it) => it.committed).length} committed</span>{plan.items.some((it) => !it.committed) ? ` + ${plan.items.filter((it) => !it.committed).length} bonus` : ""} · {fmtSpan(mins)}{deep ? ` · ${deep} deep-focus first` : " · hardest first"}</div>
        <div className="plan-actions">
          <button id="plan-discard" className="ghost-btn" onClick={discardPlan}>Discard</button>
          <button id="plan-reshuffle" className="ghost-btn" title="Try a different order within each willpower level" onClick={() => proposePlan(true)}>Reshuffle</button>
          <button id="plan-accept" className="primary" disabled={!plan.items.length} onClick={() => acceptPlan()}>Accept</button>
        </div>
      </div>
      {plan.unplaced.some((c) => !c.setAside) && <UnfitLine unfit={plan.unplaced.filter((c) => !c.setAside).map((c) => c.task)} off={cfg.moveUnfit === false} />}
      {plan.unplaced.some((c) => c.setAside) && <div className="plan-unplaced" id="plan-set-aside" title="On a low-energy day, Deep work without a tiny version isn't planned. It stays on today's list.">Deep work set aside for a fuller day: {plan.unplaced.filter((c) => c.setAside).slice(0, 6).map((c) => <span key={c.task.id}>{plain(c.task.content)}</span>)}</div>}
      {plan.unplaced.some((c) => c.window) && <div className="plan-hint" id="plan-window-wait">No room in its time window today: {plan.unplaced.filter((c) => c.window).map((c) => `${plain(c.task.content)} (${c.window})`).join(" · ")}.</div>}
      {plan.fillWhy && <div className="plan-hint" id="plan-fill-why">Lighter or fuller than usual: {plan.fillWhy}.</div>}
      <div className="plan-hint">★ = what you commit to; bonus blocks are only if you have energy left. Drag blocks to adjust, or onto the list to leave one out.</div>
    </div>
  );
}

/** 5.7: what didn't fit, split into what moves to a day with room when you accept and what stays on today. */
function UnfitLine({ unfit, off }: { unfit: Task[]; off: boolean }) {
  const moving = off ? [] : unfitToMove(unfit);
  const staying = unfit.filter((t) => !moving.includes(t));
  const names = (ts: typeof unfit) => <>{ts.slice(0, 6).map((t) => <span key={t.id}>{plain(t.content)}</span>)}{ts.length > 6 && <span>+{ts.length - 6} more</span>}</>;
  return (
    <>
      {moving.length > 0 && <div className="plan-unplaced" id="plan-unfit-moves" title="Each goes to a day this week with room; one with no room this week asks you: today or next week. A task that keeps not fitting ends up in triage.">Didn't fit, moves to a day with room this week when you accept: {names(moving)}</div>}
      {staying.length > 0 && <div className="plan-unplaced" id="plan-unfit-stays">{off ? "Didn't fit today" : "Didn't fit, stays on today"}: {names(staying)}</div>}
    </>
  );
}
