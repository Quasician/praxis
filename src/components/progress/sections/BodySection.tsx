// Progress → Body in Praxis's own look (6.8): the weight trend first, its numbers, calories against weight, the
// weigh-ins one by one with one added by hand, and the weight goal in its own panel at the foot. Everything Arete's Body
// page had except importing a Withings export file, which needs Arete's own window (Withings syncs by itself here).
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { KG_PER_LB, MIN_GAP_DAYS, addDays, morningTrend, readingHour, toLocalDate } from "../../../../arete/src/shared/logic";
import { MIN_LOGGED_DAYS, MIN_MEALS_PER_DAY, WINDOW_DAYS, balanceAt, balanceSeries, loggedDays } from "../../../../arete/src/shared/energy";
import { weeklyPaceKg } from "../../../../arete/src/shared/targets";
import type { PublicSettings, Units, WeightEntry } from "../../../../arete/src/shared/types";
import { api, errorText, keys, useInvalidate, useSettings, useUpdateSettings } from "../../../../arete/src/renderer/src/api";
import { formatWeight, longDate, monthDay, weightFromKg, weightToKg } from "../../../../arete/src/renderer/src/format";
import { TREND_DAYS, WeightChart } from "../../../../arete/src/renderer/src/components/TrendCharts";
import { Chart, baseOption } from "../../../../arete/src/renderer/src/components/Chart";
import { useChartPalette } from "../../../../arete/src/renderer/src/theme";
import { WEEKS } from "../../../../arete/src/renderer/src/pages/ProgressPage";
import { ChartCard, Empty, GoalsLink, GoalsPanel, SectionHead, Segmented, Stat, Stats } from "./kit";

const RANGES = [{ value: 91, label: "3 months" }, { value: 365, label: "1 year" }, { value: 0, label: "All" }] as const;
const GOALS = "pvs-body-goals";
const signed = (x: number, units: Units) => `${x > 0 ? "+" : x < 0 ? "−" : "±"}${Math.abs(weightFromKg(x, units)).toFixed(1)} ${units}`;

export function BodySection({ onFood }: { onFood: () => void }) {
  const today = toLocalDate(new Date());
  const [days, setDays] = useState<number>(91);
  const from = days ? addDays(today, -(days - 1)) : "1900-01-01";
  const settings = useSettings().data;
  const units = settings?.units ?? "lb";
  // The trend from the whole history, so the morning/evening gap and the average at the start of the range use it all.
  const all = useQuery({ queryKey: keys.weights("1900-01-01", today), queryFn: () => api.listWeights("1900-01-01", today) });
  const full = useMemo(() => morningTrend(all.data ?? [], TREND_DAYS), [all.data]);
  const entries = useMemo(() => (all.data ?? []).filter((e) => e.date >= from), [all.data, from]);
  const trend = full.trend.filter((p) => p.date >= from), daily = full.daily.filter((p) => p.date >= from);
  const latest = full.trend.at(-1);
  const weekAgo = full.trend.findLast((p) => p.date <= addDays(today, -7));
  const change = latest && weekAgo ? latest.value - weekAgo.value : null;
  const monthAgo = full.trend.findLast((p) => p.date <= addDays(today, -30));
  const change30 = latest && monthAgo ? latest.value - monthAgo.value : null;
  const goal = settings?.weightGoal ?? null;
  const mealsFrom = addDays(today, -7 * WEEKS - 21);
  const meals = useQuery({ queryKey: ["meals", "range", mealsFrom, today], queryFn: () => api.listMealsRange(mealsFrom, today) });

  return (
    <div className="pvs" id="pvs-body">
      <SectionHead title="Body" sub={<>The line is a {TREND_DAYS}-day average of morning weigh-ins, the steadiest reading of the day; days with only a later reading use it minus your usual evening gain. {goal ? <>Goal: {formatWeight(goal.targetKg, units)} by {longDate(goal.by)}. </> : null}<GoalsLink to={GOALS}>{goal ? "Change" : "Set a goal"}</GoalsLink></>}>
        <Segmented label="Range shown" options={RANGES} value={days} onChange={setDays} />
      </SectionHead>

      <ChartCard wide id="pvs-weight-chart" title="Weight" how={goal ? "Morning and later weigh-ins, the trend, and the line to your goal (dashed)." : "Morning and later weigh-ins, and the trend."}>
        {entries.length ? <WeightChart entries={entries} daily={daily} trend={trend} units={units} height={340} goal={goal} today={today} />
          : <Empty>{all.isLoading ? "Reading your weigh-ins…" : "No weigh-ins yet. Use + Log at the top, or add one below; with Withings connected they come in by themselves."}</Empty>}
      </ChartCard>

      <Stats id="pvs-body-stats">
        <Stat value={latest ? formatWeight(latest.value, units) : "–"} label="trend weight" />
        <Stat value={change == null ? "–" : signed(change, units)} label="change over 7 days" />
        <Stat value={change30 == null ? "–" : signed(change30, units)} label="change over 30 days" />
        {goal && latest ? <Stat value={signed(goal.targetKg - latest.value, units).replace(/^[+−±]/, "")} label={`to go to ${formatWeight(goal.targetKg, units)} by ${monthDay(goal.by)}`} /> : null}
        <Stat value={full.gapKg == null ? "–" : signed(full.gapKg, units)} label="usual evening gain"
          hint={full.gapKg == null ? `Learned after ${MIN_GAP_DAYS} days with both a morning and a later weigh-in` : `Median over ${full.pairedDays} days with both readings`} />
      </Stats>

      {settings && <Energy meals={meals.data ?? []} weights={all.data ?? []} settings={settings} today={today} onFood={onFood} />}

      <ChartCard wide title="Weigh-ins" how="Add one for a day you missed (today's is quicker from + Log). The most recent first; ones you logged can be removed.">
        <AddWeight units={units} today={today} />
        <WeightList entries={[...entries].reverse().slice(0, 20)} units={units} />
        {!entries.length && <Empty>None in this range.</Empty>}
      </ChartCard>

      {settings && <WeightGoal settings={settings} />}
    </div>
  );
}

/** Calories against weight: what you ate, and what you must have burned for the trend to move as it did. */
function Energy({ meals, weights, settings, today, onFood }: { meals: Parameters<typeof loggedDays>[0]; weights: WeightEntry[]; settings: PublicSettings; today: string; onFood: () => void }) {
  const palette = useChartPalette();
  const days = useMemo(() => loggedDays(meals), [meals]);
  const trend = useMemo(() => morningTrend(weights, TREND_DAYS).trend, [weights]);
  const latest = useMemo(() => balanceAt(today, days, trend), [today, days, trend]);
  const series = useMemo(() => balanceSeries(days, trend, today, WEEKS), [days, trend, today]);
  const recentLogged = days.filter((d) => d.date > addDays(today, -WINDOW_DAYS)).length;
  const option = useMemo(() => ({
    ...baseOption(palette),
    legend: { top: 0, right: 0, textStyle: { color: palette.text } },
    xAxis: { type: "category", data: series.map((p) => monthDay(p.end)), axisLine: { lineStyle: { color: palette.grid } } },
    yAxis: { type: "value", name: "kcal/day", scale: true, splitLine: { lineStyle: { color: palette.grid } } },
    series: [
      { name: "Eaten (week average)", type: "bar", data: series.map((p) => p.weekIntake), itemStyle: { color: palette.muted, borderRadius: [4, 4, 0, 0] } },
      { name: "Burned (estimate)", type: "line", data: series.map((p) => p.burn), connectNulls: true, symbolSize: 7, lineStyle: { color: palette.accent, width: 2 }, itemStyle: { color: palette.accent } },
    ],
  }), [series, palette]);
  const perWeek = latest ? weightFromKg((latest.weightChangeKg / WINDOW_DAYS) * 7, settings.units) : null;
  return (
    <ChartCard wide id="pvs-energy" title="Calories against weight"
      how={`Burn = average eaten − weight change × 7,700 kcal per kg, over ${WINDOW_DAYS} days. Steady logging matters more than precise numbers: if you always under-count by the same amount, the gap between the two still says whether to eat more or less.`}>
      {latest && perWeek !== null ? (
        <>
          <Stats>
            <Stat value={latest.burn.toLocaleString()} label="estimated burn, kcal a day" />
            <Stat value={latest.intake.toLocaleString()} label="eaten, kcal a day" />
            <Stat value={`${perWeek > 0 ? "+" : ""}${perWeek.toFixed(1)} ${settings.units}`} label="trend weight a week" />
          </Stats>
          <p className="pvs-how">Over the last {WINDOW_DAYS} days ({latest.loggedDays} logged) you ate about {latest.intake.toLocaleString()} kcal a day and your trend weight {perWeek <= 0 ? "fell" : "rose"} {Math.abs(perWeek).toFixed(1)} {settings.units} a week, so you burned about {latest.burn.toLocaleString()} kcal a day.</p>
          <Chart option={option} height={280} />
        </>
      ) : (
        <Empty>This needs {MIN_LOGGED_DAYS} logged days in the last {WINDOW_DAYS} (a day counts once it has {MIN_MEALS_PER_DAY} meals with calories) and your weight trend. So far: {recentLogged} of {MIN_LOGGED_DAYS} days. <button type="button" className="pvs-link" onClick={onFood}>Log meals in Food</button></Empty>
      )}
    </ChartCard>
  );
}

function clock(measuredAt: string): string {
  const hour = readingHour(measuredAt);
  const m = /T\d{2}:(\d{2})/.exec(measuredAt);
  const minutes = /(Z|[+-]\d{2}:\d{2})$/.test(measuredAt) ? String(new Date(measuredAt).getMinutes()).padStart(2, "0") : (m?.[1] ?? "00");
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? "AM" : "PM"}`;
}

function WeightList({ entries, units }: { entries: WeightEntry[]; units: Units }) {
  const invalidate = useInvalidate();
  if (!entries.length) return null;
  return (
    <table className="pvs-table" id="pvs-weighins">
      <tbody>
        {entries.map((e) => (
          <tr key={e.id}>
            <td>{longDate(e.date)}</td>
            <td className="pvs-dim">{clock(e.measuredAt)}</td>
            <td>{formatWeight(e.kg, units)}</td>
            <td className="pvs-dim">{e.fatPct != null ? `${e.fatPct}% fat` : ""}</td>
            <td className="pvs-dim">{e.source === "withings" ? "Withings" : "Logged"}</td>
            <td className="pvs-right">{e.source === "manual" && <button type="button" className="pvs-link danger" onClick={async () => { await api.deleteWeight(e.id); invalidate("weights"); }}>Remove</button>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AddWeight({ units, today }: { units: Units; today: string }) {
  const invalidate = useInvalidate();
  const [date, setDate] = useState(today);
  const [value, setValue] = useState("");
  const [fat, setFat] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.addWeight({ date, kg: weightToKg(Number(value), units), fatPct: fat ? Number(fat) : null });
      setValue(""); setFat("");
      invalidate("weights");
    } catch (err) { setError(errorText(err)); }
  }
  return (
    <form className="pvs-form" onSubmit={(e) => void submit(e)} id="pvs-add-weight">
      <label>Day<input className="pvs-input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required /></label>
      <label>Weight ({units})<input className="pvs-input" type="number" step="0.1" min="40" value={value} onChange={(e) => setValue(e.target.value)} required /></label>
      <label>Body fat %<input className="pvs-input" type="number" step="0.1" min="1" max="75" placeholder="optional" value={fat} onChange={(e) => setFat(e.target.value)} /></label>
      <button type="submit" className="pvs-btn">Add</button>
      {error && <p className="pvs-error">{error}</p>}
    </form>
  );
}

/** The weight goal: a target by a day. The chart draws the line to it from your trend weight the day you set it. */
function WeightGoal({ settings }: { settings: PublicSettings }) {
  const update = useUpdateSettings();
  const lb = settings.units === "lb";
  const show = (kg: number) => (lb ? kg / KG_PER_LB : kg).toFixed(1);
  const goal = settings.weightGoal;
  const [target, setTarget] = useState(goal ? show(goal.targetKg) : "");
  const [by, setBy] = useState(goal?.by ?? "");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- follow the saved goal and the units, not every render
  useEffect(() => setTarget(goal ? show(goal.targetKg) : ""), [goal?.targetKg, settings.units]);
  const pace = goal ? weeklyPaceKg(goal) : null;
  const unit = lb ? "lb" : "kg";
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  function save(e: FormEvent) {
    e.preventDefault();
    const n = Number(target);
    if (!n || !by) return;
    update.mutate({ weightGoal: { targetKg: lb ? n * KG_PER_LB : n, by } });
  }
  return (
    <GoalsPanel id={GOALS} sub={goal && pace != null
      ? `The dashed line runs from ${show(goal.startKg)} ${unit} on ${day(goal.startDate)} to ${show(goal.targetKg)} ${unit} on ${day(goal.by)}: about ${show(Math.abs(pace))} ${unit} a week.`
      : "Set a target and a day; the line to it starts from your trend weight today."}>
      <form className="pvs-goal" onSubmit={save} id="pvs-weight-goal">
        <span className="pvs-goal-label">Weight</span>
        <span className="pvs-goal-control pvs-inline">
          <input className="pvs-input" type="number" step="0.1" placeholder={unit} value={target} onChange={(e) => setTarget(e.target.value)} aria-label={`Target in ${unit}`} />
          <span>{unit} by</span>
          <input className="pvs-input" type="date" min={toLocalDate(new Date())} value={by} onChange={(e) => setBy(e.target.value)} aria-label="By" />
        </span>
        <span className="pvs-inline">
          <button className="pvs-btn" disabled={!Number(target) || !by || update.isPending}>Save</button>
          {goal && <button type="button" className="pvs-btn ghost" onClick={() => update.mutate({ weightGoal: null })}>Clear</button>}
          {update.error && <span className="pvs-error">{errorText(update.error)}</span>}
        </span>
      </form>
    </GoalsPanel>
  );
}
