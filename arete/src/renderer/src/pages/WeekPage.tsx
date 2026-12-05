import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, formatDuration, morningTrend, toLocalDate, weekStartOf } from '@shared/logic'
import { ACTIVITY_KINDS, KIND_LABELS, type Activity, type ActivityKind, type DayView, type PublicSettings } from '@shared/types'
import { weeklyMinutes } from '@shared/progress'
import { api, errorText, keys, useInvalidate, useSettings } from '../api'
import { useUi } from '../store'
import { formatDistance, formatWeight, monthDay, weekday, weightFromKg } from '../format'
import { ActivityLine } from '../components/ActivityLine'
import { TREND_DAYS } from '../components/TrendCharts'
import { clockText, nightHours } from '@shared/targets'
import { hm, type Night } from '@shared/readiness'

export function WeekPage() {
  const today = toLocalDate(new Date())
  const [weekStart, setWeekStart] = useState(() => weekStartOf(today))
  const week = useQuery({ queryKey: keys.week(weekStart), queryFn: () => api.getWeek(weekStart) })
  const weekEnd = addDays(weekStart, 6)
  // Garmin nights, labelled by the morning they end: each day shows the night before it.
  const nights = useQuery({ queryKey: keys.nights(weekStart, weekEnd), queryFn: () => api.listNights(weekStart, weekEnd) }).data ?? []
  const openTraining = useUi((s) => s.openTraining)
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
          No weekly plan yet. Set which sessions you plan on each day under{' '}
          <button className="link" onClick={() => openTraining('plan')}>
            Training → Plan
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

  const { trend } = useMemo(() => morningTrend(weights ?? [], TREND_DAYS), [weights])
  const latest = trend.at(-1)
  const weekAgo = trend.findLast((p) => p.date <= addDays(today, -7))
  const change = latest && weekAgo ? weightFromKg(latest.value - weekAgo.value, units) : null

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

      {settings && <AreaTiles settings={settings} weekStart={weekStart} nights={nights} recent={recent ?? []} latest={latest?.value ?? null} change={change} />}
    </aside>
  )
}

/**
 * 0.22 One small tile per area, each opening its tab: sleep this week, weight trend, and active minutes against your
 * goal. The full charts live on Sleep, Body and Training.
 */
function AreaTiles({ settings, weekStart, nights, recent, latest, change }: { settings: PublicSettings; weekStart: string; nights: Night[]; recent: Activity[]; latest: number | null; change: number | null }) {
  const { setPage, openTraining } = useUi()
  const today = toLocalDate(new Date())
  const asleep = nights.filter((n) => n.minutes != null)
  const avgSleep = asleep.length ? Math.round(asleep.reduce((s, n) => s + n.minutes!, 0) / asleep.length) : null
  const atGoal = asleep.filter((n) => n.minutes! >= settings.sleepGoalMinutes).length
  const last = [...asleep].sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  const minutes = weeklyMinutes(recent, settings.typicalMinutes, 1 + Math.max(0, Math.round((Date.parse(weekStartOf(today)) - Date.parse(weekStart)) / 6048e5)), today)[0]
  const active = minutes ? Math.round(minutes.measured + minutes.estimated) : 0
  const units = settings.units
  return (
    <section className="card area-tiles">
      <button className="area-tile" onClick={() => setPage('sleep')}>
        <span className="area-tile-name">Sleep</span>
        <span className="area-tile-value">{avgSleep == null ? '–' : hm(avgSleep)}</span>
        <span className="area-tile-note">
          {avgSleep == null ? 'No nights from Garmin this week' : `a night · ${atGoal} of ${asleep.length} at goal${last?.score != null ? ` · last score ${last.score}` : ''}`}
        </span>
      </button>
      <button className="area-tile" onClick={() => setPage('body')}>
        <span className="area-tile-name">Body</span>
        <span className="area-tile-value">{latest == null ? '–' : formatWeight(latest, units)}</span>
        <span className="area-tile-note">{change == null ? 'trend weight' : `trend · ${change > 0 ? '+' : ''}${change.toFixed(1)} ${units} in 7 days`}</span>
      </button>
      <button className="area-tile" onClick={() => openTraining('log')}>
        <span className="area-tile-name">Training</span>
        <span className="area-tile-value">{active} min</span>
        <span className="area-tile-note">active of your {settings.activeMinutesGoal} a week</span>
        <span className="area-tile-bar"><span style={{ width: `${Math.min(100, (active / settings.activeMinutesGoal) * 100)}%` }} /></span>
      </button>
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
