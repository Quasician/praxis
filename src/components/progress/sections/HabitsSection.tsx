// Progress → Habits in Praxis's own look (6.9): every habit's last four weeks as a grid and its strength first, then
// Arete's own Habits page (today, keeping, forming, up next, the review, formed, wins, and the habit form), dressed in
// Praxis's look, so nothing it does is lost.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { toLocalDate } from "../../../../arete/src/shared/logic";
import { habitStatus } from "../../../../arete/src/shared/habits";
import type { Activity } from "../../../../arete/src/shared/types";
import { api, keys, useSettings } from "../../../../arete/src/renderer/src/api";
import { HabitsPage } from "../../../../arete/src/renderer/src/pages/HabitsPage";
import { habitCells } from "../../../domain/progressOverview";
import { ChartCard, Empty, SectionHead, Stat, Stats } from "./kit";

const ALL = "1900-01-01";
const NONE: Activity[] = [];
const SAYS = { full: "kept", minimum: "the minimum", missed: "missed", off: "not planned", today: "today, still open" } as const;
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function HabitsSection({ theme }: { theme: string }) {
  const today = toLocalDate(new Date());
  const settings = useSettings().data;
  const activities = useQuery({ queryKey: keys.activities(ALL, today), queryFn: () => api.listActivities(ALL, today) }).data ?? NONE;
  const statuses = useMemo(() => (settings?.habits ?? []).filter((h) => h.active && !h.queued).map((h) => habitStatus(h, activities, today))
    .sort((a, b) => b.strength - a.strength || a.habit.name.localeCompare(b.habit.name)), [settings, activities, today]);
  const due = statuses.filter((s) => s.todayScheduled);
  const done = due.filter((s) => s.todayLevel !== "none").length;
  const kept = statuses.reduce((n, s) => n + s.kept28, 0), sched = statuses.reduce((n, s) => n + s.scheduled28, 0);
  const formed = statuses.filter((s) => s.stage === "formed").length;
  const slipping = statuses.filter((s) => s.missStreak >= 2).length;

  return (
    <div className="pvs" id="pvs-habits">
      <SectionHead title="Habits" sub="Each habit is an if-then plan with a full and a minimum version; the minimum still counts. Four weeks at a glance first, then today and everything you can change." />
      <Stats id="pvs-habit-stats">
        <Stat value={due.length ? `${done} of ${due.length}` : "–"} label="done today" />
        <Stat value={sched ? `${Math.round((kept / sched) * 100)}%` : "–"} label={`of planned days kept, 4 weeks (${kept} of ${sched})`} />
        <Stat value={String(formed)} label={`formed, of ${statuses.length}`} />
        <Stat value={String(slipping)} tone={slipping ? "warn" : undefined} label="missed twice or more in a row" />
      </Stats>
      <ChartCard wide id="pvs-habit-grid" title="Four weeks, habit by habit" how="A square a day: green kept, lighter the minimum, orange missed, blank not planned. Strongest first, with each one's strength.">
        {statuses.length ? (
          <div className="pvs-hgrid">
            {statuses.map((s) => (
              <div key={s.habit.id} className="pvs-hgrid-row">
                <span className="pvs-hgrid-name" title={s.habit.name}>{s.habit.name}</span>
                <span className="pvs-hgrid-days">
                  {habitCells(s.days, today).map((c) => <i key={c.date} className={c.cell} title={`${day(c.date)}: ${SAYS[c.cell]}`} />)}
                </span>
                <span className="pvs-hgrid-meter" title={`${Math.round(s.strength * 100)}% strong, ${s.stage}`}><i className={s.stage} style={{ width: `${Math.max(3, s.strength * 100)}%` }} /></span>
                <b>{Math.round(s.strength * 100)}%</b>
                <span className="pvs-hgrid-stage">{s.stage}</span>
              </div>
            ))}
          </div>
        ) : <Empty>No habits yet. Give a recurring Todoist task the @habit label, or add one below.</Empty>}
      </ChartCard>
      <div className="arete-scope pvs-embed pvs-embed-page pvs-habits-page" data-arete-theme={theme}><HabitsPage /></div>
    </div>
  );
}
