// 0.24 Reading: the reading habit (sessions, from the recurring reading task) and the reading plan (one Todoist task per
// book in the Reading List project: rounds of a novel and a nonfiction book, each with a finish-by date).
// Books can be added, changed, moved and removed here, rounds reordered and their dates moved, and the plan searched.
import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, daysBetween, toLocalDate, weekStartOf } from '@shared/logic'
import { habitStatus } from '@shared/habits'
import { daysLeft, type Book, type BookType, type ReadingPlan, type ReadingView, type Round } from '@shared/reading'
import { allBooks, canMoveRound, findDuplicate, normalTitle, placeDates, searchBooks, type BookPlace, type EditOptions, type PlanEdit } from '@shared/readingEdit'
import { api, errorText, keys, useInvalidate, useSettings } from '../api'
import { useUi } from '../store'
import { monthDay, weekday } from '../format'
import { StrengthRow, TodayCard } from './HabitsPage'
import { isMac } from '../platform'
import { Icon } from '../../../Icon'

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
  const [editing, setEditing] = useState<Editing | null>(null)
  const [lastChange, setLastChange] = useState<string | null>(null)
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
          {view.data?.connected && (
            <button className="button" onClick={() => setEditing({})}>
              Add a book
            </button>
          )}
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
          {view.data?.plan && <NowReading view={view.data} today={today} onEdit={setEditing} onChanged={setLastChange} />}
          {view.data?.plan && <KeepLine view={view.data} />}
        </div>
        <div className="col">
          {view.data && <PlanCard view={view.data} today={today} onEdit={setEditing} lastChange={lastChange} onChanged={setLastChange} />}
        </div>
      </div>
      {editing && view.data && (
        <BookEditor
          view={view.data}
          today={today}
          editing={editing}
          onClose={() => setEditing(null)}
          onDone={(summary) => {
            setLastChange(summary)
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

/**
 * 0.26 A line worth keeping: the passage goes into the book's note in your Obsidian vault, under "Passages", with the
 * page and the day. The commonplace book fills up as a side effect of reading.
 */
export function KeepLine({ view }: { view: ReadingView }) {
  const invalidate = useInvalidate()
  const plan = view.plan!
  const books = [...(plan.current?.books.filter((b) => !b.finished) ?? []), ...plan.offPlan]
  const [bookId, setBookId] = useState('')
  const [text, setText] = useState('')
  const [page, setPage] = useState('')
  const [folder, setFolder] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [kept, setKept] = useState<{ id: string; title: string } | null>(null)
  if (!books.length) return null
  const book = books.find((b) => b.id === bookId) ?? books[0]

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  const useVault = () =>
    run(async () => {
      await api.updateSettings({ vaultPath: folder.trim() })
      invalidate('settings', 'reading')
    })
  const keep = () =>
    run(async () => {
      await api.keepLine({ taskId: book.id, text, page })
      setKept({ id: book.id, title: book.title })
      setText('')
      setPage('')
    })

  return (
    <section className="card" id="keep-line">
      <h2>A line worth keeping?</h2>
      {!view.vault ? (
        <>
          <p className="subtle small">
            Passages go into a note per book in your Obsidian vault. Set the vault in Planner settings → Notes in Obsidian,
            or give its folder here.
          </p>
          <div className="row">
            <input aria-label="Vault folder" placeholder={isMac ? '~/Documents/Atelier' : 'G:\\Atelier'} value={folder} onChange={(e) => setFolder(e.target.value)} style={{ flex: 1 }} />
            <button className="button ghost" disabled={busy || !folder.trim()} onClick={useVault}>Use this vault</button>
          </div>
        </>
      ) : (
        <>
          <div className="row keep-row">
            {books.length > 1 ? (
              <select aria-label="Book" value={book.id} onChange={(e) => setBookId(e.target.value)}>
                {books.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            ) : (
              <strong>{book.title}</strong>
            )}
            <input aria-label="Page or chapter" className="keep-page" placeholder="Page" maxLength={40} value={page} onChange={(e) => setPage(e.target.value)} />
          </div>
          <textarea aria-label="The passage" rows={3} maxLength={4000} placeholder="The passage, in the book's words" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <button className="button" disabled={busy || !text.trim()} onClick={keep}>{busy ? 'Keeping…' : 'Keep it'}</button>
            {kept && (
              <span className="subtle small">
                Kept in “{kept.title}”.{' '}
                <button className="link" onClick={() => api.openBookNote(kept.id).catch((err) => setError(errorText(err)))}>Open the note</button>
              </span>
            )}
          </div>
        </>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  )
}

/** What the book form opens on: a book to change, or a new one (maybe with a place or title in mind). */
export interface Editing {
  book?: Book
  place?: BookPlace
  title?: string
}

/** Sends an edit to Todoist, then reads the plan again. Returns the line to show, e.g. "Added “Jade City” · 3 changes". */
async function sendEdit(edit: PlanEdit, opts?: EditOptions): Promise<string> {
  const r = await api.editReading(edit, opts)
  await api.readingPlan(true)
  return r.changed ? `${r.summary} · ${r.changed} change${r.changed === 1 ? '' : 's'} in Todoist` : `${r.summary} · nothing to change`
}

/** The round you're reading now (and any with a finished book): a new round can't go in before it. */
const lockedUpTo = (plan: ReadingPlan) => Math.max(0, plan.current?.n ?? 0, ...plan.rounds.filter((r) => r.books.some((b) => b.finished)).map((r) => r.n))
const roundLabel = (r: Round) => `Round ${r.n}: ${r.books.map((b) => b.title).join(' + ')}`
const KIND_NAMES: Record<BookType, string> = { fiction: 'Novel', nonfiction: 'Nonfiction', other: 'Book' }

/** No reading habit yet: offer to make the recurring reading task one. */
export function TrackCard({ view, pausedName }: { view: ReadingView | undefined; pausedName: string | null }) {
  const invalidate = useInvalidate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!view) return null
  if (!view.connected) return <section className="card"><h2>Reading habit</h2><p className="subtle">Connect Todoist to bring in your reading.</p></section>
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
          <p className="subtle small">The task's days and time stay as they are.</p>
          <button className="button" disabled={busy} onClick={track}>{busy ? 'Adding…' : 'Track it as a habit'}</button>
        </>
      ) : (
        <p className="subtle">No repeating reading task in Todoist yet. Add one (say “Reading time, every wed, sat at 6:30am”) and it shows up here.</p>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  )
}

/** The current round, and anything you're reading off the plan. */
export function NowReading({ view, today, onEdit, onChanged }: { view: ReadingView; today: string; onEdit: (e: Editing) => void; onChanged: (s: string) => void }) {
  const plan = view.plan!
  const cur = plan.current
  const invalidate = useInvalidate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Finished the round before early: the next one is still set to start later.
  const early = cur && cur.start && cur.start > today && plan.rounds[0]?.n !== cur.n && !cur.books.some((b) => b.finished) ? cur : null
  async function startToday() {
    if (!early) return
    setBusy(true)
    setError(null)
    try {
      onChanged(await sendEdit({ op: 'startRound', n: early.n, date: today }))
      invalidate('reading')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card">
      <h2>Now reading{cur ? ` · Round ${cur.n}${plan.total ? ` of ${plan.total}` : ''}` : ''}</h2>
      {!cur && !plan.offPlan.length && <p className="subtle">{plan.booksInPlan ? 'Every book in the plan is finished.' : `Nothing open in ${view.project}.`}</p>}
      {early && (
        <div className="reading-nudge">
          <p>
            Round {early.n} is set to start {weekday(early.start!)} {shortDate(early.start!, today)}. You've finished the round before:
            start it today and move the rest of the plan up {daysBetween(today, early.start!)} days?
          </p>
          <button className="button small" disabled={busy} onClick={startToday}>{busy ? 'Moving…' : 'Start it today'}</button>
          {error && <p className="error small">{error}</p>}
        </div>
      )}
      {cur && cur.books.filter((b) => !b.finished).map((b) => <BookRow key={b.id} book={b} today={today} notes={!!view.vault} onEdit={() => onEdit({ book: b })} onChanged={onChanged} />)}
      {cur && cur.books.filter((b) => b.finished).map((b) => <p key={b.id} className="subtle small"><Icon name="check" /> {b.title}, finished {monthDay(b.finished!)}</p>)}
      {plan.offPlan.length > 0 && (
        <>
          <h3 className="reading-sub">Also reading</h3>
          {plan.offPlan.map((b) => <BookRow key={b.id} book={b} today={today} notes={!!view.vault} onEdit={() => onEdit({ book: b })} onChanged={onChanged} />)}
        </>
      )}
      {plan.current && (() => {
        const next = plan.rounds.find((r) => r.state === 'next')
        return next ? <p className="subtle small">Up next: {next.books.filter((b) => !b.finished).map((b) => b.title).join(' + ')}{next.start ? `, from ${shortDate(next.start, today)}` : ''}.</p> : null
      })()}
    </section>
  )
}

/** Ticks a book's task off in Todoist and reads the plan again, from wherever the book is listed. */
function FinishButton({ book, className, onChanged, onError }: { book: Book; className: string; onChanged: (s: string) => void; onError: (s: string | null) => void }) {
  const invalidate = useInvalidate()
  const [busy, setBusy] = useState(false)
  async function finish() {
    setBusy(true)
    onError(null)
    try {
      await api.finishBook(book.id)
      onChanged(`Finished “${book.title}”`)
      await api.readingPlan(true)
      invalidate('reading')
    } catch (err) {
      onError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return <button type="button" className={className} aria-label={`Finished “${book.title}”`} disabled={busy} onClick={finish}>{busy ? 'Saving…' : 'Finished'}</button>
}

function BookRow({ book: b, today, notes, onEdit, onChanged }: { book: Book; today: string; notes: boolean; onEdit: () => void; onChanged: (s: string) => void }) {
  const [error, setError] = useState<string | null>(null)
  const left = daysLeft(b, today)
  return (
    <div className={`book-row${left !== null && left < 0 ? ' late' : ''}`}>
      <span className={`book-type ${b.type}`}>{KIND_NAMES[b.type]}</span>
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
      {notes && <button className="link" title="Open this book's note in Obsidian" onClick={() => api.openBookNote(b.id).catch((err) => setError(errorText(err)))}>Notes</button>}
      <button className="link" onClick={onEdit}>Edit</button>
      <FinishButton book={b} className="button ghost small" onChanged={onChanged} onError={setError} />
    </div>
  )
}

/** All the rounds, and what's been finished; search, and the round tools. */
export function PlanCard({
  view,
  today,
  onEdit,
  lastChange,
  onChanged
}: {
  view: ReadingView
  today: string
  onEdit: (e: Editing) => void
  lastChange: string | null
  onChanged: (s: string) => void
}) {
  const [all, setAll] = useState(false)
  const [query, setQuery] = useState('')
  const [openRound, setOpenRound] = useState<number | null>(null)
  const [tidying, setTidying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const invalidate = useInvalidate()
  const plan = view.plan
  const results = useMemo(() => (plan && query.trim() ? searchBooks(plan, query) : []), [plan, query])
  if (!view.connected) return null
  if (!view.found)
    return (
      <section className="card">
        <h2>The plan</h2>
        <p className="subtle">No Todoist project called “{view.project}” yet. Add a book and Praxis makes it, one task per book.</p>
        <button className="button" onClick={() => onEdit({})}>Add a book</button>
      </section>
    )
  if (!plan) return null
  const shown: Round[] = all ? plan.rounds : plan.rounds.filter((r) => r.state !== 'done').slice(0, 6)
  const pct = plan.booksInPlan ? Math.round((plan.booksDone / plan.booksInPlan) * 100) : 0
  const recent = plan.finished.filter((b) => b.finished! >= addDays(today, -365))

  async function tidy() {
    setTidying(true)
    setError(null)
    try {
      onChanged(await sendEdit({ op: 'tidy' }))
      invalidate('reading')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setTidying(false)
    }
  }

  return (
    <section className="card">
      <h2>The plan</h2>
      <p className="subtle small">
        {plan.booksDone} of {plan.booksInPlan} books finished · {plan.rounds.filter((r) => r.state === 'done').length} of {plan.total || plan.rounds.length} rounds
        {plan.endsOn && ` · ends ${monthYear(plan.endsOn)}`}
      </p>
      <div className="reading-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${Math.max(1, pct)}%` }} /></div>
      <input
        type="search"
        className="reading-search"
        placeholder="Search the plan: a title, a series or a theme"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
      />
      {lastChange && <p className="subtle small reading-done-line"><Icon name="check" /> {lastChange}</p>}
      {error && <p className="error small">{error}</p>}

      {query.trim() ? (
        <SearchResults plan={plan} results={results} query={query} today={today} onEdit={onEdit} onChanged={onChanged} onError={setError} />
      ) : (
        <>
          {!plan.rounds.length && <p className="subtle">No books in rounds yet. Add one to start the plan.</p>}
          <ol className="rounds">
            {shown.map((r) => (
              <li key={r.n} className={`round ${r.state}${openRound === r.n ? ' open' : ''}`}>
                <span className="round-n">{r.state === 'done' ? <Icon name="check" bold /> : r.n}</span>
                <div className="round-main">
                  <button
                    className="round-head"
                    disabled={r.state === 'done'}
                    aria-expanded={openRound === r.n}
                    title={r.state === 'done' ? undefined : 'Finish a book or change this round'}
                    onClick={() => setOpenRound((x) => (x === r.n ? null : r.n))}
                  >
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
                  </button>
                  {openRound === r.n && r.state !== 'done' && <RoundTools plan={plan} round={r} today={today} onEdit={onEdit} onChanged={onChanged} />}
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
          <p className="subtle small reading-tidy">
            Click a round to finish a book or change it. Changed the list in Todoist?{' '}
            <button className="link-button" disabled={tidying} onClick={tidy}>{tidying ? 'Tidying…' : 'Tidy the plan'}</button> to put the round
            numbers, pairings and dates back in step.
          </p>
        </>
      )}
    </section>
  )
}

/** Books matching the search, each with where it is in the plan. */
function SearchResults({ plan, results, query, today, onEdit, onChanged, onError }: { plan: ReadingPlan; results: Book[]; query: string; today: string; onEdit: (e: Editing) => void; onChanged: (s: string) => void; onError: (s: string | null) => void }) {
  const stateOf = (b: Book) => plan.rounds.find((r) => r.n === b.round)?.state
  if (!results.length)
    return (
      <div className="search-empty">
        <p className="subtle">Nothing in the plan matches “{query.trim()}”.</p>
        <button className="button small" onClick={() => onEdit({ title: query.trim() })}>Add “{query.trim()}”</button>
      </div>
    )
  return (
    <ul className="search-results">
      {results.map((b) => {
        const st = stateOf(b)
        return (
          <li key={b.id}>
            <span className={`book-type ${b.type}`}>{KIND_NAMES[b.type]}</span>
            <div className="book-main">
              <strong>{b.title}</strong>
              {b.note && <span className="subtle small"> · {b.note}</span>}
              <div className="subtle small">
                {b.finished
                  ? `Finished ${shortDate(b.finished, today)}${b.round !== null ? ` · round ${b.round}` : ''}`
                  : b.round === null
                    ? `Off the plan${b.finishBy ? ` · finish by ${shortDate(b.finishBy, today)}` : ''}`
                    : `Round ${b.round}${st === 'now' ? ' · now' : st === 'next' ? ' · next' : ''}${b.start ? ` · from ${shortDate(b.start, today)}` : ''}${b.finishBy ? ` · finish by ${shortDate(b.finishBy, today)}` : ''}`}
              </div>
            </div>
            {!b.finished && <button className="link" onClick={() => onEdit({ book: b })}>Edit</button>}
            {!b.finished && <FinishButton book={b} className="button ghost small" onChanged={onChanged} onError={onError} />}
          </li>
        )
      })}
    </ul>
  )
}

/** An open round's tools: edit its books, add one, move it earlier or later, start it on another day. */
function RoundTools({ plan, round: r, today, onEdit, onChanged }: { plan: ReadingPlan; round: Round; today: string; onEdit: (e: Editing) => void; onChanged: (s: string) => void }) {
  const invalidate = useInvalidate()
  const [date, setDate] = useState(r.start ?? today)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lock = lockedUpTo(plan)
  const canEarlier = canMoveRound(plan, r.n, -1)
  const canLater = canMoveRound(plan, r.n, 1)
  async function run(label: string, edit: PlanEdit) {
    setBusy(label)
    setError(null)
    try {
      onChanged(await sendEdit(edit))
      invalidate('reading')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="round-tools">
      <ul className="round-books">
        {r.books.map((b) => (
          <li key={b.id}>
            <span className={b.finished ? 'book-done' : undefined}>{b.title}</span>
            <span className="subtle small">
              {' '}· {KIND_NAMES[b.type]}
              {b.finished ? `, finished ${monthDay(b.finished)}` : b.finishBy ? `, finish by ${shortDate(b.finishBy, today)}` : ''}
            </span>
            {!b.finished && <button className="link" onClick={() => onEdit({ book: b })}>Edit</button>}
            {!b.finished && <FinishButton book={b} className="button ghost small" onChanged={onChanged} onError={setError} />}
          </li>
        ))}
      </ul>
      <div className="form-row tight">
        <button className="button ghost small" onClick={() => onEdit({ place: { kind: 'round', n: r.n } })}>Add a book to this round</button>
        <button className="button ghost small" disabled={r.n < lock} onClick={() => onEdit({ place: { kind: 'new', after: r.n } })}>New round after it</button>
        <button className="button ghost small" disabled={!canEarlier || !!busy} onClick={() => run('earlier', { op: 'moveRound', n: r.n, dir: -1 })}>
          {busy === 'earlier' ? 'Moving…' : <><Icon name="arrow-up" /> Earlier</>}
        </button>
        <button className="button ghost small" disabled={!canLater || !!busy} onClick={() => run('later', { op: 'moveRound', n: r.n, dir: 1 })}>
          {busy === 'later' ? 'Moving…' : <><Icon name="arrow-down" /> Later</>}
        </button>
      </div>
      <form
        className="form-row tight"
        onSubmit={(e) => {
          e.preventDefault()
          if (date) void run('start', { op: 'startRound', n: r.n, date })
        }}
      >
        <label className="inline-label">
          Starts
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <button className="button small" disabled={!!busy || !date || date === r.start}>{busy === 'start' ? 'Moving…' : 'Move the dates'}</button>
        <span className="subtle small">The rounds after it move too, so each starts when the one before ends.</span>
      </form>
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

/** Add a book, or change one: what it is, where it goes in the plan, and its dates. */
export function BookEditor({ view, today, editing, onClose, onDone }: { view: ReadingView; today: string; editing: Editing; onClose: () => void; onDone: (summary: string) => void }) {
  const invalidate = useInvalidate()
  const plan = view.plan
  const rounds = plan?.rounds ?? []
  const book = editing.book
  const lock = plan ? lockedUpTo(plan) : 0
  const openRounds = rounds.filter((r) => r.state !== 'done')
  const lastN = rounds.at(-1)?.n ?? 0
  const afterChoices = [...(lock === 0 ? [0] : []), ...rounds.filter((r) => r.n >= lock).map((r) => r.n)]
  const length = book?.start && book.finishBy ? daysBetween(book.start, book.finishBy) : null

  const firstPlace: BookPlace =
    editing.place ?? (book ? (book.round !== null ? { kind: 'round', n: book.round } : { kind: 'off' }) : { kind: 'new', after: lastN })
  const firstDates = book && !editing.place ? { start: book.start, finishBy: book.finishBy } : placeDates(rounds, firstPlace, today, length)

  const [title, setTitle] = useState(book?.title ?? editing.title ?? '')
  const [type, setType] = useState<BookType>(book?.type ?? (editing.place?.kind === 'round' ? missingType(rounds.find((r) => r.n === (editing.place as { n: number }).n)) : 'fiction'))
  const [note, setNote] = useState(book?.note ?? '')
  const [kind, setKind] = useState<BookPlace['kind']>(firstPlace.kind)
  const [roundN, setRoundN] = useState(firstPlace.kind === 'round' ? firstPlace.n : (plan?.current?.n ?? openRounds[0]?.n ?? 1))
  const [after, setAfter] = useState(firstPlace.kind === 'new' ? firstPlace.after : lastN)
  const [start, setStart] = useState(firstDates.start ?? '')
  const [finishBy, setFinishBy] = useState(firstDates.finishBy ?? '')
  const [chain, setChain] = useState(true)
  const [ackDup, setAckDup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const place: BookPlace = kind === 'round' ? { kind, n: roundN } : kind === 'new' ? { kind, after } : { kind: 'off' }
  const dup = useMemo(() => {
    if (!plan || !title.trim()) return null
    if (book && normalTitle(book.title) === normalTitle(title)) return null
    return findDuplicate(title, allBooks(plan), book?.id)
  }, [plan, title, book])

  /** A new place brings that place's dates, unless it's where the book already is. */
  function moveTo(next: BookPlace) {
    setKind(next.kind)
    if (next.kind === 'round') setRoundN(next.n)
    if (next.kind === 'new') setAfter(next.after)
    const here = book && ((next.kind === 'round' && next.n === book.round) || (next.kind === 'off' && book.round === null))
    const d = here ? { start: book!.start, finishBy: book!.finishBy } : placeDates(rounds, next, today, length)
    setStart(d.start ?? '')
    if (next.kind !== 'off' || !book) setFinishBy(d.finishBy ?? (next.kind === 'off' ? finishBy : ''))
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return setError('A book needs a title.')
    // A title that's already in the list is raised first; a second press adds it anyway.
    if (dup && !ackDup) {
      setAckDup(true)
      return
    }
    setBusy(true)
    setError(null)
    const fields = { title, type, note: note.trim() || null, start: kind === 'off' ? null : start || null, finishBy: finishBy || null }
    const edit: PlanEdit = book ? { op: 'update', id: book.id, book: fields, place } : { op: 'add', book: fields, place, allowDuplicate: ackDup }
    try {
      const summary = await sendEdit(edit, { chain })
      invalidate('reading')
      onDone(summary)
    } catch (err) {
      const msg = errorText(err)
      if (msg.startsWith('DUPLICATE:')) {
        setAckDup(true)
        setError(msg.replace(/^DUPLICATE:\s*/, '') + ' Add it anyway?')
      } else setError(msg)
      setBusy(false)
    }
  }

  async function remove() {
    if (!book) return
    if (!window.confirm(`Delete “${book.title}” from Todoist? Its task goes for good. To keep it without a round, choose “Off the plan” instead.`)) return
    setBusy(true)
    setError(null)
    try {
      const summary = await sendEdit({ op: 'remove', id: book.id }, { chain })
      invalidate('reading')
      onDone(summary)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  const dupWhere = dup
    ? dup.finished
      ? `you finished it ${shortDate(dup.finished, today)}`
      : dup.round !== null
        ? `it's in round ${dup.round}${dup.finishBy ? `, to finish by ${shortDate(dup.finishBy, today)}` : ''}`
        : "you're reading it off the plan"
    : ''

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>{book ? 'Edit book' : 'Add a book'}</h2>
        <div className="form-row">
          <label className="grow">
            Title
            <input
              autoFocus
              value={title}
              maxLength={160}
              onChange={(e) => {
                setTitle(e.target.value)
                setAckDup(false)
              }}
              placeholder="e.g. Jade City"
            />
          </label>
          <label>
            Kind
            <select value={type} onChange={(e) => setType(e.target.value as BookType)}>
              <option value="fiction">Novel</option>
              <option value="nonfiction">Nonfiction</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>
        {dup && (
          <div className={`dup-warning${ackDup ? ' strong' : ''}`} role="alert">
            <strong>Already in your list:</strong> “{dup.title}”{dup.note ? ` (${dup.note})` : ''}, {dupWhere}.
            {ackDup ? ` Press ${book ? 'Save' : 'Add'} anyway to ${book ? 'keep this title' : 'add it a second time'}.` : ' Change the title, or add it anyway.'}
          </div>
        )}
        <label>
          Series or theme
          <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Green Bone Saga — Book 1 of 3, or Creativity" />
        </label>
        <div className="form-row">
          <label>
            Where
            <select
              value={kind}
              onChange={(e) => {
                const k = e.target.value as BookPlace['kind']
                moveTo(k === 'round' ? { kind: k, n: roundN } : k === 'new' ? { kind: k, after } : { kind: 'off' })
              }}
            >
              {openRounds.length > 0 && <option value="round">In a round</option>}
              <option value="new">In a new round</option>
              <option value="off">Off the plan (reading it anyway)</option>
            </select>
          </label>
          {kind === 'round' && (
            <label className="grow">
              Round
              <select value={roundN} onChange={(e) => moveTo({ kind: 'round', n: Number(e.target.value) })}>
                {openRounds.map((r) => (
                  <option key={r.n} value={r.n}>{roundLabel(r)}</option>
                ))}
              </select>
            </label>
          )}
          {kind === 'new' && (
            <label className="grow">
              Goes
              <select value={after} onChange={(e) => moveTo({ kind: 'new', after: Number(e.target.value) })}>
                {afterChoices.map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? 'Before round 1' : n === lastN ? `At the end, after round ${n}` : `After ${roundLabel(rounds.find((r) => r.n === n)!)}`}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="form-row">
          {kind !== 'off' && (
            <label>
              Starts
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
          )}
          <label>
            Finish by
            <input type="date" value={finishBy} min={kind !== 'off' && start ? start : undefined} onChange={(e) => setFinishBy(e.target.value)} />
          </label>
        </div>
        {kind !== 'off' || (book && book.round !== null) ? (
          <label className="checkbox-row">
            <input type="checkbox" checked={chain} onChange={(e) => setChain(e.target.checked)} />
            Later rounds move to follow on, so each starts when the one before ends
          </label>
        ) : null}
        {error && <p className="error small">{error}</p>}
        <div className="row">
          <button className="button" disabled={busy}>
            {busy ? 'Saving…' : ackDup && dup ? (book ? 'Save anyway' : 'Add anyway') : book ? 'Save' : 'Add'}
          </button>
          <button type="button" className="button ghost" onClick={onClose}>Cancel</button>
          {book && (
            <button type="button" className="button ghost danger-button" disabled={busy} onClick={remove}>Delete</button>
          )}
        </div>
      </form>
    </div>
  )
}

/** A book added to a round is most likely the kind it doesn't have yet. */
function missingType(r: Round | undefined): BookType {
  if (!r) return 'fiction'
  return r.books.some((b) => b.type === 'fiction') && !r.books.some((b) => b.type === 'nonfiction') ? 'nonfiction' : 'fiction'
}
