import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, formatDuration, morningTrend, toLocalDate, weekStartOf } from '@shared/logic'
import { ACTIVITY_KINDS, KIND_LABELS, type ActivityKind, type DayView, type PublicSettings } from '@shared/types'
import { api, errorText, keys, useInvalidate, useSettings } from '../api'
import { useUi } from '../store'
import { formatDistance, formatWeight, monthDay, weekday, weightFromKg } from '../format'
import { ActivityLine } from '../components/ActivityLine'
import { ClockChart, PaceChart, SleepNightsChart, TREND_DAYS, WeightChart } from '../components/TrendCharts'
import { clockText, nightHours } from '@shared/targets'
import { hm, type Night } from '@shared/readiness'

export function WeekPage() {
  const today = toLocalDate(new Date())
  const [weekStart, setWeekStart] = useState(() => weekStartOf(today))
  const week = useQuery({ queryKey: keys.week(weekStart), queryFn: () => api.getWeek(weekStart) })
  const weekEnd = addDays(weekStart, 6)
  // Garmin nights, labelled by the morning they end: each day shows the night before it.
  const nights = useQuery({ queryKey: keys.nights(weekStart, weekEnd), queryFn: () => api.listNights(weekStart, weekEnd) }).data ?? []
  const setPage = useUi((s) => s.setPage)
  const data = week.data
  const noPlan = data && data.plannedCount === 0

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>
            {monthDay(weekStart)} – {monthDay(addDays(weekStart, 6))}
          </h1>
          {data && data.plannedCount > 0 && (
            <p className="subtle">
              {data.plannedDoneCount} of {data.plannedCount} planned sessions done
            </p>
          )}
        </div>
        <div className="row">
          <button className="button ghost" onClick={() => setWeekStart(addDays(weekStart, -7))}>
            ← Previous
          </button>
          <button className="button ghost" onClick={() => setWeekStart(weekStartOf(today))}>
            This week
          </button>
          <button className="button ghost" onClick={() => setWeekStart(addDays(weekStart, 7))}>
            Next →
          </button>
        </div>
      </header>

      {data?.program && (
        <div className="banner">
          <strong>{data.program.name}</strong> · week {data.program.week} of {data.program.total}
          <div className="progress">
            <div style={{ width: `${(data.program.week / data.program.total) * 100}%` }} />
          </div>
        </div>
      )}

      {noPlan && (
        <div className="banner muted">
          No weekly plan yet. Set which sessions you plan on each day in{' '}
          <button className="link" onClick={() => setPage('settings')}>
            Settings
          </button>{' '}
          to see planned versus done here.
        </div>
      )}

      {week.error && <p className="error">{errorText(week.error)}</p>}

      <div className="week-layout">
        <div className="week-grid">
          {data?.days.map((day) => (
            <DayColumn key={day.date} day={day} isToday={day.date === today} night={nights.find((n) => n.date === day.date)} />
          ))}
        </div>
        {data && <WeekRail weekStart={weekStart} days={data.days} nights={nights} />}
      </div>
    </div>
  )
}

/** Totals for the shown week plus the weight and rowing trends, beside the week on wide screens. */
function WeekRail({ weekStart, days, nights }: { weekStart: string; days: DayView[]; nights: Night[] }) {
  const settings = useSettings().data
  const units = settings?.units ?? 'lb'
  const today = toLocalDate(new Date())
  const weightFrom = addDays(today, -44)
  const weights = useQuery({
    queryKey: keys.weights(weightFrom, today),
    queryFn: () => api.listWeights(weightFrom, today)
  }).data
  const rowFrom = addDays(today, -55)
  const recent = useQuery({
    queryKey: keys.activities(rowFrom, today),
    queryFn: () => api.listActivities(rowFrom, today)
  }).data

  const activities = days.flatMap((d) => d.activities)
  const trainingSec = activities.reduce((s, a) => s + (a.durationSec ?? 0), 0)
  const rowedM = activities.filter((a) => a.kind === 'row').reduce((s, a) => s + (a.distanceM ?? 0), 0)
  const activeDays = days.filter((d) => d.activities.length > 0).length

  const { trend, daily } = useMemo(() => morningTrend(weights ?? [], TREND_DAYS), [weights])
  const shownTrend = trend.filter((p) => p.date >= addDays(today, -29))
  const latest = trend.at(-1)
  const weekAgo = trend.findLast((p) => p.date <= addDays(today, -7))
  const change = latest && weekAgo ? weightFromKg(latest.value - weekAgo.value, units) : null
  const rows = (recent ?? []).filter((a) => a.kind === 'row' && a.detail.paceSecPer500)

  return (
    <aside className="week-rail">
      <section className="card">
        <h2>{weekStart === weekStartOf(today) ? 'This week' : 'That week'}</h2>
        <div className="mini-stats">
          <MiniStat value={String(activities.length)} label="sessions" />
          <MiniStat value={`${activeDays}/7`} label="active days" />
          <MiniStat value={trainingSec ? formatDuration(trainingSec) : '–'} label="training time" />
          <MiniStat value={rowedM ? formatDistance(rowedM) : '–'} label="rowed" />
        </div>
      </section>

      {nights.some((n) => n.minutes != null) && settings && <SleepWeek nights={nights} settings={settings} />}

      <section className="card">
        <h2>Weight trend</h2>
        <div className="mini-stats">
          <MiniStat value={latest ? formatWeight(latest.value, units) : '–'} label="trend weight" />
          <MiniStat
            value={change == null ? '–' : `${change > 0 ? '+' : ''}${change.toFixed(1)} ${units}`}
            label="last 7 days"
          />
        </div>
        {shownTrend.length > 1 && (
          <WeightChart
            entries={(weights ?? []).filter((w) => w.date >= addDays(today, -29))}
            daily={daily.filter((p) => p.date >= addDays(today, -29))}
            trend={shownTrend}
            units={units}
            height={200}
            compact
            goal={settings?.weightGoal}
            today={today}
          />
        )}
        {settings?.weightGoal && <p className="subtle small chart-caption">Dashed: your goal line, from where you started to your target date.</p>}
      </section>

      {rows.length > 1 && (
        <section className="card">
          <h2>Rowing pace, last 8 weeks</h2>
          <PaceChart rows={rows} height={200} />
        </section>
      )}
    </aside>
  )
}

/** The shown week's nights from Garmin, averaged. */
function SleepWeek({ nights, settings }: { nights: Night[]; settings: PublicSettings }) {
  // The chart shows the last 30 nights (like the weight trend beside it), whichever week is on screen.
  const today = toLocalDate(new Date())
  const from = addDays(today, -29)
  const recent = useQuery({ queryKey: keys.nights(from, today), queryFn: () => api.listNights(from, today) }).data ?? []
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null)
  const mins = nights.map((n) => n.minutes).filter((m): m is number => m != null)
  const score = avg(nights.map((n) => n.score).filter((x): x is number => x != null))
  const hrv = avg(nights.map((n) => n.hrvAvg).filter((x): x is number => x != null))
  const low = nights.filter((n) => n.hrvStatus === 'LOW' || n.hrvStatus === 'POOR').length
  // Average fell-asleep and woke-up times this week, read across midnight.
  const avgClock = (xs: (string | null | undefined)[]) => {
    const hs = xs.filter((x): x is string => !!x).map(nightHours)
    return hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : null
  }
  const fellAsleep = avgClock(nights.map((n) => n.start)), wokeUp = avgClock(nights.map((n) => n.end))
  return (
    <section className="card">
      <h2>Sleep</h2>
      <div className="mini-stats three">
        <MiniStat value={hm(avg(mins)!)} label={`a night (${mins.length} night${mins.length === 1 ? '' : 's'})`} />
        <MiniStat value={score == null ? '–' : String(score)} label="Sleep Score" />
        <MiniStat value={hrv == null ? '–' : `${hrv} ms`} label="overnight HRV" />
      </div>
      {(fellAsleep != null || wokeUp != null) && (
        <div className="mini-stats three">
          <MiniStat value={fellAsleep == null ? '–' : clockText(fellAsleep)} label={`fell asleep (goal ${clockText(nightHours(settings.bedtimeGoal))})`} />
          <MiniStat value={wokeUp == null ? '–' : clockText(wokeUp)} label={`woke up (goal ${clockText(nightHours(settings.wakeGoal))})`} />
        </div>
      )}
      {low > 0 && (
        <p className="subtle small">
          Garmin called HRV low on {low} night{low === 1 ? '' : 's'}.
        </p>
      )}
      {recent.filter((n) => n.minutes != null).length > 1 && (
        <>
          <p className="subtle small chart-caption">Time asleep, last 30 nights: each night, the 7-night average and your goal (dashed)</p>
          <SleepNightsChart nights={recent} goalMinutes={settings.sleepGoalMinutes} height={200} />
        </>
      )}
      {recent.filter((n) => n.start && n.end).length > 1 && (
        <>
          <p className="subtle small chart-caption">When you fell asleep, last 30 nights, against your bedtime goal (dashed)</p>
          <ClockChart nights={recent} which="start" goal={settings.bedtimeGoal} goalLabel="Bedtime goal" frame={[10, 12]} />
          <p className="subtle small chart-caption">When you woke up, against your wake-up goal (dashed)</p>
          <ClockChart nights={recent} which="end" goal={settings.wakeGoal} goalLabel="Wake-up goal" frame={[17.5, 19]} />
        </>
      )}
    </section>
  )
}

/** Last night under each day: time asleep, Sleep Score and HRV, from Garmin. */
function DaySleep({ night }: { night: Night }) {
  const lowHrv = night.hrvStatus === 'LOW' || night.hrvStatus === 'POOR'
  const parts = [
    night.minutes != null ? hm(night.minutes) : null,
    night.score != null ? `score ${night.score}` : null,
    night.hrvAvg != null ? `HRV ${Math.round(night.hrvAvg)}${lowHrv ? ' (low)' : ''}` : null
  ].filter(Boolean)
  if (!parts.length) return null
  return (
    <div className={lowHrv ? 'day-sleep low' : 'day-sleep'} title="The night before this day, from Garmin">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
      <span>
        {parts.join(' · ')}
        {night.start && night.end && (
          <>
            <br />
            {clockText(nightHours(night.start))} → {clockText(nightHours(night.end))}
          </>
        )}
      </span>
    </div>
  )
}

function MiniStat({ value, label }: { value: string; label: string }) {
  return (
    <div className="mini-stat">
      <div className="mini-stat-value">{value}</div>
      <div className="mini-stat-label">{label}</div>
    </div>
  )
}

function DayColumn({ day, isToday, night }: { day: DayView; isToday: boolean; night?: Night }) {
  const invalidate = useInvalidate()
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isFuture = day.date > toLocalDate(new Date())

  async function checkIn(kind: ActivityKind) {
    setError(null)
    try {
      await api.addActivity({ kind, date: day.date })
      invalidate('week', 'activities')
    } catch (err) {
      setError(errorText(err))
    }
    setPicking(false)
  }

  const plannedOpen = day.planned.filter((k) => !day.plannedDone.includes(k))

  return (
    <section className={isToday ? 'day today' : 'day'}>
      <header>
        <span className="day-name">{weekday(day.date)}</span>
        <span className="day-date">{monthDay(day.date)}</span>
      </header>
      {night && <DaySleep night={night} />}

      <div className="chips">
        {day.plannedDone.map((k, i) => (
          <span key={`done-${k}-${i}`} className="chip done">
            ✓ {KIND_LABELS[k]}
          </span>
        ))}
        {plannedOpen.map((k, i) =>
          isFuture ? (
            <span key={`open-${k}-${i}`} className="chip planned">
              {KIND_LABELS[k]}
            </span>
          ) : (
            <button
              key={`open-${k}-${i}`}
              className="chip planned clickable"
              title={`Mark ${KIND_LABELS[k].toLowerCase()} as done`}
              onClick={() => checkIn(k)}
            >
              {KIND_LABELS[k]}
            </button>
          )
        )}
      </div>

      <div className="day-activities">
        {day.activities.map((a) => (
          <ActivityLine key={a.id} activity={a} compact />
        ))}
      </div>

      {!isFuture &&
        (picking ? (
          <div className="chips">
            {ACTIVITY_KINDS.map((k) => (
              <button key={k} className="chip clickable" onClick={() => checkIn(k)}>
                {KIND_LABELS[k]}
              </button>
            ))}
            <button className="chip clickable ghost" onClick={() => setPicking(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button className="add-button" onClick={() => setPicking(true)}>
            + Log
          </button>
        ))}
      {error && <p className="error small">{error}</p>}
    </section>
  )
}
