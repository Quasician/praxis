// Progress → Training in Praxis's own look (6.9): this week against the plan and twelve weeks of minutes first, then
// Arete's four parts (Log, Strength, Cardio, Plan) with their charts, and what you set (the weekly active-minutes goal,
// strength goals and the block, the weekly plan, the program, typical lengths) in its own panel at the foot. The cards
// are Arete's own (arete/src/renderer/src/pages), dressed in Praxis's look, so nothing they do is lost.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { toLocalDate, weekStartOf } from "../../../../arete/src/shared/logic";
import { isTraining, type Activity } from "../../../../arete/src/shared/types";
import { api, errorText, keys, useSettings } from "../../../../arete/src/renderer/src/api";
import { useUi, type TrainingTab } from "../../../../arete/src/renderer/src/store";
import { ActivityLog, RowingPaceCard } from "../../../../arete/src/renderer/src/pages/ActivityPage";
import { AerobicCard, MinutesCard, StrengthCard } from "../../../../arete/src/renderer/src/pages/ProgressPage";
import { StrengthGoals } from "../../../../arete/src/renderer/src/pages/GoalsPage";
import { ActiveGoalCard, PlanCard, ProgramCard, TypicalMinutesCard } from "../../../../arete/src/renderer/src/pages/SettingsPage";
import { hm, trainingWeeks } from "../../../domain/progressOverview";
import { ChartCard, CountBars, GoalsLink, GoalsPanel, SectionHead, Segmented, Stat, Stats } from "./kit";

const ALL = "1900-01-01";
const GOALS = "pvs-training-goals";
const NONE: Activity[] = [];
const TABS: { value: TrainingTab; label: string; about: string; goals: string }[] = [
  { value: "log", label: "Log", about: "What you did, and your active minutes against your weekly goal.", goals: "Your weekly active minutes" },
  { value: "strength", label: "Strength", about: "Your lifts over time, and the progression Arete writes into Hevy.", goals: "Strength goals and the block" },
  { value: "cardio", label: "Cardio", about: "Rowing pace and your estimated VO2max from Concept2 tests.", goals: "" },
  { value: "plan", label: "Plan", about: "What you plan on each day, the training program, and how long a session usually takes.", goals: "Your plan" },
];
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function TrainingSection({ theme }: { theme: string }) {
  const today = toLocalDate(new Date());
  const settings = useSettings().data;
  const { trainingTab: tab, setTrainingTab } = useUi();
  const activities = useQuery({ queryKey: keys.activities(ALL, today), queryFn: () => api.listActivities(ALL, today) });
  const all = activities.data ?? NONE;
  const weights = useQuery({ queryKey: keys.weights(ALL, today), queryFn: () => api.listWeights(ALL, today), enabled: tab === "cardio" });
  const current = TABS.find((t) => t.value === tab) ?? TABS[0];
  const weeks = useMemo(() => trainingWeeks(all.map((a) => ({ date: a.date, durationSec: a.durationSec, training: isTraining(a.kind) })), today), [all, today]);
  const monday = weekStartOf(today);
  const week = all.filter((a) => isTraining(a.kind) && a.date >= monday);
  const planned = (settings?.plan ?? []).reduce((n, kinds) => n + kinds.length, 0);
  const thisWeek = weeks.at(-1)?.n ?? 0;
  const goal = settings?.activeMinutesGoal ?? null;
  const avg = weeks.slice(0, -1).filter((w) => w.n > 0);
  const program = settings?.program ?? null;

  return (
    <div className="pvs" id="pvs-training">
      <SectionHead title="Training" sub={<>{current?.about} {current?.goals ? <GoalsLink to={GOALS}>{current.goals}</GoalsLink> : null}</>}>
        <Segmented label="Part" options={TABS} value={tab} onChange={setTrainingTab} />
      </SectionHead>
      {activities.error && <p className="pvs-error">{errorText(activities.error)}</p>}

      <Stats id="pvs-training-stats">
        <Stat value={planned ? `${week.length} of ${planned}` : String(week.length)} label="sessions this week" />
        <Stat value={hm(thisWeek)} tone={goal ? (thisWeek >= goal ? "ok" : undefined) : undefined} label={goal ? `active this week, of ${hm(goal)}` : "active this week"} />
        <Stat value={avg.length ? hm(avg.reduce((n, w) => n + w.n, 0) / avg.length) : "–"} label="a week, the weeks before" />
        <Stat value={String(weeks.reduce((n, w) => n + w.sessions, 0))} label="sessions in 12 weeks" />
        {program ? <Stat value={program.name} label={`from ${short(program.start)}, ${program.weeks} weeks`} /> : null}
      </Stats>

      <ChartCard wide id="pvs-training-weeks" title="Active minutes, week by week" how={goal ? `The last 12 weeks; green where you reached your ${hm(goal)} goal (dashed).` : "The last 12 weeks."}>
        <CountBars items={weeks} label={short} every={2} goal={goal} say={(n) => (n >= 60 ? hm(n).replace(" 00m", "h") : `${n}m`)} name="Active minutes each week" height={150} />
      </ChartCard>

      {settings && (
        <div className="arete-scope pvs-embed" data-arete-theme={theme}>
          {tab === "log" ? (
            <div className="pvs-embed-grid">
              <div><MinutesCard activities={all} settings={settings} today={today} /></div>
              <div><ActivityLog /></div>
            </div>
          ) : tab === "strength" ? (
            <StrengthCard activities={all} settings={settings} />
          ) : tab === "cardio" ? (
            <div className="pvs-embed-grid">
              <div><RowingPaceCard /></div>
              <div><AerobicCard activities={all} weights={weights.data ?? []} settings={settings} /></div>
            </div>
          ) : null}
        </div>
      )}

      {settings && current?.goals && (
        <GoalsPanel id={GOALS} title={current.goals}>
          <div className="arete-scope pvs-embed" data-arete-theme={theme}>
            {tab === "log" ? <ActiveGoalCard settings={settings} />
              : tab === "strength" ? <StrengthGoals />
              : (
                <div className="pvs-embed-grid">
                  <div><PlanCard plan={settings.plan} /></div>
                  <div><ProgramCard program={settings.program} /><TypicalMinutesCard settings={settings} /></div>
                </div>
              )}
          </div>
        </GoalsPanel>
      )}
    </div>
  );
}
