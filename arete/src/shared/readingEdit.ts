// 0.25 Editing the reading plan: add books, change them, move them between rounds, reorder rounds and move the dates.
//
// Every edit works the same way: take the plan as it is in Todoist, change it in memory, write each open book's task
// out again the way the plan writes it ("📖 Title", "Round 2/25 · Series — Book 3 · Read alongside: Other book", the
// round's start as its date and the finish-by as its deadline), and send Todoist only what came out different. So round
// numbers, the "of 25", the read-alongside pairings and the chained dates stay right after any change, and an edit that
// changes nothing sends nothing. Finished books are history: they're never rewritten.
// Pure functions, so they can be tested without Todoist.
import { addDays, daysBetween } from './logic.ts'
import { parseBook, stillToRead, type Book, type BookTask, type BookType, type ReadingPlan } from './reading.ts'

/** Where a book goes: into a round, into a new round after round `after` (0: before them all), or off the plan. */
export type BookPlace = { kind: 'round'; n: number } | { kind: 'new'; after: number } | { kind: 'off' }

export interface BookFields {
  title: string
  type: BookType
  /** The series and place in it, or the theme. */
  note: string | null
  /** When its round starts for it (the task's date). Left out: the place's default. */
  start?: string | null
  /** When to finish it (the task's deadline). Left out: the place's default. */
  finishBy?: string | null
}

export type PlanEdit =
  | { op: 'add'; book: BookFields; place: BookPlace; allowDuplicate?: boolean }
  /** Changes a book; with a place, moves it there too. */
  | { op: 'update'; id: string; book: Partial<BookFields>; place?: BookPlace }
  | { op: 'remove'; id: string }
  /** Swaps a round with the one before (-1) or after (+1); the dates stay in place, the books move. */
  | { op: 'moveRound'; n: number; dir: -1 | 1 }
  /** Starts a round on a day (its books' dates move together), and the rounds after it follow on. */
  | { op: 'startRound'; n: number; date: string }
  /** Changes nothing itself: writes every open book out again (round numbers, pairings, chained dates). */
  | { op: 'tidy' }

export interface EditOptions {
  /** Rounds after the current one start when the one before ends (the plan's shape). Default true. */
  chain?: boolean
}

export interface TaskFields {
  content: string
  description: string
  labels: string[]
  due: string | null
  deadline: string | null
}

export type TaskChange =
  | { kind: 'create'; fields: TaskFields }
  | { kind: 'update'; id: string; fields: Partial<TaskFields> }
  | { kind: 'delete'; id: string }

export class PlanEditError extends Error {}

interface Draft {
  id: string | null
  title: string
  type: BookType
  note: string | null
  /** Fractional while editing (a new round after 3 is 3.5); whole again after renumbering. */
  round: number | null
  start: string | null
  finishBy: string | null
  finished: boolean
  /** Changed by this edit: its description is written out even if it's off the plan. */
  touched: boolean
  raw: BookTask | null
  order: number
}

const TYPE_LABELS = new Set(['fiction', 'nonfiction'])
const ICONS: Record<BookType, string> = { fiction: '📖 ', nonfiction: '📘 ', other: '' }

const firstOf = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null
const lastOf = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort().at(-1) ?? null

function roundsOf(ds: Draft[]): number[] {
  return [...new Set(ds.filter((d) => d.round !== null).map((d) => d.round!))].sort((a, b) => a - b)
}
const inRound = (ds: Draft[], n: number) => ds.filter((d) => d.round === n)
/** The books that give a round its dates: those still to read. A finished one keeps its old dates, which never move. */
const dated = (ds: Draft[], n: number) => stillToRead(inRound(ds, n), (d) => d.finished)
const roundStart = (ds: Draft[], n: number) => firstOf(dated(ds, n).map((d) => d.start))
const roundFinish = (ds: Draft[], n: number) => lastOf(dated(ds, n).map((d) => d.finishBy))

/** The last round with a finished book: it and the ones before keep their numbers. */
const lockedUpTo = (ds: Draft[]) => Math.max(0, ...ds.filter((d) => d.finished && d.round !== null).map((d) => d.round!))
/** The first round with an open book: the plan's "now". */
const currentRound = (ds: Draft[]) => roundsOf(ds).find((n) => inRound(ds, n).some((d) => !d.finished)) ?? null
/** The round you're reading now and the ones before it: nothing moves into or before them. */
const startedUpTo = (ds: Draft[]) => Math.max(lockedUpTo(ds), currentRound(ds) ?? 0)

/** Moves every open book in a round by some days, so the round's shape (who starts when) holds. */
function shiftRound(ds: Draft[], n: number, days: number) {
  if (!days) return
  for (const d of inRound(ds, n)) {
    if (d.finished) continue
    if (d.start) d.start = addDays(d.start, days)
    if (d.finishBy) d.finishBy = addDays(d.finishBy, days)
  }
}

/** Each round after `from` starts the day the round before it is due to end. A round read early, out of turn, takes no time. */
function chainAfter(ds: Draft[], from: number) {
  const ns = roundsOf(ds.filter((d) => !d.finished))
  for (let i = 1; i < ns.length; i++) {
    const n = ns[i], before = ns[i - 1]
    if (n === undefined || before === undefined || n <= from) continue
    const prevEnd = roundFinish(ds, before)
    const start = roundStart(ds, n)
    if (!prevEnd) continue
    if (start) shiftRound(ds, n, daysBetween(start, prevEnd))
    else for (const d of inRound(ds, n)) if (!d.finished) d.start = prevEnd
  }
}

/** Default dates for a book going somewhere: the round's dates, or after the round before for a new round. */
export function placeDates(
  rounds: { n: number; start: string | null; finishBy: string | null }[],
  place: BookPlace,
  today: string,
  /** How long the book takes, in days, when it's known (a book being moved). */
  length: number | null = null
): { start: string | null; finishBy: string | null } {
  if (place.kind === 'off') return { start: null, finishBy: null }
  if (place.kind === 'round') {
    const r = rounds.find((x) => x.n === place.n)
    const start = r?.start ?? null
    const finishBy = length !== null && start ? addDays(start, length) : r?.finishBy ?? null
    return { start, finishBy }
  }
  // A new round starts when the one before it is due to end (or today, ahead of them all).
  const before = rounds.find((x) => x.n === place.after)
  const start = before?.finishBy ?? today
  return { start, finishBy: addDays(start, length ?? 28) }
}

const draftRounds = (ds: Draft[]) => roundsOf(ds).map((n) => ({ n, start: roundStart(ds, n), finishBy: roundFinish(ds, n) }))

function placeBook(ds: Draft[], d: Draft, place: BookPlace, today: string, book: Partial<BookFields>, length: number | null) {
  const lock = lockedUpTo(ds)
  const started = startedUpTo(ds.filter((x) => x !== d))
  const ns = roundsOf(ds.filter((x) => x !== d))
  if (place.kind === 'round') {
    if (!ns.includes(place.n)) throw new PlanEditError(`There's no round ${place.n} in the plan.`)
    if (place.n < lock && inRound(ds, place.n).every((x) => x.finished)) throw new PlanEditError(`Round ${place.n} is finished.`)
  }
  if (place.kind === 'new' && place.after < started) throw new PlanEditError(`A new round can't go before round ${started}, which you've started.`)
  const others = ds.filter((x) => x !== d)
  const dates = placeDates(draftRounds(others), place, today, length)
  d.round = place.kind === 'round' ? place.n : place.kind === 'new' ? place.after + 0.5 : null
  d.start = book.start !== undefined ? book.start : dates.start
  // Off the plan, a book keeps the finish-by it had.
  d.finishBy = book.finishBy !== undefined ? book.finishBy : place.kind === 'off' ? d.finishBy : dates.finishBy
}

const bookLength = (d: Draft) => (d.start && d.finishBy ? daysBetween(d.start, d.finishBy) : null)

/** Fields to change; one left out or undefined stays as it is. */
type FieldEdits = { [K in keyof BookFields]?: BookFields[K] | undefined }

function setFields(d: Draft, b: FieldEdits) {
  if (b.title !== undefined) {
    const t = b.title.replace(/\s+/g, ' ').trim()
    if (!t) throw new PlanEditError('A book needs a title.')
    d.title = t
  }
  if (b.type !== undefined) d.type = b.type
  if (b.note !== undefined) d.note = b.note?.replace(/\s+/g, ' ').replace(/·/g, '-').trim() || null
  if (b.start !== undefined) d.start = b.start || null
  if (b.finishBy !== undefined) d.finishBy = b.finishBy || null
}

/** Renumbers the rounds after the started ones 1, 2, 3… in their order, with no gaps. */
function renumber(ds: Draft[]) {
  const lock = lockedUpTo(ds)
  const later = roundsOf(ds).filter((n) => n > lock)
  const map = new Map(later.map((n, i) => [n, lock + 1 + i]))
  for (const d of ds) if (d.round !== null && map.has(d.round)) d.round = map.get(d.round)!
}

/** What a book reads alongside: the other books in its round of the other kind (a novel's nonfiction, and back). */
function alongside(ds: Draft[], d: Draft): string | null {
  if (d.round === null) return null
  const mates = inRound(ds, d.round).filter((x) => x !== d)
  const other = mates.filter((x) => x.type !== d.type)
  const pick = (other.length ? other : mates).sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.order - b.order)
  return pick.length ? pick.map((x) => x.title).join(' + ') : null
}

export function describe(round: number | null, total: number, note: string | null, along: string | null): string {
  if (round === null) return note ?? ''
  return [`Round ${round}/${total}`, note, along ? `Read alongside: ${along}` : null].filter(Boolean).join(' · ')
}

/**
 * The Todoist changes an edit comes to. `open` are the plan project's open tasks, `finished` its finished books.
 * Throws PlanEditError when the edit doesn't make sense (no title, a round that isn't there, a finish before a start).
 */
export function planChanges(
  open: BookTask[],
  finished: Book[],
  edit: PlanEdit,
  today: string,
  opts: EditOptions = {}
): { changes: TaskChange[]; summary: string } {
  const chain = opts.chain !== false
  let order = 0
  const ds: Draft[] = [
    ...open.map((t): Draft => {
      const b = parseBook(t)
      return { id: t.id, title: b.title, type: b.type, note: b.note, round: b.round, start: b.start, finishBy: b.finishBy, finished: false, touched: false, raw: t, order: order++ }
    }),
    ...finished
      .filter((b) => !open.some((t) => t.id === b.id))
      .map((b): Draft => ({ id: b.id, title: b.title, type: b.type, note: b.note, round: b.round, start: b.start, finishBy: b.finishBy, finished: true, touched: false, raw: null, order: order++ }))
  ]
  const removed: string[] = []
  const find = (id: string) => {
    const d = ds.find((x) => x.id === id)
    if (!d) throw new PlanEditError('That book is no longer in the plan. Refresh and try again.')
    if (d.finished) throw new PlanEditError(`“${d.title}” is finished, and finished books stay as they are.`)
    return d
  }
  let summary = ''
  let forceChainFrom: number | null = null

  switch (edit.op) {
    case 'add': {
      const d: Draft = { id: null, title: '', type: 'fiction', note: null, round: null, start: null, finishBy: null, finished: false, touched: true, raw: null, order: order++ }
      setFields(d, { title: edit.book.title, type: edit.book.type, note: edit.book.note })
      placeBook(ds, d, edit.place, today, edit.book, null)
      ds.push(d)
      summary = `Added “${d.title}”`
      break
    }
    case 'update': {
      const d = find(edit.id)
      const length = bookLength(d)
      setFields(d, { title: edit.book.title, type: edit.book.type, note: edit.book.note })
      d.touched = true
      const samePlace =
        !edit.place ||
        (edit.place.kind === 'round' && edit.place.n === d.round) ||
        (edit.place.kind === 'off' && d.round === null)
      if (!samePlace) placeBook(ds, d, edit.place!, today, edit.book, length)
      else setFields(d, { start: edit.book.start, finishBy: edit.book.finishBy })
      summary = `Saved “${d.title}”`
      break
    }
    case 'remove': {
      const d = find(edit.id)
      ds.splice(ds.indexOf(d), 1)
      removed.push(d.id!)
      summary = `Removed “${d.title}”`
      break
    }
    case 'moveRound': {
      const started = currentRound(ds) ?? lockedUpTo(ds)
      const ns = roundsOf(ds)
      const i = ns.indexOf(edit.n)
      const j = i + edit.dir
      if (i < 0) throw new PlanEditError(`There's no round ${edit.n} in the plan.`)
      if (j < 0 || j >= ns.length) throw new PlanEditError(`Round ${edit.n} is already ${edit.dir < 0 ? 'first' : 'last'}.`)
      const a = ns[Math.min(i, j)], b = ns[Math.max(i, j)]
      if (a === undefined || b === undefined) throw new PlanEditError(`There's no round ${edit.n} in the plan.`)   // never: i and j are checked above
      // A finished book is never rewritten, so its round keeps its number.
      const fixed = a <= started ? a : [a, b].find((n) => inRound(ds, n).some((d) => d.finished))
      if (fixed !== undefined) throw new PlanEditError(`Round ${fixed} is started; rounds can only move among the ones you haven't started.`)
      // The earlier slot keeps its start date: the round moving into it takes it, then the other follows on.
      const slotStart = roundStart(ds, a)
      const aBooks = inRound(ds, a)
      const bBooks = inRound(ds, b)
      for (const d of aBooks) d.round = b
      for (const d of bBooks) d.round = a
      const startNow = roundStart(ds, a)
      if (slotStart && startNow) shiftRound(ds, a, daysBetween(startNow, slotStart))
      forceChainFrom = a - 1
      summary = `Moved round ${edit.n} ${edit.dir < 0 ? 'earlier' : 'later'}`
      break
    }
    case 'tidy':
      for (const d of ds) if (!d.finished && d.round !== null) d.touched = true
      summary = 'Tidied the plan'
      break
    case 'startRound': {
      const ns = roundsOf(ds)
      if (!ns.includes(edit.n)) throw new PlanEditError(`There's no round ${edit.n} in the plan.`)
      const cur = currentRound(ds)
      if (cur !== null && edit.n < cur) throw new PlanEditError(`Round ${edit.n} is finished.`)
      const start = roundStart(ds, edit.n)
      if (start) shiftRound(ds, edit.n, daysBetween(start, edit.date))
      else for (const d of inRound(ds, edit.n)) if (!d.finished) d.start = edit.date
      forceChainFrom = edit.n
      const moved = start ? daysBetween(start, edit.date) : 0
      summary = `Round ${edit.n} starts ${edit.date}${moved ? ` (${Math.abs(moved)} day${Math.abs(moved) === 1 ? '' : 's'} ${moved < 0 ? 'earlier' : 'later'})` : ''}`
      break
    }
  }

  for (const d of ds) {
    if (!d.finished && d.start && d.finishBy && d.finishBy < d.start)
      throw new PlanEditError(`“${d.title}” would be due before it starts. Check its dates.`)
  }

  renumber(ds)
  if (forceChainFrom !== null) {
    // A reorder or a new start: the rounds after follow on, whatever the option says.
    chainAfter(ds, forceChainFrom)
  } else if (chain) {
    const cur = currentRound(ds)
    if (cur !== null) chainAfter(ds, cur)
  }

  const total = Math.max(0, ...ds.filter((d) => d.round !== null).map((d) => d.round!))
  const shared = sharedLabels(open)
  const changes: TaskChange[] = []
  for (const d of ds) {
    if (d.finished) continue
    if (!d.raw) {
      changes.push({
        kind: 'create',
        fields: {
          content: ICONS[d.type] + d.title,
          description: describe(d.round, total, d.note, alongside(ds, d)),
          labels: [...new Set([...shared, ...(d.type === 'other' ? [] : [d.type])])].sort(),
          due: d.start,
          deadline: d.finishBy
        }
      })
      continue
    }
    const was = parseBook(d.raw)
    const patch: Partial<TaskFields> = {}
    if (d.title !== was.title || d.type !== was.type) patch.content = ICONS[d.type] + d.title
    if (d.type !== was.type) {
      const keep = (d.raw.labels ?? []).filter((l) => !TYPE_LABELS.has(l.toLowerCase()))
      patch.labels = [...keep, ...(d.type === 'other' ? [] : [d.type])].sort()
    }
    // A book off the plan keeps whatever its description says, unless this edit touched it.
    if (d.round !== null || d.touched || was.round !== null) {
      const [first = '', ...rest] = (d.raw.description ?? '').split('\n')
      const line = describe(d.round, total, d.note, alongside(ds, d))
      if (line !== first) patch.description = [line, ...rest].join('\n')
    }
    if ((d.start ?? null) !== was.start) patch.due = d.start
    if ((d.finishBy ?? null) !== was.finishBy) patch.deadline = d.finishBy
    if (Object.keys(patch).length) changes.push({ kind: 'update', id: d.id!, fields: patch })
  }
  for (const id of removed) changes.push({ kind: 'delete', id })
  return { changes, summary }
}

/** Labels every open book in the plan has, besides its kind ("light", say): a new book gets them too. */
function sharedLabels(open: BookTask[]): string[] {
  const planned = open.filter((t) => parseBook(t).round !== null)
  const first = planned[0]
  if (!first) return []
  const sets = planned.map((t) => new Set((t.labels ?? []).map((l) => l.toLowerCase()).filter((l) => !TYPE_LABELS.has(l))))
  const firstLabels = (first.labels ?? []).filter((l) => !TYPE_LABELS.has(l.toLowerCase()))
  return firstLabels.filter((l) => sets.every((s) => s.has(l.toLowerCase())))
}

/** Whether a round can swap with the one before (-1) or after (+1): neither is the one you're reading, nor has a finished book. */
export function canMoveRound(plan: ReadingPlan, n: number, dir: -1 | 1): boolean {
  const i = plan.rounds.findIndex((r) => r.n === n)
  const pair = i < 0 ? [] : [plan.rounds[i], plan.rounds[i + dir]]
  return pair.length === 2 && pair.every((r) => !!r && r.n > (plan.current?.n ?? 0) && !r.books.some((b) => b.finished))
}

// ---- Search and duplicates ----

/** A title or phrase in a form that matches however it's typed: case, accents, punctuation and a leading "The" aside. */
export function normalTitle(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) /, '')
}

/** The title without its subtitle ("Making Music: 74 Creative Strategies" → "Making Music"). */
const mainTitle = (s: string) => normalTitle(s.split(/[:(—–]| - /)[0] ?? '')

/** A book already in the plan (open, off the plan or finished) with this title, or null. */
export function findDuplicate(title: string, books: Book[], exceptId?: string): Book | null {
  const full = normalTitle(title)
  const main = mainTitle(title)
  if (!full) return null
  const hits = books.filter((b) => {
    if (b.id === exceptId) return false
    const bf = normalTitle(b.title)
    const bm = mainTitle(b.title)
    return bf === full || (main.length >= 4 && (bm === main || bf === main || bm === full))
  })
  // Open books first: those are the ones you'd be adding twice.
  return hits.sort((a, b) => Number(!!a.finished) - Number(!!b.finished))[0] ?? null
}

/** Every book in the plan, once: the rounds', the off-plan ones and the finished ones. */
export function allBooks(plan: ReadingPlan): Book[] {
  const seen = new Map<string, Book>()
  for (const b of [...plan.rounds.flatMap((r) => r.books), ...plan.offPlan, ...plan.finished]) if (!seen.has(b.id)) seen.set(b.id, b)
  return [...seen.values()]
}

/** Books whose title, series or theme has every word of the query, best matches first. */
export function searchBooks(plan: ReadingPlan, query: string): Book[] {
  const words = normalTitle(query).split(' ').filter(Boolean)
  if (!words.length) return []
  const scored = allBooks(plan)
    .map((b) => {
      const title = ` ${normalTitle(b.title)} `
      const hay = `${title} ${normalTitle(b.note ?? '')} ${normalTitle(b.type === 'fiction' ? 'novel fiction' : b.type === 'nonfiction' ? 'nonfiction' : '')} `
      if (!words.every((w) => hay.includes(w))) return null
      // Whole words in the title beat parts of words, and the title beats the series or theme.
      const score = words.reduce((s, w) => s + (title.includes(` ${w} `) ? 3 : title.includes(` ${w}`) ? 2 : title.includes(w) ? 1 : 0), 0)
      return { b, score }
    })
    .filter((x): x is { b: Book; score: number } => !!x)
  return scored
    .sort((x, y) => y.score - x.score || Number(!!x.b.finished) - Number(!!y.b.finished) || (x.b.round ?? 999) - (y.b.round ?? 999))
    .map((x) => x.b)
}
