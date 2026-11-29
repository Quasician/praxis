// 0.24 Reading: the reading habit (sessions, from the recurring reading task) and the reading plan (one Todoist task per
// book in the Reading List project: rounds of a novel and a nonfiction book, each with a finish-by date).
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, toLocalDate, weekStartOf } from '@shared/logic'
import { habitStatus } from '@shared/habits'
import { daysLeft, type Book, type ReadingView, type Round } from '@shared/reading'
import { api, errorText, keys, useInvalidate, useSettings } from '../api'
import { useUi } from '../store'
import { monthDay, weekday } from '../format'
import { StrengthRow, TodayCard } from './HabitsPage'

const ALL = '1900-01-01'
const KEY = ['reading'] as const
const YEAR_MONTH = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthYear = (d: string) => YEAR_MONTH.format(new Date(`${d}T00:00:00Z`))
const shortDate = (d: string, today: string) => (d.slice(0, 4) === today.slice(0, 4) ? monthDay(d) : `${monthDay(d)}, ${d.slice(0, 4)}`)

export function ReadingPage() {
  const today = toLocalDate(new Date())
  const settings = useSettings().data
  const view = useQuery({ queryKey: KEY, queryFn: () => api.readingPlan(), staleTime: 5 * 60_000 })
  const activities = useQuery({ queryKey: keys.activities(ALL, today), queryFn: () => api.listActivities(ALL, today) })
  const [refreshing, setRefreshing] = useState(false)
  const invalidate = useInvalidate()

  async function refresh() {
    setRefreshing(true)
    try {
      await api.readingPlan(true)
      invalidate('reading')
    } finally {
      setRefreshing(false)
    }
  }

  const habit = settings?.habits.find((h) => h.kind === 'read' && !h.queued) ?? null
  const status = useMemo(() => (habit ? habitStatus(habit, activities.data ?? [], today) : null), [habit, activities.data, today])
  const sessions = (activities.data ?? []).filter((a) => a.kind === 'read')
  const weekStart = weekStartOf(today)
  const thisWeek = sessions.filter((a) => a.date >= weekStart).length
  const recovery = !!settings?.recoveryUntil && today <= settings.recoveryUntil

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Reading</h1>
          <p className="subtle">
            The habit is the sessions; the plan is the books. Finishing a book is ticking its task, here or in Todoist.
          </p>
        </div>
        <div className="row">
          <button className="button ghost" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh from Todoist'}
          </button>
        </div>
      </header>

      {view.error && <p className="error">{errorText(view.error)}</p>}

      <div className="two-col">
        <div className="col">
          {status && status.habit.active ? (
            <>
              <TodayCard status={status} recovery={recovery} />
              <section className="card">
                <h2>The habit</h2>
                <StrengthRow status={status} today={today} onEdit={() => useUi.getState().setPage('habits')} />
                <p className="subtle small">
                  {thisWeek} session{thisWeek === 1 ? '' : 's'} this week · {sessions.length} in all
                  {sessions.length > 0 && ` · last ${weekday(sessions.at(-1)!.date)} ${monthDay(sessions.at(-1)!.date)}`}
                </p>
              </section>
            </>
          ) : (
            <TrackCard view={view.data} pausedName={habit && !habit.active ? habit.name : null} />
          )}
          {view.data?.plan && <NowReading view={view.data} today={today} />}
        </div>
        <div className="col">{view.data && <PlanCard view={view.data} today={today} />}</div>
      </div>
    </div>
  )
}

/** No reading habit yet: offer to make the recurring reading task one. */
function TrackCard({ view, pausedName }: { view: ReadingView | undefined; pausedName: string | null }) {
  const invalidate = useInvalidate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!view) return null
  if (!view.connected) return <section className="card"><h2>Reading habit</h2><p className="subtle">Add your Todoist token in Settings to bring in your reading.</p></section>
  if (pausedName)
    return <section className="card"><h2>Reading habit</h2><p className="subtle">“{pausedName}” is paused: its Todoist task has no repeating date right now. Give it one and it picks up where it left off.</p></section>
  const t = view.sessionTask
  async function track() {
    if (!t) return
    setBusy(true)
    setError(null)
    try {
      await api.trackReading(t.id)
      invalidate('settings', 'reading', 'activities')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card">
      <h2>Reading habit</h2>
      {t ? (
        <>
          <p>
            Track <strong>{t.content}</strong> as a habit: every session ticked here, in Todoist or in Praxis counts, with a
            strength that grows the way your other habits do.
          </p>
          <p className="subtle small">This adds the @habit label to that task in Todoist. Its days and time stay as they are.</p>
          <button className="button" disabled={busy} onClick={track}>{busy ? 'Adding…' : 'Track it as a habit'}</button>
        </>
      ) : (
        <p className="subtle">No repeating reading task in Todoist yet. Add one (say “📚 Reading time, every wed, sat at 6:30am”) and it shows up here.</p>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  )
}

/** The current round, and anything you're reading off the plan. */
function NowReading({ view, today }: { view: ReadingView; today: string }) {
  const plan = view.plan!
  const cur = plan.current
  return (
    <section className="card">
      <h2>Now reading{cur ? ` · Round ${cur.n}${plan.total ? ` of ${plan.total}` : ''}` : ''}</h2>
      {!cur && !plan.offPlan.length && <p className="subtle">{plan.booksInPlan ? 'Every book in the plan is finished.' : `Nothing open in ${view.project}.`}</p>}
      {cur && cur.books.filter((b) => !b.finished).map((b) => <BookRow key={b.id} book={b} today={today} />)}
      {cur && cur.books.filter((b) => b.finished).map((b) => <p key={b.id} className="subtle small">✓ {b.title}, finished {monthDay(b.finished!)}</p>)}
      {plan.offPlan.length > 0 && (
        <>
          <h3 className="reading-sub">Also reading</h3>
          {plan.offPlan.map((b) => <BookRow key={b.id} book={b} today={today} />)}
        </>
      )}
      {plan.current && (() => {
        const next = plan.rounds.find((r) => r.state === 'next')
        return next ? <p className="subtle small">Up next: {next.books.map((b) => b.title).join(' + ')}{next.start ? `, from ${shortDate(next.start, today)}` : ''}.</p> : null
      })()}
    </section>
  )
}

function BookRow({ book: b, today }: { book: Book; today: string }) {
  const invalidate = useInvalidate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const left = daysLeft(b, today)
  async function finish() {
    setBusy(true)
    setError(null)
    try {
      await api.finishBook(b.id)
      await api.readingPlan(true)
      invalidate('reading')
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }
  return (
    <div className={`book-row${left !== null && left < 0 ? ' late' : ''}`}>
      <span className={`book-type ${b.type}`}>{b.type === 'fiction' ? 'Novel' : b.type === 'nonfiction' ? 'Nonfiction' : 'Book'}</span>
      <div className="book-main">
        <strong>{b.title}</strong>
        {b.note && <span className="subtle small"> · {b.note}</span>}
        <div className="subtle small">
          {b.finishBy
            ? left! < 0 ? `${-left!} day${left === -1 ? '' : 's'} past its finish-by date (${monthDay(b.finishBy)})`
              : left === 0 ? 'Finish by today' : `Finish by ${weekday(b.finishBy)} ${shortDate(b.finishBy, today)} · ${left} day${left === 1 ? '' : 's'} left`
            : 'No finish-by date'}
        </div>
        {error && <p className="error small">{error}</p>}
      </div>
      <button className="button ghost small" disabled={busy} onClick={finish}>{busy ? '…' : 'Finished'}</button>
    </div>
  )
}

/** All the rounds, and what's been finished. */
function PlanCard({ view, today }: { view: ReadingView; today: string }) {
  const [all, setAll] = useState(false)
  if (!view.connected) return null
  if (!view.found)
    return <section className="card"><h2>The plan</h2><p className="subtle">No Todoist project called “{view.project}”. Put one task per book there and it shows up here.</p></section>
  const plan = view.plan!
  if (!plan.rounds.length) return null
  const shown: Round[] = all ? plan.rounds : plan.rounds.filter((r) => r.state !== 'done').slice(0, 6)
  const pct = plan.booksInPlan ? Math.round((plan.booksDone / plan.booksInPlan) * 100) : 0
  const recent = plan.finished.filter((b) => b.finished! >= addDays(today, -365))
  return (
    <section className="card">
      <h2>The plan</h2>
      <p className="subtle small">
        {plan.booksDone} of {plan.booksInPlan} books finished · {plan.rounds.filter((r) => r.state === 'done').length} of {plan.total || plan.rounds.length} rounds
        {plan.endsOn && ` · ends ${monthYear(plan.endsOn)}`}
      </p>
      <div className="reading-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${Math.max(1, pct)}%` }} /></div>
      <ol className="rounds">
        {shown.map((r) => (
          <li key={r.n} className={`round ${r.state}`}>
            <span className="round-n">{r.state === 'done' ? '✓' : r.n}</span>
            <div>
              <div>
                {r.books.map((b, i) => (
                  <span key={b.id} className={b.finished ? 'book-done' : undefined}>
                    {i > 0 && ' + '}
                    {b.title}
                  </span>
                ))}
              </div>
              <div className="subtle small">
                {r.state === 'now' ? 'Now' : r.state === 'next' ? 'Next' : ''}
                {r.state === 'now' || r.state === 'next' ? ' · ' : ''}
                {r.start && r.finishBy ? `${shortDate(r.start, today)} → ${shortDate(r.finishBy, today)}` : r.finishBy ? `until ${shortDate(r.finishBy, today)}` : r.start ? `from ${shortDate(r.start, today)}` : 'no dates'}
                {r.books[0]?.note && ` · ${[...new Set(r.books.map((b) => b.note).filter(Boolean))].join(' · ')}`}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {plan.rounds.length > shown.length || all ? (
        <button className="link" onClick={() => setAll((x) => !x)}>{all ? 'Show fewer' : `Show all ${plan.rounds.length} rounds`}</button>
      ) : null}
      {recent.length > 0 && (
        <>
          <h3 className="reading-sub">Finished this year</h3>
          <ul className="finished-books">
            {recent.map((b) => <li key={b.id}>{b.title} <span className="subtle small">· {monthDay(b.finished!)}</span></li>)}
          </ul>
        </>
      )}
    </section>
  )
}
