// Progress → Reading in Praxis's own look (6.8): where the plan stands and the charts first (the rounds on a timeline,
// books finished a month, reading sessions a week), then the plan and the habit to work with, set apart at the foot:
// now reading, a line worth keeping, every round with its tools and search, and the book form. Those are Arete's own
// (arete/src/renderer/src/pages/ReadingPage.tsx), dressed in Praxis's look, so none of what they do is lost.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toLocalDate, weekStartOf } from "../../../../arete/src/shared/logic";
import { habitStatus } from "../../../../arete/src/shared/habits";
import { api, errorText, keys, useInvalidate, useSettings } from "../../../../arete/src/renderer/src/api";
import { BookEditor, KeepLine, NowReading, PlanCard, TrackCard, type Editing } from "../../../../arete/src/renderer/src/pages/ReadingPage";
import { StrengthRow, TodayCard } from "../../../../arete/src/renderer/src/pages/HabitsPage";
import { booksByMonth, readingTimeline, sessionsByWeek } from "../../../domain/progressOverview";
import { ChartCard, CountBars, Empty, GoalsPanel, Grid, SectionHead, Stat, Stats } from "./kit";

const ALL = "1900-01-01";
const PLAN = "pvs-reading-plan";
const month = (key: string) => new Date(`${key}-15T12:00:00`).toLocaleDateString("en-US", { month: "short" });
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function ReadingSection({ onHabits, theme }: { onHabits: () => void; theme: string }) {
  const today = toLocalDate(new Date());
  const settings = useSettings().data;
  const view = useQuery({ queryKey: ["reading"], queryFn: () => api.readingPlan(), staleTime: 5 * 60_000 });
  const activities = useQuery({ queryKey: keys.activities(ALL, today), queryFn: () => api.listActivities(ALL, today) });
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [lastChange, setLastChange] = useState<string | null>(null);
  const invalidate = useInvalidate();
  async function refresh() {
    setRefreshing(true);
    try { await api.readingPlan(true); invalidate("reading"); } finally { setRefreshing(false); }
  }

  const habit = settings?.habits.find((h) => h.kind === "read" && !h.queued) ?? null;
  const status = useMemo(() => (habit ? habitStatus(habit, activities.data ?? [], today) : null), [habit, activities.data, today]);
  const sessions = useMemo(() => (activities.data ?? []).filter((a) => a.kind === "read").map((a) => a.date), [activities.data]);
  const thisWeek = sessions.filter((d) => d >= weekStartOf(today)).length;
  const recovery = !!settings?.recoveryUntil && today <= settings.recoveryUntil;
  const plan = view.data?.plan ?? null;
  const timeline = useMemo(() => readingTimeline(plan, today), [plan, today]);
  const months = useMemo(() => booksByMonth((plan?.finished ?? []).flatMap((b) => (b.finished ? [b.finished] : [])), today), [plan, today]);
  const weeks = useMemo(() => sessionsByWeek(sessions, today), [sessions, today]);
  const lastYear = months.reduce((n, m) => n + m.n, 0);
  const cur = plan?.current ?? null;

  return (
    <div className="pvs" id="pvs-reading">
      <SectionHead title="Reading" sub={<>The habit is the sessions; the plan is the books, one Todoist task each in {view.data?.project ?? "Reading List"}. Finishing a book is ticking its task, here or in Todoist.</>}>
        {view.data?.connected && <button type="button" className="pvs-btn" id="pvs-add-book" onClick={() => setEditing({})}>Add a book</button>}
        <button type="button" className="pvs-btn ghost" onClick={() => void refresh()} disabled={refreshing}>{refreshing ? "Refreshing…" : "Refresh from Todoist"}</button>
      </SectionHead>
      {view.error && <p className="pvs-error">{errorText(view.error)}</p>}

      <Stats id="pvs-reading-stats">
        <Stat value={plan ? `${plan.booksDone} of ${plan.booksInPlan}` : "–"} label="books in the plan read" />
        <Stat value={cur ? `Round ${cur.n}${plan?.total ? ` of ${plan.total}` : ""}` : plan?.booksInPlan ? "Done" : "–"} label={cur?.finishBy ? `finish by ${short(cur.finishBy)}` : "now"} />
        <Stat value={String(lastYear)} label="books finished in 12 months" />
        <Stat value={String(thisWeek)} label={`reading session${thisWeek === 1 ? "" : "s"} this week · ${sessions.length} in all`} />
        {status?.habit.active ? <Stat value={`${Math.round(status.strength * 100)}%`} label="habit strength" /> : null}
        {plan?.endsOn ? <Stat value={short(plan.endsOn)} label="the plan ends" /> : null}
      </Stats>

      <ChartCard wide id="pvs-reading-timeline" title="The plan, round by round" how="Each round from its start to its finish-by date; a block per book, green once read. The orange line is today.">
        {timeline ? (
          <div className="pvs-timeline">
            {timeline.rows.map((r) => (
              <div key={r.n} className={`pvs-tl-row ${r.state}`}>
                <span>Round {r.n}</span>
                <span className="pvs-tl-track">
                  <span className="pvs-tl-bar" style={{ left: `${r.from * 100}%`, width: `${Math.max(r.to - r.from, 0.02) * 100}%` }}
                    title={`Round ${r.n}${r.start ? `, from ${short(r.start)}` : ""}${r.finishBy ? `, finish by ${short(r.finishBy)}` : ""}: ${r.books.map((b) => b.title + (b.done ? " (read)" : "")).join(", ")}`}>
                    {r.books.map((b, i) => <i key={i} className={b.done ? "done" : ""} />)}
                  </span>
                  {timeline.today !== null && <span className="pvs-tl-today" style={{ left: `${timeline.today * 100}%` }}>{r === timeline.rows.at(-1) ? <span>Today</span> : null}</span>}
                </span>
              </div>
            ))}
            <div className="pvs-tl-axis"><span /><div><span>{short(timeline.from)}</span><span>{short(timeline.to)}</span></div></div>
          </div>
        ) : <Empty>{view.isLoading ? "Reading your plan…" : plan ? "The rounds need start and finish-by dates for a timeline." : "No reading plan yet: a Todoist project called Reading List, one task per book, “Round 1 of 6” in each description."}</Empty>}
      </ChartCard>

      <Grid>
        <ChartCard title="Books finished" how="Each month, the last year; off-plan books count too.">
          <CountBars items={months} label={month} name="Books finished each month" />
        </ChartCard>
        <ChartCard title="Reading sessions" how="Each week, the last 16, from your reading habit.">
          {sessions.length ? <CountBars items={weeks} label={short} every={4} name="Reading sessions each week" /> : <Empty>No sessions yet. Track your reading task as a habit below and each one counts.</Empty>}
        </ChartCard>
      </Grid>

      <GoalsPanel id={PLAN} title="Your plan and habit" sub={lastChange ?? "Add, move or change books, start a round early, reorder rounds, search the plan, and keep a line in the book's note."}>
        <div className="arete-scope pvs-embed pvs-embed-grid" data-arete-theme={theme}>
          <div>
            {status && status.habit.active ? (
              <>
                <TodayCard status={status} recovery={recovery} />
                <section className="card">
                  <h2>The habit</h2>
                  <StrengthRow status={status} today={today} onEdit={onHabits} />
                </section>
              </>
            ) : <TrackCard view={view.data} pausedName={habit && !habit.active ? habit.name : null} />}
            {view.data?.plan && <NowReading view={view.data} today={today} onEdit={setEditing} onChanged={setLastChange} />}
            {view.data?.plan && <KeepLine view={view.data} />}
          </div>
          <div>
            {view.data && <PlanCard view={view.data} today={today} onEdit={setEditing} lastChange={lastChange} onChanged={setLastChange} />}
          </div>
          {editing && view.data && <BookEditor view={view.data} today={today} editing={editing} onClose={() => setEditing(null)} onDone={(s) => { setLastChange(s); setEditing(null); }} />}
        </div>
      </GoalsPanel>
    </div>
  );
}
