import { useEffect, useMemo } from "react";
import { EMPTY_SKY, GOAL_KIND_NAMES, GOALS_REGION, mergeSky, type ConstellationView, type StarView } from "../domain/sky";
import type { SkyGoalKind } from "../../arete/src/shared/skyGoals";
import type { ProgressSection } from "../domain/progressSections";
import { openProgressAt } from "./progress/ProgressZoom";
import { parseDue, startOfToday } from "../lib/dates";
import { isMilestone } from "../lib/tasks";
import type { Task } from "../lib/types";
import { doToday, updateConfig } from "../data/actions";
import { useActive, useCompleted } from "../data/queries";
import { useData } from "../data/useData";
import { wake } from "../data/review";
import { Icon } from "./Icon";

const fmtDate = (iso?: string | null) => (iso ? new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso).toLocaleDateString([], { month: "short", day: "numeric" }) : "");
const dayWord = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/** Where each kind of goal is kept in Progress. */
const GOAL_SECTION: Record<SkyGoalKind, ProgressSection> = { lift: "training", weight: "body", reading: "reading", habit: "habits", sleep: "sleep" };
/** What a star's hover says: a project's step, or a step on the way to a goal. */
export function starTip(c: ConstellationView, s: StarView): string {
  if (c.goal) return s.lit ? (s.done && c.goal.kind !== "sleep" ? `Reached ${fmtDate(s.done)}` : c.goal.kind === "sleep" ? "At your goal" : "Reached") : c.goal.kind === "sleep" ? "Short of your goal" : "Still to come";
  return s.lit ? `Done ${fmtDate(s.done)}` : s.next ? (s.today ? "Next step · on today" : "Next step") : s.today ? "On today" : "To do";
}
/** A click on a region's name: an area opens; your goals open Progress. */
export function regionClick(id: string | undefined, onArea: (id: string) => void) {
  if (id === GOALS_REGION.id) openProgressAt("habits");
  else onArea(id || "other");
}

/** Keeps the saved sky in step with Todoist, and returns it. */
export function useSkyRecord() {
  const { config, connected } = useData();
  const activeQ = useActive(connected), completedQ = useCompleted(connected);
  const ready = !!config && activeQ.isSuccess && completedQ.isSuccess;
  const areas = config?.areas || [];
  const merged = useMemo(() => (ready ? mergeSky(config?.sky, activeQ.data!, completedQ.data!, areas) : config?.sky || EMPTY_SKY),
    [ready, config?.sky, activeQ.data, completedQ.data, areas]);
  useEffect(() => {
    if (!ready || merged === (config?.sky || EMPTY_SKY)) return;
    updateConfig((c) => ({ ...c, sky: mergeSky(c.sky, activeQ.data!, completedQ.data!, c.areas || []) })).catch(() => undefined);
  }, [ready, merged]); // eslint-disable-line react-hooks/exhaustive-deps
  return { sky: merged, active: activeQ.data || [], ready };
}

export function nextAndToday(active: Task[]) {
  const nextIds = new Map<string, string>(), todayIds = new Set<string>();
  const tonight = +startOfToday() + 864e5;
  for (const m of active.filter(isMilestone)) {
    const steps = active.filter((t) => t.parent_id === m.id).sort((a, b) => (a.child_order ?? 0) - (b.child_order ?? 0));
    if (steps[0]) nextIds.set(m.id, steps[0].id);
    for (const s of steps) { const d = parseDue(s.due); if (d && +d.d < tonight) todayIds.add(s.id); }
  }
  return { nextIds, todayIds };
}

export function Picked({ c, active, right, onClose }: { c: ConstellationView; active: Task[]; right: boolean; onClose: () => void }) {
  if (c.goal) return <GoalCard c={c} right={right} onClose={onClose} />;
  const next = c.nextStep && active.find((t) => t.id === c.nextStep!.id);
  return (
    <div className={`sky-card ${right ? "right" : ""}`} id="sky-card" onClick={(e) => e.stopPropagation()} style={{ "--c": c.color } as React.CSSProperties}>
      <button className="sky-card-x" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      <span className="sky-card-area">{c.finished ? "Finished" : c.areaName || "Project"}</span>
      <h3>{c.name}</h3>
      <p className="sky-card-sub">
        {c.lit} of {c.total} stars lit
        {c.finished ? ` · finished ${fmtDate(c.finished)}` : c.target ? ` · ${c.late ? `${dayWord(-(c.daysLeft || 0))} past its deadline` : c.daysLeft === 0 ? "due today" : `due ${fmtDate(c.target)}, in ${dayWord(c.daysLeft || 0)}`}` : ""}
      </p>
      {!c.finished && c.standing !== "resting" && <p className={`sky-card-pace${c.pace?.behind ? " behind" : ""}`} id="sky-card-pace">{c.pace
        ? <>At the pace you've been finishing its tasks, it finishes around <b>{c.pace.when}</b>{c.pace.behind ? ", well past its deadline." : "."}</>
        : "A finish date shows here once two of its tasks are done."}</p>}
      {c.legend && <p className="sky-card-legend" id="sky-legend-line">{c.legend}</p>}
      {c.standing === "resting" && <p className="sky-card-quiet" id="sky-card-quiet">Set down in a weekly review. It stays out of your plans until you pick it back up.</p>}
      {(c.standing === "stalled" || c.standing === "quiet") && <p className="sky-card-quiet" id="sky-card-quiet">No star lit in {dayWord(c.quiet)}{c.standing === "stalled" ? ". It has faded; lighting one brings it back." : "."}</p>}
      <ol className="sky-steps">
        {c.stars.map((s) => (
          <li key={s.id} className={s.lit ? "lit" : s.next ? "next" : ""}>
            <span className="dot" />{s.title}
            {s.lit ? <small>{fmtDate(s.done)}</small> : s.today ? <small>today</small> : null}
          </li>
        ))}
      </ol>
      {c.standing === "resting"
        ? <button className="primary" id="sky-wake" onClick={() => wake(c.id)}>Pick it back up</button>
        : next && !c.nextStep!.today && <button className="primary" id="sky-do-today" onClick={() => doToday(next)}>Do the next step today</button>}
    </div>
  );
}

/** One of your goals: where it stands, its stars, and the way to where it is kept in Progress. */
function GoalCard({ c, right, onClose }: { c: ConstellationView; right: boolean; onClose: () => void }) {
  const g = c.goal!;
  return (
    <div className={`sky-card ${right ? "right" : ""}`} id="sky-card" data-goal={g.kind} onClick={(e) => e.stopPropagation()} style={{ "--c": c.color } as React.CSSProperties}>
      <button className="sky-card-x" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      <span className="sky-card-area">{c.finished ? "Reached" : GOAL_KIND_NAMES[g.kind]}</span>
      <h3>{c.name}</h3>
      <p className="sky-card-sub">
        {g.line}
        {c.finished ? ` · reached ${fmtDate(c.finished)}` : c.target ? ` · ${c.late ? `${dayWord(-(c.daysLeft || 0))} past its date` : c.daysLeft === 0 ? "due today" : `by ${fmtDate(c.target)}, in ${dayWord(c.daysLeft || 0)}`}` : ""}
      </p>
      <ol className="sky-steps">
        {c.stars.map((s) => (
          <li key={s.id} className={s.lit ? "lit" : ""}>
            <span className="dot" />{s.title}
            {s.lit && s.done && g.kind !== "sleep" ? <small>{fmtDate(s.done)}</small> : null}
          </li>
        ))}
      </ol>
      <button className="primary" id="sky-goal-open" onClick={() => openProgressAt(GOAL_SECTION[g.kind])}>Open in Progress</button>
    </div>
  );
}
