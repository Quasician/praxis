// Progress → Sleep in Praxis's own look (6.8): last night and what it means for today, the range's numbers, then the
// charts (time asleep, HRV, when you fell asleep and woke, by night of the week, week by week), the nights one by one,
// and the three sleep goals in their own panel at the foot. Everything Arete's Sleep page had; its rules are Arete's
// (arete/src/shared/sleepStats.ts, readiness.ts, sleep.ts) and its charts are Arete's own.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, toLocalDate, weekStartOf } from "../../../../arete/src/shared/logic";
import { hm, readiness, type Night } from "../../../../arete/src/shared/readiness";
import { clockText, nightHours } from "../../../../arete/src/shared/targets";
import { afterTraining, byBedtimeDay, sleepGoalProgress, sleepSummary } from "../../../../arete/src/shared/sleepStats";
import { recentSleep, weeklySleep } from "../../../../arete/src/shared/sleep";
import type { Activity, PublicSettings } from "../../../../arete/src/shared/types";
import { BEDTIMES, SLEEP_CHOICES, WAKE_TIMES } from "../../../../arete/src/renderer/src/goalChoices";
import { api, keys, useSettings, useUpdateSettings } from "../../../../arete/src/renderer/src/api";
import { ClockChart, HrvChart, SleepNightsChart } from "../../../../arete/src/renderer/src/components/TrendCharts";
import { SleepChart, WEEKS } from "../../../../arete/src/renderer/src/pages/ProgressPage";
import { ChartCard, Empty, GoalRow, GoalsLink, GoalsPanel, Grid, SectionHead, Segmented, Stat, Stats } from "./kit";

const RANGES = [{ value: 30, label: "30 nights" }, { value: 90, label: "90 nights" }, { value: 365, label: "1 year" }] as const;
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const isLow = (n: Night) => n.hrvStatus === "LOW" || n.hrvStatus === "POOR";
/** Under an hour reads as minutes: "11 min", not "0h 11m". */
const dur = (m: number) => (m < 60 ? `${Math.round(m)} min` : hm(m));
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const GOALS = "pvs-sleep-goals";
const NO_NIGHTS: Night[] = [];
const NO_ACTIVITIES: Activity[] = [];

export function SleepSection({ onConnections }: { onConnections: () => void }) {
  const today = toLocalDate(new Date());
  const [days, setDays] = useState<number>(30);
  const from = addDays(today, -(days - 1));
  const settings = useSettings().data;
  const nights = useQuery({ queryKey: keys.nights(from, today), queryFn: () => api.listNights(from, today) }).data ?? NO_NIGHTS;
  const activities = useQuery({ queryKey: ["activities", addDays(from, -1), today], queryFn: () => api.listActivities(addDays(from, -1), today) }).data ?? NO_ACTIVITIES;

  const goal = settings?.sleepGoalMinutes ?? 450;
  const bedGoal = settings?.bedtimeGoal ?? "22:30", wakeGoal = settings?.wakeGoal ?? "06:15";
  const sorted = useMemo(() => [...nights].sort((a, b) => a.date.localeCompare(b.date)), [nights]);
  const sum = useMemo(() => sleepSummary(sorted, goal, today), [sorted, goal, today]);
  const byDay = useMemo(() => byBedtimeDay(sorted), [sorted]);
  const training = useMemo(() => afterTraining(sorted, activities), [sorted, activities]);
  const last = [...sorted].reverse().find((n) => n.minutes != null);
  const call = useMemo(() => readiness(sorted, activities, today), [sorted, activities, today]);

  if (settings && !settings.secrets.garmin && !nights.length) {
    return (
      <div className="pvs" id="pvs-sleep">
        <SectionHead title="Sleep" sub="From your Garmin watch: time asleep, Sleep Score, overnight HRV, and when you fell asleep and woke." />
        <Empty>Add your Garmin key in Connections and last night shows up here after the next sync. <button type="button" className="pvs-link" onClick={onConnections}>Open Connections</button></Empty>
        {settings && <SleepGoals settings={settings} today={today} />}
      </div>
    );
  }

  // Bars start at 5 hours, so a 20-minute difference between nights is visible.
  const FLOOR = 300;
  const maxDay = Math.max(...byDay.map((d) => d.avgMinutes ?? 0), goal) + 15;
  const at = (m: number) => `${(Math.max(0, m - FLOOR) / (maxDay - FLOOR)) * 100}%`;
  const asleepNights = sorted.filter((n) => n.minutes != null).length;

  return (
    <div className="pvs" id="pvs-sleep">
      <SectionHead title="Sleep" sub={<>From your Garmin watch; each night sits under the morning it ends. Goals: {hm(goal)} a night, asleep by {clockText(nightHours(bedGoal))}, up at {clockText(nightHours(wakeGoal))}. <GoalsLink to={GOALS}>Change</GoalsLink></>}>
        <Segmented label="Nights shown" options={RANGES} value={days} onChange={setDays} />
      </SectionHead>

      {last?.minutes != null && (
        <section className="pvs-band" id="pvs-last-night">
          <header>
            <h3>{last.date === today ? "Last night" : `The night before ${dayLabel(last.date)}`}</h3>
            {call.hasSleep && <span className={`pvs-pill ${call.suggest === "low" ? "warn" : "ok"}`}>Today: {call.suggest === "low" ? "Low" : "Full"}</span>}
          </header>
          <Stats>
            <Stat value={hm(last.minutes)} tone={last.minutes >= goal ? "ok" : "warn"} label={last.minutes >= goal ? `asleep · goal ${hm(goal)} met` : `asleep · ${dur(goal - last.minutes)} short of ${hm(goal)}`} />
            <Stat value={last.score == null ? "–" : String(last.score)} label="Sleep Score" />
            <Stat value={last.hrvAvg == null ? "–" : `${Math.round(last.hrvAvg)} ms`} tone={isLow(last) ? "warn" : undefined}
              label={`overnight HRV${last.hrvStatus ? ` · ${last.hrvStatus.toLowerCase()}` : ""}${last.hrvWeekly ? ` (7-day ${Math.round(last.hrvWeekly)})` : ""}`} />
            <Stat value={last.start && last.end ? `${clockText(nightHours(last.start))} → ${clockText(nightHours(last.end))}` : "–"} label={`fell asleep → woke (goals ${clockText(nightHours(bedGoal))} → ${clockText(nightHours(wakeGoal))})`} />
          </Stats>
          {call.hasSleep && <p className="pvs-how">{call.why} Your morning opens on this.</p>}
        </section>
      )}


      <ChartCard title="Time asleep" how="Each night, the 7-night average, and your goal (dashed)." wide id="pvs-sleep-chart">
        {asleepNights > 1 ? <SleepNightsChart nights={sorted} goalMinutes={goal} height={240} /> : <Empty>Two nights are needed for a chart.</Empty>}
      </ChartCard>
      <Stats id="pvs-sleep-stats">
        <Stat value={sum.avgMinutes == null ? "–" : hm(sum.avgMinutes)} label={`a night, ${sum.nights} night${sum.nights === 1 ? "" : "s"}`} />
        <Stat value={`${sum.atGoal} of ${sum.nights}`} label={`nights at ${hm(goal)} or more (${pct(sum.atGoal, sum.nights)}%)`} />
        <Stat value={sum.debt7 == null ? "–" : sum.debt7 === 0 ? "None" : dur(sum.debt7)} label="short of your goal, last 7 nights" />
        <Stat value={sum.avgScore == null ? "–" : String(sum.avgScore)} label="average Sleep Score" />
        <Stat value={sum.avgHrv == null ? "–" : `${sum.avgHrv} ms`} label={`average HRV${sum.lowHrv ? ` · ${sum.lowHrv} low night${sum.lowHrv === 1 ? "" : "s"}` : ""}`} />
        <Stat value={sum.bedtimeSpread == null ? "–" : `±${sum.bedtimeSpread} min`} label={`bedtime varies, around ${sum.avgStart == null ? "–" : clockText(sum.avgStart)}`} />
      </Stats>

      <Grid>
        <ChartCard title="Overnight HRV" how="Each night in ms; low or poor nights larger and in orange; Garmin's 7-day average as the line.">
          {sorted.filter((n) => n.hrvAvg != null).length > 1 ? <HrvChart nights={sorted} height={220} /> : <Empty>No HRV yet. It takes Garmin a few nights to start.</Empty>}
        </ChartCard>
        <ChartCard title="By night of the week" how="Average time asleep by the evening you went to bed, from 5 hours up. The line is your goal.">
          <div className="pvs-hbars">
            {byDay.map((d) => (
              <div key={d.day} className="pvs-hbar" title={`${d.day}: ${d.nights} night${d.nights === 1 ? "" : "s"}`}>
                <span>{d.day.slice(0, 3)}</span>
                <span className="pvs-hbar-track">
                  {d.avgMinutes != null && <i className={d.avgMinutes < goal ? "short" : ""} style={{ width: at(d.avgMinutes) }} />}
                  <em style={{ left: at(goal) }} />
                </span>
                <b>{d.avgMinutes == null ? "–" : hm(d.avgMinutes)}</b>
              </div>
            ))}
          </div>
        </ChartCard>
        <ChartCard title="Fell asleep" how="Against your bedtime goal (dashed); later is higher.">
          <ClockChart nights={sorted} which="start" goal={bedGoal} goalLabel="Bedtime goal" frame={[10, 12]} height={200} />
        </ChartCard>
        <ChartCard title="Woke up" how="Against your wake-up goal (dashed).">
          <ClockChart nights={sorted} which="end" goal={wakeGoal} goalLabel="Wake-up goal" frame={[17.5, 19]} height={200} />
        </ChartCard>
      </Grid>

      {settings && <SleepWeeks settings={settings} today={today} />}

      <Grid>
        <ChartCard title="After hard training days" how="Nights after a lower-body day, intervals, a hike or 2+ hours of training, against the rest.">
          <table className="pvs-table">
            <thead><tr><th /><th>Nights</th><th>Asleep</th><th>HRV</th></tr></thead>
            <tbody>
              {([["After a hard day", training.hard], ["Other nights", training.other]] as const).map(([name, t]) => (
                <tr key={name}><td>{name}</td><td>{t.nights}</td><td>{t.avgMinutes == null ? "–" : hm(t.avgMinutes)}</td><td>{t.avgHrv == null ? "–" : `${t.avgHrv} ms`}</td></tr>
              ))}
            </tbody>
          </table>
          {training.hard.nights < 3 && <p className="pvs-how">A few more hard days are needed before this says much.</p>}
        </ChartCard>
        <ChartCard title="Night by night" how="The last three weeks; short nights and low HRV in orange.">
          <table className="pvs-table" id="pvs-nights">
            <thead><tr><th>Morning</th><th>Fell asleep → woke</th><th>Asleep</th><th>Score</th><th>HRV</th></tr></thead>
            <tbody>
              {[...sorted].reverse().slice(0, 21).map((n) => (
                <tr key={n.date}>
                  <td>{dayLabel(n.date)}</td>
                  <td>{n.start && n.end ? `${clockText(nightHours(n.start))} → ${clockText(nightHours(n.end))}` : "–"}</td>
                  <td className={n.minutes != null && n.minutes < goal ? "short" : ""}>{n.minutes == null ? "–" : hm(n.minutes)}</td>
                  <td>{n.score ?? "–"}</td>
                  <td className={isLow(n) ? "short" : ""}>{n.hrvAvg == null ? "–" : `${Math.round(n.hrvAvg)} ms${n.hrvStatus ? ` · ${n.hrvStatus.toLowerCase()}` : ""}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ChartCard>
      </Grid>

      {settings && <SleepGoals settings={settings} today={today} />}
    </div>
  );
}

/** The last 16 weeks, Monday to Sunday: time asleep, Sleep Score and HRV by week. */
function SleepWeeks({ settings, today }: { settings: PublicSettings; today: string }) {
  const from = addDays(weekStartOf(today), -7 * 15);
  const nights = useQuery({ queryKey: keys.nights(from, today), queryFn: () => api.listNights(from, today) }).data ?? NO_NIGHTS;
  const weeks = useMemo(() => weeklySleep(nights, WEEKS, today), [nights, today]);
  const recent = useMemo(() => recentSleep(nights, today), [nights, today]);
  const hours = (m: number | null) => (m == null ? null : Math.round((m / 60) * 100) / 100);
  if (!nights.length) return null;
  return (
    <ChartCard wide id="pvs-sleep-weeks" title="Week by week"
      how={`${recent.nights ? `The last four full weeks: ${recent.avgMinutes != null ? `${hm(recent.avgMinutes)} a night` : ""}${recent.avgScore != null ? ` · Sleep Score ${recent.avgScore}` : ""}${recent.avgHrv != null ? ` · HRV ${recent.avgHrv} ms` : ""}. ` : ""}Weekly averages, Monday to Sunday; this week is lighter until it's over.`}>
      <div className="pvs-trio">
        <div>
          <h4>Time asleep a night</h4>
          <SleepChart weeks={weeks} kind="line" unit="hours" label="Time asleep"
            goal={{ value: hours(settings.sleepGoalMinutes) ?? 7.5, label: `Goal ${hm(settings.sleepGoalMinutes)}` }}
            min={(v) => Math.min(5, Math.floor(v.min))} max={(v) => Math.max(9, Math.ceil(v.max))}
            value={(w) => hours(w.avgMinutes)}
            tip={(w) => `${hm(w.avgMinutes ?? 0)} a night over ${w.nights} night${w.nights === 1 ? "" : "s"}<br/>Shortest ${hm(w.minMinutes ?? 0)}, longest ${hm(w.maxMinutes ?? 0)}`} />
        </div>
        <div>
          <h4>Sleep Score</h4>
          <SleepChart weeks={weeks} kind="line" unit="" label="Sleep Score" max={100} value={(w) => w.avgScore}
            tip={(w) => (w.avgScore != null ? `Average Sleep Score ${w.avgScore}` : "No Sleep Score")} />
        </div>
        <div>
          <h4>Overnight HRV</h4>
          <SleepChart weeks={weeks} kind="line" unit="ms" label="HRV" value={(w) => w.avgHrv}
            tip={(w) => (w.avgHrv != null ? `Average ${w.avgHrv} ms${w.lowHrvNights ? `<br/>${w.lowHrvNights} night${w.lowHrvNights === 1 ? "" : "s"} Garmin called low` : ""}` : "No HRV")} />
        </div>
      </div>
    </ChartCard>
  );
}

/** The three sleep goals, set here, with how the last 30 nights went against each. The charts draw them as dashed lines. */
function SleepGoals({ settings, today }: { settings: PublicSettings; today: string }) {
  const update = useUpdateSettings();
  const from = addDays(today, -59);
  const nights = useQuery({ queryKey: keys.nights(from, today), queryFn: () => api.listNights(from, today) }).data ?? NO_NIGHTS;
  const p = useMemo(() => sleepGoalProgress(nights, { minutes: settings.sleepGoalMinutes, bedtime: settings.bedtimeGoal, wake: settings.wakeGoal }, today),
    [nights, settings.sleepGoalMinutes, settings.bedtimeGoal, settings.wakeGoal, today]);
  const then = p.previousAtGoal != null && p.previousNights >= 7 ? Math.round((p.previousAtGoal / p.previousNights) * 100) : null;
  const now = p.nights ? Math.round((p.atGoal / p.nights) * 100) : null;
  return (
    <GoalsPanel id={GOALS} sub={p.nights
      ? `The last 30 nights.${p.streak > 1 ? ` ${p.streak} nights in a row at your sleep goal.` : ""}${now != null && then != null ? ` ${now}% of nights at your goal, ${now > then ? "up from" : now < then ? "down from" : "the same as"} ${then}% the 30 before.` : ""}`
      : "Connect Garmin to see how your nights measure up."}>
      <GoalRow id="sleep-goal-minutes" label="Sleep" done={p.atGoal} of={p.nights} what="nights at it" control={
        <select className="pvs-select" value={settings.sleepGoalMinutes} onChange={(e) => update.mutate({ sleepGoalMinutes: Number(e.target.value) })}>
          {SLEEP_CHOICES.map((m) => <option key={m} value={m}>{hm(m)} a night</option>)}
        </select>} />
      <GoalRow id="sleep-goal-bedtime" label="Asleep by" done={p.bedOnTime} of={p.bedNights} what="nights asleep within 30 min of it" control={
        <select className="pvs-select" value={settings.bedtimeGoal} onChange={(e) => update.mutate({ bedtimeGoal: e.target.value })}>
          {BEDTIMES.map((t) => <option key={t} value={t}>{clockText(nightHours(t))}</option>)}
        </select>} />
      <GoalRow id="sleep-goal-wake" label="Up at" done={p.wakeOnTime} of={p.wakeNights} what="mornings within 30 min of it" control={
        <select className="pvs-select" value={settings.wakeGoal} onChange={(e) => update.mutate({ wakeGoal: e.target.value })}>
          {WAKE_TIMES.map((t) => <option key={t} value={t}>{clockText(nightHours(t))}</option>)}
        </select>} />
    </GoalsPanel>
  );
}
