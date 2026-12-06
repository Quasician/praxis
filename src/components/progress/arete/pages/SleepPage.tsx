// 0.21 Sleep: everything Arete has from your Garmin nights in one place. Last night and what it means for today, the
// range's averages against your goals, time asleep, HRV, when you fell asleep and woke, which nights run short, and
// whether hard training days change your sleep.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, toLocalDate, weekStartOf } from '@shared/logic'
import { hm, readiness, type Night } from '@shared/readiness'
import { clockText, nightHours } from '@shared/targets'
import { afterTraining, byBedtimeDay, sleepGoalProgress, sleepSummary } from '@shared/sleepStats'
import { BEDTIMES, SLEEP_CHOICES, WAKE_TIMES } from '../goalChoices'
import { SleepCard } from './ProgressPage'
import type { PublicSettings } from '@shared/types'
import { api, keys, useSettings, useUpdateSettings } from '../api'
import { ClockChart, HrvChart, SleepNightsChart } from '../components/TrendCharts'
import { useUi } from '../store'

const RANGES = [
  { label: '30 nights', days: 30 },
  { label: '90 nights', days: 90 },
  { label: '1 year', days: 365 }
] as const

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
const isLow = (n: Night) => n.hrvStatus === 'LOW' || n.hrvStatus === 'POOR'
/** Under an hour reads as minutes: "11 min", not "0 h 11 m". */
const dur = (m: number) => (m < 60 ? `${Math.round(m)} min` : hm(m))

export function SleepPage() {
  const today = toLocalDate(new Date())
  const [rangeIndex, setRangeIndex] = useState(0)
  const range = RANGES[rangeIndex]
  const from = addDays(today, -(range.days - 1))
  const settings = useSettings().data
  const setPage = useUi((s) => s.setPage)
  const nights = useQuery({ queryKey: keys.nights(from, today), queryFn: () => api.listNights(from, today) }).data ?? []
  const activities = useQuery({ queryKey: ['activities', addDays(from, -1), today], queryFn: () => api.listActivities(addDays(from, -1), today) }).data ?? []

  const goal = settings?.sleepGoalMinutes ?? 450
  const bedGoal = settings?.bedtimeGoal ?? '22:30', wakeGoal = settings?.wakeGoal ?? '06:15'
  const sorted = useMemo(() => [...nights].sort((a, b) => a.date.localeCompare(b.date)), [nights])
  const sum = useMemo(() => sleepSummary(sorted, goal, today), [sorted, goal, today])
  const days = useMemo(() => byBedtimeDay(sorted), [sorted])
  const training = useMemo(() => afterTraining(sorted, activities), [sorted, activities])
  const last = [...sorted].reverse().find((n) => n.minutes != null)
  const todayCall = useMemo(() => readiness(sorted, activities, today), [sorted, activities, today])

  if (settings && !settings.secrets.garmin && !nights.length) {
    return (
      <div className="page">
        <header className="page-header"><div><h1>Sleep</h1></div></header>
        <section className="card">
          <p>Sleep comes from your Garmin watch. Add your Garmin key in Settings and last night shows up here after the next sync.</p>
          <button className="button" onClick={() => setPage('settings')}>Open Settings</button>
        </section>
      </div>
    )
  }

  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
  // Bars start at 5 hours, so a 20-minute difference between nights is visible.
  const FLOOR = 300
  const maxDay = Math.max(...days.map((d) => d.avgMinutes ?? 0), goal) + 15
  const at = (m: number) => `${(Math.max(0, m - FLOOR) / (maxDay - FLOOR)) * 100}%`
  return (
    <div className="page sleep-page">
      <header className="page-header">
        <div>
          <h1>Sleep</h1>
          <p className="subtle">
            From your Garmin watch. Each night is shown under the morning it ends. Goals: {hm(goal)} a night, asleep by {clockText(nightHours(bedGoal))}, up at {clockText(nightHours(wakeGoal))}.{' '}
            <button className="link-button" onClick={() => document.getElementById('sleep-goals')?.scrollIntoView({ behavior: 'smooth' })}>Change</button>
          </p>
        </div>
        <div className="segmented">
          {RANGES.map((r, i) => (
            <button key={r.label} className={i === rangeIndex ? 'active' : ''} onClick={() => setRangeIndex(i)}>
              {r.label}
            </button>
          ))}
        </div>
      </header>

      {last && (
        <section className="card last-night">
          <div className="last-night-head">
            <h2>{last.date === today ? 'Last night' : `The night before ${dayLabel(last.date)}`}</h2>
            {todayCall.hasSleep && <span className={`pill ${todayCall.suggest === 'low' ? 'warn' : 'ok'}`}>Today: {todayCall.suggest === 'low' ? 'Low' : 'Full'}</span>}
          </div>
          <div className="last-night-stats">
            <Big value={hm(last.minutes!)} label={last.minutes! >= goal ? `asleep · goal ${hm(goal)} met` : `asleep · ${dur(goal - last.minutes!)} short of ${hm(goal)}`} tone={last.minutes! >= goal ? 'ok' : 'warn'} />
            <Big value={last.score == null ? '–' : String(last.score)} label="Sleep Score" />
            <Big value={last.hrvAvg == null ? '–' : `${Math.round(last.hrvAvg)} ms`} label={`overnight HRV${last.hrvStatus ? ` · ${last.hrvStatus.toLowerCase()}` : ''}${last.hrvWeekly ? ` (7-day ${Math.round(last.hrvWeekly)})` : ''}`} tone={isLow(last) ? 'warn' : undefined} />
            <Big value={last.start && last.end ? `${clockText(nightHours(last.start))} → ${clockText(nightHours(last.end))}` : '–'} label={`fell asleep → woke (goals ${clockText(nightHours(bedGoal))} → ${clockText(nightHours(wakeGoal))})`} />
          </div>
          {todayCall.hasSleep && <p className="subtle small">{todayCall.why} Praxis opens the morning on this.</p>}
        </section>
      )}

      {settings && <SleepGoalsCard settings={settings} today={today} />}

      <div className="stats sleep-stats">
        <Stat value={sum.avgMinutes == null ? '–' : hm(sum.avgMinutes)} label={`a night, ${sum.nights} night${sum.nights === 1 ? '' : 's'}`} />
        <Stat value={`${sum.atGoal} of ${sum.nights}`} label={`nights at ${hm(goal)} or more (${pct(sum.atGoal, sum.nights)}%)`} />
        <Stat value={sum.debt7 == null ? '–' : sum.debt7 === 0 ? 'None' : dur(sum.debt7)} label="short of your goal, last 7 nights" />
        <Stat value={sum.avgScore == null ? '–' : String(sum.avgScore)} label="average Sleep Score" />
        <Stat value={sum.avgHrv == null ? '–' : `${sum.avgHrv} ms`} label={`average HRV${sum.lowHrv ? ` · ${sum.lowHrv} low night${sum.lowHrv === 1 ? '' : 's'}` : ''}`} />
        <Stat value={sum.bedtimeSpread == null ? '–' : `±${sum.bedtimeSpread} min`} label={`bedtime varies, around ${sum.avgStart == null ? '–' : clockText(sum.avgStart)}`} />
      </div>

      <div className="sleep-grid">
        <section className="card">
          <h2>Time asleep</h2>
          <p className="subtle small chart-caption">Each night, the 7-night average and your goal (dashed)</p>
          {sorted.filter((n) => n.minutes != null).length > 1 ? <SleepNightsChart nights={sorted} goalMinutes={goal} height={220} /> : <p className="subtle">Two nights are needed for a chart.</p>}
        </section>
        <section className="card">
          <h2>Overnight HRV</h2>
          <p className="subtle small chart-caption">Each night in ms, low or poor nights larger and in orange, Garmin's 7-day average as the line</p>
          {sorted.filter((n) => n.hrvAvg != null).length > 1 ? <HrvChart nights={sorted} height={220} /> : <p className="subtle">No HRV yet. It takes Garmin a few nights to start.</p>}
        </section>
        <section className="card">
          <h2>Fell asleep</h2>
          <p className="subtle small chart-caption">Against your bedtime goal (dashed); later is higher</p>
          <ClockChart nights={sorted} which="start" goal={bedGoal} goalLabel="Bedtime goal" frame={[10, 12]} height={190} />
        </section>
        <section className="card">
          <h2>Woke up</h2>
          <p className="subtle small chart-caption">Against your wake-up goal (dashed)</p>
          <ClockChart nights={sorted} which="end" goal={wakeGoal} goalLabel="Wake-up goal" frame={[17.5, 19]} height={190} />
        </section>
        <section className="card">
          <h2>By night of the week</h2>
          <p className="subtle small">Average time asleep by the evening you went to bed, from 5 hours up. The line is your goal.</p>
          <div className="night-bars">
            {days.map((d) => (
              <div key={d.day} className="night-bar">
                <span className="night-bar-day">{d.day.slice(0, 3)}</span>
                <span className="night-bar-track">
                  {d.avgMinutes != null && <span className={`night-bar-fill ${d.avgMinutes < goal ? 'short' : ''}`} style={{ width: at(d.avgMinutes) }} />}
                  <span className="night-bar-goal" style={{ left: at(goal) }} />
                </span>
                <span className="night-bar-value">{d.avgMinutes == null ? '–' : hm(d.avgMinutes)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <h2>After hard training days</h2>
          <p className="subtle small">Nights after a lower-body day, intervals, a hike or 2+ hours of training, against the rest.</p>
          <table className="table compare">
            <thead><tr><th /><th>Nights</th><th>Asleep</th><th>HRV</th></tr></thead>
            <tbody>
              <tr><td>After a hard day</td><td>{training.hard.nights}</td><td>{training.hard.avgMinutes == null ? '–' : hm(training.hard.avgMinutes)}</td><td>{training.hard.avgHrv == null ? '–' : `${training.hard.avgHrv} ms`}</td></tr>
              <tr><td>Other nights</td><td>{training.other.nights}</td><td>{training.other.avgMinutes == null ? '–' : hm(training.other.avgMinutes)}</td><td>{training.other.avgHrv == null ? '–' : `${training.other.avgHrv} ms`}</td></tr>
            </tbody>
          </table>
          {training.hard.nights < 3 && <p className="subtle small">A few more hard days are needed before this says much.</p>}
        </section>
      </div>

      {settings && <SleepWeeks settings={settings} today={today} />}

      <section className="card">
        <h2>Night by night</h2>
        <table className="table nights">
          <thead><tr><th>Morning</th><th>Fell asleep → woke</th><th>Asleep</th><th>Score</th><th>HRV</th></tr></thead>
          <tbody>
            {[...sorted].reverse().slice(0, 21).map((n) => (
              <tr key={n.date}>
                <td>{dayLabel(n.date)}</td>
                <td>{n.start && n.end ? `${clockText(nightHours(n.start))} → ${clockText(nightHours(n.end))}` : '–'}</td>
                <td className={n.minutes != null && n.minutes < goal ? 'short' : ''}>{n.minutes == null ? '–' : hm(n.minutes)}</td>
                <td>{n.score ?? '–'}</td>
                <td className={isLow(n) ? 'short' : ''}>{n.hrvAvg == null ? '–' : `${Math.round(n.hrvAvg)} ms${n.hrvStatus ? ` · ${n.hrvStatus.toLowerCase()}` : ''}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

function Big({ value, label, tone }: { value: string; label: string; tone?: 'ok' | 'warn' }) {
  return (
    <div className={`big ${tone ?? ''}`}>
      <div className="big-value">{value}</div>
      <div className="big-label">{label}</div>
    </div>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  )
}

/**
 * 0.22 Sleep goals: set here (they used to be in Settings), with how the last 30 nights went against each, from Garmin.
 * The charts on this page and on Week draw the same goals as dashed lines.
 */
function SleepGoalsCard({ settings, today }: { settings: PublicSettings; today: string }) {
  const update = useUpdateSettings()
  const from = addDays(today, -59)
  const nights = useQuery({ queryKey: keys.nights(from, today), queryFn: () => api.listNights(from, today) }).data ?? []
  const p = useMemo(
    () => sleepGoalProgress(nights, { minutes: settings.sleepGoalMinutes, bedtime: settings.bedtimeGoal, wake: settings.wakeGoal }, today),
    [nights, settings.sleepGoalMinutes, settings.bedtimeGoal, settings.wakeGoal, today]
  )
  const hasSleep = p.nights > 0
  const rows = [
    {
      id: 'sleep-goal-minutes',
      label: 'Sleep',
      control: (
        <select className="goal-select" value={settings.sleepGoalMinutes} onChange={(e) => update.mutate({ sleepGoalMinutes: Number(e.target.value) })}>
          {SLEEP_CHOICES.map((m) => (
            <option key={m} value={m}>{hm(m)} a night</option>
          ))}
        </select>
      ),
      done: p.atGoal,
      of: p.nights,
      what: 'nights at it'
    },
    {
      id: 'sleep-goal-bedtime',
      label: 'Asleep by',
      control: (
        <select className="goal-select" value={settings.bedtimeGoal} onChange={(e) => update.mutate({ bedtimeGoal: e.target.value })}>
          {BEDTIMES.map((t) => (
            <option key={t} value={t}>{clockText(nightHours(t))}</option>
          ))}
        </select>
      ),
      done: p.bedOnTime,
      of: p.bedNights,
      what: 'nights asleep within 30 min of it'
    },
    {
      id: 'sleep-goal-wake',
      label: 'Up at',
      control: (
        <select className="goal-select" value={settings.wakeGoal} onChange={(e) => update.mutate({ wakeGoal: e.target.value })}>
          {WAKE_TIMES.map((t) => (
            <option key={t} value={t}>{clockText(nightHours(t))}</option>
          ))}
        </select>
      ),
      done: p.wakeOnTime,
      of: p.wakeNights,
      what: 'mornings within 30 min of it'
    }
  ]
  const then = p.previousAtGoal != null && p.previousNights >= 7 ? Math.round((p.previousAtGoal / p.previousNights) * 100) : null
  const now = p.nights ? Math.round((p.atGoal / p.nights) * 100) : null
  return (
    <section className="card sleep-goals" id="sleep-goals">
      <h2>Your sleep goals</h2>
      <p className="subtle small">
        {hasSleep
          ? `The last 30 nights from Garmin.${p.streak > 1 ? ` ${p.streak} nights in a row at your sleep goal.` : ''}${now != null && then != null ? ` ${now}% of nights at your goal, ${now > then ? 'up from' : now < then ? 'down from' : 'the same as'} ${then}% the 30 before.` : ''}`
          : 'Connect Garmin in Settings to see how your nights measure up.'}
      </p>
      <ul className="sleep-goal-list">
        {rows.map((r) => (
          <li key={r.id} id={r.id}>
            <span className="sleep-goal-label">{r.label}</span>
            {r.control}
            {hasSleep && r.of > 0 ? (
              <span className="sleep-goal-progress">
                <span className="sleep-goal-track">
                  <span className="sleep-goal-fill" style={{ width: `${(r.done / r.of) * 100}%` }} />
                </span>
                <span className="subtle small">
                  {r.done} of {r.of} {r.what}
                </span>
              </span>
            ) : (
              <span />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Week by week, the last 16 weeks (it was on Progress). */
function SleepWeeks({ settings, today }: { settings: PublicSettings; today: string }) {
  const from = addDays(weekStartOf(today), -7 * 15)
  const nights = useQuery({ queryKey: keys.nights(from, today), queryFn: () => api.listNights(from, today) }).data ?? []
  return <SleepCard nights={nights} settings={settings} today={today} />
}
