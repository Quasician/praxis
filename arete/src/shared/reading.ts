// 0.24 Reading: the reading plan from Todoist, and the reading habit.
//
// The plan lives in one Todoist project ("Reading List" by default), one task per book. A book in the plan says where it
// belongs in its description, "Round 2/25 · The First Law — Book 3 of 3 · Read alongside: How to Begin"; its date is
// when its round starts and its deadline is when to finish it. 📖 (or @fiction) marks a novel and 📘 (or @nonfiction) a
// nonfiction book. A book with no "Round" is off the plan: something you're reading anyway. Finishing a book is ticking
// its task. The sessions themselves are a habit like any other (kind "read"), from the recurring reading task.
// Pure functions, so they can be tested without Todoist.
import { daysBetween } from './logic.ts'

export const READING_PROJECT = 'Reading List'

export interface BookTask {
  id: string
  content: string
  description?: string
  labels?: string[]
  due?: { date: string } | null
  deadline?: { date: string } | null
  /** Set for a finished book (from Todoist's completed list). */
  completed_at?: string | null
}

export type BookType = 'fiction' | 'nonfiction' | 'other'

export interface Book {
  id: string
  title: string
  type: BookType
  round: number | null
  rounds: number | null
  /** What the plan says about it: the series and place in it, or the theme ("Creativity"). */
  note: string | null
  alongside: string | null
  /** When its round starts (the task's date), YYYY-MM-DD. */
  start: string | null
  /** When to finish it (the task's deadline), YYYY-MM-DD. */
  finishBy: string | null
  /** When it was finished, YYYY-MM-DD, or null while open. */
  finished: string | null
}

const ICON = /^[\p{Extended_Pictographic}️‍\s]+/u

/** One Todoist task as a book. `localDate` turns a completion time into your day. */
export function parseBook(t: BookTask, localDate: (iso: string) => string = (s) => s.slice(0, 10)): Book {
  const labels = (t.labels ?? []).map((l) => l.toLowerCase())
  const type: BookType = labels.includes('fiction') || t.content.includes('📖') ? 'fiction'
    : labels.includes('nonfiction') || t.content.includes('📘') ? 'nonfiction' : 'other'
  const desc = (t.description ?? '').split('\n')[0] ?? ''
  const parts = desc.split('·').map((p) => p.trim()).filter(Boolean)
  const r = desc.match(/\bRound\s+(\d+)\s*(?:\/|of)\s*(\d+)/i)
  const along = parts.find((p) => /^read alongside:/i.test(p))
  const note = parts.filter((p) => !/^round\s+\d/i.test(p) && !/^read alongside:/i.test(p)).join(' · ') || null
  return {
    id: t.id,
    title: t.content.replace(ICON, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim() || t.content,
    type,
    round: r ? Number(r[1]) : null,
    rounds: r ? Number(r[2]) : null,
    note,
    alongside: along ? along.replace(/^read alongside:\s*/i, '').trim() : null,
    start: t.due?.date ? t.due.date.slice(0, 10) : null,
    finishBy: t.deadline?.date ? t.deadline.date.slice(0, 10) : null,
    finished: t.completed_at ? localDate(t.completed_at) : null
  }
}

/** What the Reading tab gets from the main process. */
export interface ReadingView {
  /** No Todoist token yet. */
  connected: boolean
  project: string
  /** The project exists. */
  found: boolean
  plan: ReadingPlan | null
  /** The recurring reading task that isn't a habit yet (offered as one), or null. */
  sessionTask: { id: string; content: string; due: string | null } | null
  /** Your Obsidian vault's folder when one is set and there (book notes go in it), else null. */
  vault?: string | null
}

export type RoundState = 'done' | 'now' | 'next' | 'later'

export interface Round {
  n: number
  books: Book[]
  state: RoundState
  /** The round's start (its earliest book date) and finish (its latest deadline), from the books still to read if any. */
  start: string | null
  finishBy: string | null
}

export interface ReadingPlan {
  rounds: Round[]
  total: number
  current: Round | null
  /** Open books with no round: read alongside the plan. */
  offPlan: Book[]
  /** Finished books, newest first (off-plan ones too). */
  finished: Book[]
  booksInPlan: number
  booksDone: number
  /** The day the last round is due to finish. */
  endsOn: string | null
}

const firstOf = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null
const lastOf = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort().at(-1) ?? null

/**
 * The plan from open and finished book tasks. The current round is the earliest one with a book still open; a book
 * finished twice (open again after ticking, say) counts once, as open.
 */
export function readingPlan(books: Book[]): ReadingPlan {
  const byId = new Map<string, Book>()
  for (const b of books) {
    const had = byId.get(b.id)
    if (!had || (had.finished && !b.finished)) byId.set(b.id, b)
  }
  const all = [...byId.values()]
  const planned = all.filter((b) => b.round !== null)
  const numbers = [...new Set(planned.map((b) => b.round!))].sort((a, b) => a - b)
  const current = numbers.find((n) => planned.some((b) => b.round === n && !b.finished)) ?? null
  const next = numbers.find((n) => current !== null && n > current && planned.some((b) => b.round === n && !b.finished)) ?? null
  const rounds: Round[] = numbers.map((n) => {
    const bs = planned.filter((b) => b.round === n).sort((a, b) => typeOrder(a) - typeOrder(b) || (a.start ?? '').localeCompare(b.start ?? ''))
    const state: RoundState = bs.every((b) => b.finished) ? 'done' : n === current ? 'now'
      : n === next ? 'next' : 'later'
    // A finished book keeps the dates it had, so a round part read goes by the books left.
    const dated = stillToRead(bs, (b) => !!b.finished)
    return { n, books: bs, state, start: firstOf(dated.map((b) => b.start)), finishBy: lastOf(dated.map((b) => b.finishBy)) }
  })
  return {
    rounds,
    total: Math.max(0, ...planned.map((b) => b.rounds ?? 0), ...numbers),
    current: rounds.find((r) => r.state === 'now') ?? null,
    offPlan: all.filter((b) => b.round === null && !b.finished),
    finished: all.filter((b) => b.finished).sort((a, b) => b.finished!.localeCompare(a.finished!)),
    booksInPlan: planned.length,
    booksDone: planned.filter((b) => b.finished).length,
    endsOn: lastOf(rounds.map((r) => r.finishBy))
  }
}

/** A round's books still to read, or all of them once the round is finished. */
export function stillToRead<T>(books: T[], finished: (b: T) => boolean): T[] {
  const open = books.filter((b) => !finished(b))
  return open.length ? open : books
}

const typeOrder = (b: Book) => (b.type === 'fiction' ? 0 : b.type === 'nonfiction' ? 1 : 2)

/** How a book stands against its finish-by date: days left (negative: days over), or null with no date. */
export function daysLeft(b: Book, today: string): number | null {
  return b.finishBy ? daysBetween(today, b.finishBy) : null
}

/**
 * The recurring task your reading sessions come from, to make into a habit: a recurring task whose name says read or
 * reading and that isn't a book in the plan. Null when there's none, or it's already a habit.
 */
export function readingSessionTask<T extends { id: string; content: string; labels?: string[]; due?: { is_recurring?: boolean } | null }>(
  tasks: T[],
  bookIds: Set<string>
): T | null {
  return (
    tasks.find(
      (t) =>
        !bookIds.has(t.id) &&
        !!t.due?.is_recurring &&
        /\bread(ing)?\b/i.test(t.content) &&
        !(t.labels ?? []).some((l) => l.toLowerCase() === 'habit')
    ) ?? null
  )
}
