// 6.15 Two routines instead of seven. The morning: welcome back after days away (when tasks piled up), then plan the
// day and pick its must-dos, in one panel. Sunday: look back on the week, read the letter, plan next week and tidy up
// the backlog, one step after another in one panel. The old pieces (review, letter, backlog, fresh start) are steps
// now: asking for one of them opens its routine at that step (state/ui.ts).
import { useEffect, type ReactNode } from "react";
import { reviewDue } from "../domain/review";
import { targetWeek, weekKey } from "../domain/week";
import type { Config } from "../lib/types";
import { useData } from "../data/useData";
import { toast, useUi } from "../state/ui";
import { StepDone, useStepDone } from "./routineStep";
import { Dialog } from "./common";
import { ReviewBody } from "./ReviewDialog";
import { LetterBody, latestLetter } from "./Rewards";
import { BacklogBody } from "./BacklogDialog";
import { Icon } from "./Icon";

export const SUNDAY_STEPS = [
  { id: "look", label: "Look back" },
  { id: "letter", label: "Your letter" },
  { id: "plan", label: "Plan the week" },
  { id: "tidy", label: "Tidy up" },
] as const;
export type SundayStep = (typeof SUNDAY_STEPS)[number]["id"];

/** Sunday is waiting: the review is due, or this week's letter hasn't been read. */
export function sundayDue(config: Config | undefined, now = new Date()): boolean {
  if (!config) return false;
  const l = latestLetter(config);
  return reviewDue(config.reviews, now) || (!!l && !l.read && now.getTime() - Date.parse(l.at) < 2 * 864e5);
}

export function SundayDialog() {
  return <Dialog name="sunday" id="sunday-dialog" className="sunday-dialog"><SundayFlow /></Dialog>;
}

function SundayFlow() {
  const step = useUi((s) => s.sundayStep);
  const close = useUi((s) => s.closeDialog);
  const at = Math.max(0, SUNDAY_STEPS.findIndex((s) => s.id === step));
  const go = (i: number) => useUi.setState({ sundayStep: SUNDAY_STEPS[i]?.id ?? "look" });
  const next = () => {
    if (at < SUNDAY_STEPS.length - 1) { go(at + 1); return; }
    close("sunday");
    useUi.getState().setView("day");
    toast("Your week is set. Each morning picks the times.");
  };
  const body: Record<SundayStep, ReactNode> = { look: <ReviewBody />, letter: <LetterBody />, plan: <PlanWeekStep />, tidy: <BacklogBody /> };
  const id = SUNDAY_STEPS[at]?.id ?? "look";
  return (
    <div className="routine" id="sunday" data-step={id}>
      <ol className="routine-steps" id="routine-steps" aria-label="Steps">
        {SUNDAY_STEPS.map((s, i) => (
          <li key={s.id}><button type="button" className={`rs-step${i === at ? " on" : i < at ? " done" : ""}`} data-step={s.id} aria-current={i === at ? "step" : undefined} onClick={() => go(i)}>
            <span className="rs-n">{i < at ? <Icon name="check" bold /> : i + 1}</span>{s.label}</button></li>
        ))}
      </ol>
      <StepDone.Provider value={next}>
        <div className="routine-body" key={id}>{body[id]}</div>
      </StepDone.Provider>
      <div className="routine-foot">
        {at > 0 && <button type="button" className="ghost-btn" id="routine-back" onClick={() => go(at - 1)}>Back</button>}
        <span className="spacer" />
        <button type="button" className="link-btn" id="routine-skip" onClick={next}>{at < SUNDAY_STEPS.length - 1 ? "Skip this step" : "Finish"}</button>
      </div>
    </div>
  );
}

/** Next week's draft is on the board beside the panel: drag things between days, accept it there, then go on. */
function PlanWeekStep() {
  const { cfg } = useData();
  const done = useStepDone();
  const setView = useUi((s) => s.setView);
  useEffect(() => { setView("week"); }, [setView]);
  const planned = cfg.lastWeekPlan === weekKey(targetWeek());
  return (
    <div className="routine-plan" id="sunday-plan">
      <h2>Plan the week</h2>
      <p className="dialog-sub">{planned
        ? "Next week is already planned. Look over the board beside this, and move anything that doesn't sit right."
        : "Next week's draft is on the board beside this. Drag tasks between days, then press Accept on the board."} You pick the times each morning.</p>
      <div className="dialog-actions"><span className="spacer" /><button type="button" className="primary" id="sunday-plan-done" onClick={() => done("sunday")}>Next: tidy up</button></div>
    </div>
  );
}
