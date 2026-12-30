import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daysLeft, parseBook, readingPlan, readingSessionTask, type BookTask } from '../src/shared/reading.ts'
import { guessKind, mergeTodoistHabits } from '../src/shared/todoistHabits.ts'
import type { Habit } from '../src/shared/habits.ts'

const book = (id: string, content: string, description: string, extra: Partial<BookTask> = {}): BookTask => ({ id, content, description, labels: [], ...extra })

const plan = [
  book('b1', '📖 Before They Are Hanged', 'Round 1/25 · The First Law — Book 2 of 3 · Read alongside: The War of Art', { labels: ['fiction', 'light'], deadline: { date: '2026-12-31' } }),
  book('b2', '📘 The War of Art', 'Round 1/25 · Creativity · Read alongside: Before They Are Hanged', { labels: ['light', 'nonfiction'], deadline: { date: '2026-12-06' } }),
  book('b3', '📖 The Last Argument of Kings', 'Round 2/25 · The First Law — Book 3 of 3 · Read alongside: How to Begin', { due: { date: '2026-12-31' }, deadline: { date: '2027-02-05' } }),
  book('b4', '📘 How to Begin', 'Round 2/25 · Purpose · Read alongside: The Last Argument of Kings', { due: { date: '2026-12-31' }, deadline: { date: '2027-01-12' } }),
  book('b5', '📖 A Shadow in Summer', 'Round 3/25 · Long Price Quartet — Book 1', { due: { date: '2027-02-05' }, deadline: { date: '2027-02-23' } })
]

test('a book task reads as title, type, round, note and dates', () => {
  const b = parseBook(plan[0])
  assert.equal(b.title, 'Before They Are Hanged')
  assert.equal(b.type, 'fiction')
  assert.deepEqual([b.round, b.rounds], [1, 25])
  assert.equal(b.note, 'The First Law — Book 2 of 3')
  assert.equal(b.alongside, 'The War of Art')
  assert.equal(b.finishBy, '2026-12-31')
  assert.equal(parseBook(plan[1]).type, 'nonfiction')
  const off = parseBook(book('x', 'Empire of the Damned', ''))
  assert.deepEqual([off.round, off.type, off.note], [null, 'other', null])
})

test('the plan: the earliest round with an open book is now, the one after is next', () => {
  const p = readingPlan(plan.map((t) => parseBook(t)))
  assert.equal(p.current?.n, 1)
  assert.deepEqual(p.rounds.map((r) => r.state), ['now', 'next', 'later'])
  assert.deepEqual(p.current!.books.map((b) => b.title), ['Before They Are Hanged', 'The War of Art'], 'the novel first')
  assert.equal(p.total, 25)
  assert.equal(p.endsOn, '2027-02-23')
  assert.deepEqual([p.rounds[1].start, p.rounds[1].finishBy], ['2026-12-31', '2027-02-05'])
})

test('finished books close their round and move the plan on; off-plan books sit beside it', () => {
  const done = [plan[0], plan[1]].map((t) => parseBook({ ...t, completed_at: '2026-12-05T18:00:00Z' }))
  const p = readingPlan([...done, ...plan.slice(2).map((t) => parseBook(t)), parseBook(book('x', 'Empire of the Damned', ''))])
  assert.equal(p.current?.n, 2)
  assert.deepEqual(p.rounds.map((r) => r.state), ['done', 'now', 'next'])
  assert.deepEqual([p.booksDone, p.booksInPlan], [2, 5])
  assert.deepEqual(p.offPlan.map((b) => b.title), ['Empire of the Damned'])
  assert.equal(p.finished.length, 2)
  // Ticked, then reopened: open wins.
  const again = readingPlan([...done, parseBook(plan[1]), ...plan.slice(2).map((t) => parseBook(t))])
  assert.equal(again.current?.n, 1)
})

test('days left against the finish-by date', () => {
  const b = parseBook(plan[1])
  assert.equal(daysLeft(b, '2026-11-29'), 7)
  assert.equal(daysLeft(b, '2026-12-08'), -2)
})

test('the reading session task: recurring, says read, not a book, not a habit yet', () => {
  const tasks = [
    { id: 'b2', content: '📘 The War of Art', due: null },
    { id: 'r', content: '📚 Reading time', labels: ['ctx-creative'], due: { is_recurring: true } },
    { id: 'n', content: 'Update Net Worth doc', due: { is_recurring: true } }
  ]
  assert.equal(readingSessionTask(tasks, new Set(['b2']))?.id, 'r')
  assert.equal(readingSessionTask([{ ...tasks[1], labels: ['habit'] }], new Set()), null)
})

test('a reading habit gets the read type, and an older "Other" one takes it on', () => {
  assert.equal(guessKind('📚 Reading time'), 'read')
  const task = { id: 'r', content: '📚 Reading time', labels: ['habit'], due: { date: '2026-12-02T19:30:00', string: 'every wed, sat at 7:30pm', is_recurring: true }, duration: { amount: 30, unit: 'minute' as const } }
  const fresh = mergeTodoistHabits([], [task], '2026-11-29').habits[0]
  assert.equal(fresh.kind, 'read')
  assert.deepEqual(fresh.days, [2, 5])
  const old: Habit = { ...fresh, kind: 'other', todoistTaskIds: ['r'] }
  assert.equal(mergeTodoistHabits([old], [task], '2026-11-29').habits[0].kind, 'read')
})

test('a round part read goes by the books left: a finished one keeps the dates it had', () => {
  const b = (id: string, start: string, by: string, done?: string) =>
    parseBook({ id, content: id, description: 'Round 1/1', due: { date: start }, deadline: { date: by }, completed_at: done ?? null })
  const half = readingPlan([b('a', '2026-12-01', '2027-03-01', '2026-12-05T20:00:00Z'), b('c', '2026-12-10', '2026-12-31')]).rounds[0]!
  assert.deepEqual([half.start, half.finishBy], ['2026-12-10', '2026-12-31'])
  const all = readingPlan([b('a', '2026-12-01', '2027-03-01', '2026-12-05T20:00:00Z')]).rounds[0]!
  assert.deepEqual([all.start, all.finishBy], ['2026-12-01', '2027-03-01'])
})

test('next is the first round after now with a book left: one already read is passed over', () => {
  const b = (round: number, done = false) =>
    parseBook({ id: `r${round}`, content: `Book ${round}`, description: `Round ${round}/4`, completed_at: done ? '2026-12-05T20:00:00Z' : null })
  assert.deepEqual(readingPlan([b(1), b(2, true), b(3), b(4)]).rounds.map((r) => r.state), ['now', 'done', 'next', 'later'])
})
