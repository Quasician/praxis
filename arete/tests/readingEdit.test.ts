import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseBook, readingPlan, type BookTask } from '../src/shared/reading.ts'
import { canMoveRound, findDuplicate, planChanges, placeDates, searchBooks, PlanEditError, type TaskChange } from '../src/shared/readingEdit.ts'

const t = (id: string, content: string, description: string, due: string | null, deadline: string, fiction: boolean): BookTask => ({
  id,
  content,
  description,
  labels: fiction ? ['fiction', 'light'] : ['light', 'nonfiction'],
  due: due ? { date: due } : null,
  deadline: { date: deadline }
})

// Four rounds in the shape of the real plan: each starts when the one before is due to end.
const open: BookTask[] = [
  t('b1', '📖 Before They Are Hanged', 'Round 1/4 · The First Law — Book 2 of 3 · Read alongside: The War of Art', null, '2026-12-31', true),
  t('b2', '📘 The War of Art', 'Round 1/4 · Creativity · Read alongside: Before They Are Hanged', null, '2026-12-06', false),
  t('b3', '📖 The Last Argument of Kings', 'Round 2/4 · The First Law — Book 3 of 3 · Read alongside: How to Begin', '2026-12-31', '2027-02-05', true),
  t('b4', '📘 How to Begin', 'Round 2/4 · Purpose · Read alongside: The Last Argument of Kings', '2026-12-31', '2027-01-12', false),
  t('b5', '📖 A Shadow in Summer', 'Round 3/4 · Long Price Quartet — Book 1 · Read alongside: Extreme Ownership', '2027-02-05', '2027-02-23', true),
  t('b6', '📘 Extreme Ownership', 'Round 3/4 · Leadership · Read alongside: A Shadow in Summer', '2027-02-05', '2027-02-22', false),
  t('b7', '📖 The Stand', 'Round 4/4 · Standalone — Complete & Uncut · Read alongside: The Smartest Guys in the Room + The Power of Nuclear', '2027-02-23', '2027-04-20', true),
  t('b8', '📘 The Smartest Guys in the Room', 'Round 4/4 · Business · Read alongside: The Stand', '2027-02-23', '2027-03-19', false),
  t('b9', '📘 The Power of Nuclear', 'Round 4/4 · Energy · Read alongside: The Stand', '2027-03-19', '2027-04-01', false)
]
const TODAY = '2026-11-29'
const updates = (cs: TaskChange[]) => new Map(cs.filter((c) => c.kind === 'update').map((c) => [c.id, c.fields]))
const created = (cs: TaskChange[]) => cs.filter((c) => c.kind === 'create').map((c) => c.fields)

test('an edit that changes nothing sends nothing: the plan already reads the way Arete writes it', () => {
  const { changes } = planChanges(open, [], { op: 'update', id: 'b5', book: {} }, TODAY)
  assert.deepEqual(changes, [])
})

test('a book added in a new round at the end: Round 5/5, starting when round 4 ends, and every "of 4" becomes "of 5"', () => {
  const { changes } = planChanges(open, [], { op: 'add', book: { title: 'Jade City', type: 'fiction', note: 'Green Bone Saga — Book 1 of 3' }, place: { kind: 'new', after: 4 } }, TODAY)
  const [c] = created(changes)
  assert.deepEqual(c, {
    content: '📖 Jade City',
    description: 'Round 5/5 · Green Bone Saga — Book 1 of 3',
    labels: ['fiction', 'light'],
    due: '2027-04-20',
    deadline: '2027-05-18'
  })
  const u = updates(changes)
  assert.equal(u.size, 9)
  assert.equal(u.get('b3')!.description, 'Round 2/5 · The First Law — Book 3 of 3 · Read alongside: How to Begin')
  assert.deepEqual(Object.keys(u.get('b3')!), ['description'], 'only the description changes')
})

test('a book added to a round takes its dates and joins the pairings', () => {
  const { changes } = planChanges(open, [], { op: 'add', book: { title: 'Atomic Habits', type: 'nonfiction', note: 'Habits', finishBy: '2027-01-25' }, place: { kind: 'round', n: 2 } }, TODAY)
  const [c] = created(changes)
  assert.equal(c.description, 'Round 2/4 · Habits · Read alongside: The Last Argument of Kings')
  assert.deepEqual([c.due, c.deadline, c.labels], ['2026-12-31', '2027-01-25', ['light', 'nonfiction']])
  const u = updates(changes)
  assert.equal(u.get('b3')!.description, 'Round 2/4 · The First Law — Book 3 of 3 · Read alongside: How to Begin + Atomic Habits')
  assert.equal(u.size, 1, 'nothing else changes: round 2 still ends Feb 5')
})

test('a new round put in the middle: the rounds after it are renumbered and move back by its length', () => {
  const { changes } = planChanges(
    open,
    [],
    { op: 'add', book: { title: 'Outlive', type: 'nonfiction', note: 'Longevity', start: '2026-12-31', finishBy: '2027-01-20' }, place: { kind: 'new', after: 1 } },
    TODAY
  )
  const [c] = created(changes)
  assert.equal(c.description, 'Round 2/5 · Longevity')
  const u = updates(changes)
  assert.equal(u.get('b3')!.description, 'Round 3/5 · The First Law — Book 3 of 3 · Read alongside: How to Begin')
  assert.deepEqual([u.get('b3')!.due, u.get('b3')!.deadline], ['2027-01-20', '2027-02-25'], '20 days later, same length')
  // The second nonfiction in round 4 still starts when the first one ends.
  assert.deepEqual([u.get('b9')!.due, u.get('b9')!.deadline], ['2027-04-08', '2027-04-21'])
  assert.equal(u.get('b1')!.description, 'Round 1/5 · The First Law — Book 2 of 3 · Read alongside: The War of Art')
})

test('without "rounds follow on", only the new book and the numbers change', () => {
  const { changes } = planChanges(
    open,
    [],
    { op: 'add', book: { title: 'Outlive', type: 'nonfiction', note: null, start: '2026-12-31', finishBy: '2027-01-20' }, place: { kind: 'new', after: 1 } },
    TODAY,
    { chain: false }
  )
  for (const f of updates(changes).values()) assert.deepEqual(Object.keys(f), ['description'])
})

test('moving a round earlier: it takes the earlier slot and its dates, and the other follows on', () => {
  const { changes } = planChanges(open, [], { op: 'moveRound', n: 3, dir: -1 }, TODAY)
  const u = updates(changes)
  assert.equal(u.get('b5')!.description, 'Round 2/4 · Long Price Quartet — Book 1 · Read alongside: Extreme Ownership')
  assert.deepEqual([u.get('b5')!.due, u.get('b5')!.deadline], ['2026-12-31', '2027-01-18'])
  assert.deepEqual([u.get('b3')!.due, u.get('b3')!.deadline], ['2027-01-18', '2027-02-23'])
  assert.equal(u.get('b3')!.description, 'Round 3/4 · The First Law — Book 3 of 3 · Read alongside: How to Begin')
  assert.equal(u.has('b7'), false, 'round 4 still starts Feb 23')
})

test('starting a round early moves it and everything after it up', () => {
  const { changes, summary } = planChanges(open, [], { op: 'startRound', n: 2, date: '2026-12-10' }, TODAY)
  const u = updates(changes)
  assert.deepEqual([u.get('b3')!.due, u.get('b3')!.deadline], ['2026-12-10', '2027-01-15'])
  assert.deepEqual([u.get('b9')!.due, u.get('b9')!.deadline], ['2027-02-26', '2027-03-11'])
  assert.equal(u.has('b1'), false)
  assert.match(summary, /21 days earlier/)
})

test('a later finish-by in the current round pushes the rest of the plan back', () => {
  const u = updates(planChanges(open, [], { op: 'update', id: 'b1', book: { finishBy: '2027-01-10' } }, TODAY).changes)
  assert.deepEqual(u.get('b1'), { deadline: '2027-01-10' })
  assert.deepEqual([u.get('b3')!.due, u.get('b4')!.due], ['2027-01-10', '2027-01-10'])
})

test('moving a book off the plan, and a round left empty disappears', () => {
  const { changes } = planChanges(open, [], { op: 'update', id: 'b5', book: {}, place: { kind: 'off' } }, TODAY)
  const u = updates(changes)
  assert.deepEqual(u.get('b5'), { description: 'Long Price Quartet — Book 1', due: null })
  assert.equal(u.get('b6')!.description, 'Round 3/4 · Leadership')
  const both = planChanges(open.filter((x) => x.id !== 'b6'), [], { op: 'remove', id: 'b5' }, TODAY).changes
  assert.ok(both.some((c) => c.kind === 'delete' && c.id === 'b5'))
  assert.equal(updates(both).get('b7')!.description, 'Round 3/3 · Standalone — Complete & Uncut · Read alongside: The Smartest Guys in the Room + The Power of Nuclear')
  assert.deepEqual([updates(both).get('b7')!.due], ['2027-02-05'], 'and the next round moves up into its slot')
})

test('renaming a book rewrites its task name and its partners’ pairings', () => {
  const u = updates(planChanges(open, [], { op: 'update', id: 'b2', book: { title: 'The War of Art (2nd ed.)' } }, TODAY).changes)
  assert.deepEqual(u.get('b2'), { content: '📘 The War of Art (2nd ed.)' })
  assert.equal(u.get('b1')!.description, 'Round 1/4 · The First Law — Book 2 of 3 · Read alongside: The War of Art (2nd ed.)')
  const k = updates(planChanges(open, [], { op: 'update', id: 'b2', book: { type: 'fiction' } }, TODAY).changes).get('b2')!
  assert.deepEqual([k.content, k.labels], ['📖 The War of Art', ['fiction', 'light']])
})

test('finished books stay as they are, and their rounds keep their numbers', () => {
  const done = [parseBook({ ...open[1], completed_at: '2026-11-28T18:00:00Z' })]
  const rest = open.filter((x) => x.id !== 'b2')
  assert.throws(() => planChanges(rest, done, { op: 'moveRound', n: 2, dir: -1 }, TODAY), PlanEditError)
  assert.throws(() => planChanges(rest, done, { op: 'add', book: { title: 'X', type: 'fiction', note: null }, place: { kind: 'new', after: 0 } }, TODAY), PlanEditError)
  assert.throws(() => planChanges(rest, done, { op: 'update', id: 'b2', book: { title: 'Y' } }, TODAY), PlanEditError)
  // Done with round 1 early: start round 2 today.
  const u = updates(planChanges(rest, done, { op: 'startRound', n: 2, date: TODAY }, TODAY).changes)
  assert.equal(u.has('b1'), false)
  assert.equal(u.get('b3')!.due, TODAY)
})

test('the round you are reading stays put: nothing swaps with it or goes in before it', () => {
  assert.throws(() => planChanges(open, [], { op: 'moveRound', n: 2, dir: -1 }, TODAY), /started/)
  assert.throws(() => planChanges(open, [], { op: 'moveRound', n: 1, dir: 1 }, TODAY), /started/)
  assert.throws(() => planChanges(open, [], { op: 'add', book: { title: 'X', type: 'fiction', note: null }, place: { kind: 'new', after: 0 } }, TODAY), /started/)
})

test('edits that make no sense are refused', () => {
  assert.throws(() => planChanges(open, [], { op: 'add', book: { title: '  ', type: 'fiction', note: null }, place: { kind: 'off' } }, TODAY), /needs a title/)
  assert.throws(() => planChanges(open, [], { op: 'update', id: 'b3', book: { finishBy: '2026-12-01' } }, TODAY), /due before it starts/)
  assert.throws(() => planChanges(open, [], { op: 'add', book: { title: 'X', type: 'fiction', note: null }, place: { kind: 'round', n: 9 } }, TODAY), /no round 9/)
  assert.throws(() => planChanges(open, [], { op: 'moveRound', n: 4, dir: 1 }, TODAY), /already last/)
})

test('a new round defaults to starting when the round before ends, for four weeks', () => {
  const rounds = [{ n: 1, start: null, finishBy: '2026-12-31' }]
  assert.deepEqual(placeDates(rounds, { kind: 'new', after: 1 }, TODAY), { start: '2026-12-31', finishBy: '2027-01-28' })
  assert.deepEqual(placeDates([], { kind: 'new', after: 0 }, TODAY), { start: TODAY, finishBy: '2026-12-27' })
  assert.deepEqual(placeDates(rounds, { kind: 'off' }, TODAY), { start: null, finishBy: null })
})

const plan = () =>
  readingPlan([
    ...open.map((x) => parseBook(x)),
    parseBook({ id: 'f1', content: '📖 The Blade Itself', description: 'Round 0/4 · The First Law — Book 1 of 3', labels: ['fiction'], completed_at: '2026-09-01T12:00:00Z' }),
    parseBook({ id: 'o1', content: 'Empire of the Damned', description: '', labels: [] }),
    parseBook({ id: 'm1', content: '📘 Making Music: 74 Creative Strategies', description: 'Round 4/4 · Creativity', labels: ['nonfiction'] })
  ])

test('duplicates: however the title is typed, open, off the plan or finished', () => {
  const books = [...plan().rounds.flatMap((r) => r.books), ...plan().offPlan]
  assert.equal(findDuplicate('the war of art', books)?.id, 'b2')
  assert.equal(findDuplicate('War of Art!', books)?.id, 'b2')
  assert.equal(findDuplicate('Making Music', books)?.id, 'm1', 'the subtitle left off')
  assert.equal(findDuplicate('Empire of the Damned', books)?.id, 'o1')
  assert.equal(findDuplicate('The Blade Itself', books)?.id, 'f1', 'finished books count')
  assert.equal(findDuplicate('Jade City', books), null)
  assert.equal(findDuplicate('The Stand', books, 'b7'), null, 'not itself, when renaming')
  assert.equal(findDuplicate('Art', books), null)
})

test('search: title words first, then series and themes', () => {
  assert.deepEqual(searchBooks(plan(), 'first law').map((b) => b.id), ['b1', 'b3', 'f1'])
  assert.deepEqual(searchBooks(plan(), 'shadow').map((b) => b.id), ['b5'])
  assert.deepEqual(searchBooks(plan(), 'creativity').map((b) => b.id).sort(), ['b2', 'm1'])
  assert.deepEqual(searchBooks(plan(), 'stand').map((b) => b.id), ['b7'])
  assert.deepEqual(searchBooks(plan(), '   '), [])
})

test('tidy: a book added in Todoist with stale numbers is written out to fit', () => {
  const extra = t('b10', '📘 Outlive', 'Round 4/25 · Longevity', '2027-03-01', '2027-03-20', false)
  const u = updates(planChanges([...open, extra], [], { op: 'tidy' }, TODAY).changes)
  assert.equal(u.get('b10')!.description, 'Round 4/4 · Longevity · Read alongside: The Stand')
  assert.equal(u.get('b7')!.description, 'Round 4/4 · Standalone — Complete & Uncut · Read alongside: The Smartest Guys in the Room + Outlive + The Power of Nuclear')
  assert.deepEqual(planChanges(open, [], { op: 'tidy' }, TODAY).changes, [])
})

// Mutation testing (docs/mutation-testing.md) found these unpinned.
test('an update that names the round a book is already in keeps it there and takes the new dates', () => {
  const u = updates(planChanges(open, [], { op: 'update', id: 'b6', book: { finishBy: '2027-02-20' }, place: { kind: 'round', n: 3 } }, TODAY).changes)
  assert.deepEqual(u.get('b6'), { deadline: '2027-02-20' }, 'same round: only the date changes')
  assert.equal(u.has('b5'), false, 'its partner is untouched')
  const moved = updates(planChanges(open, [], { op: 'update', id: 'b6', book: {}, place: { kind: 'round', n: 4 } }, TODAY).changes)
  assert.match(moved.get('b6')!.description!, /^Round 4\/4/, 'another round: it moves')
  const offAlready = planChanges(open, [], { op: 'update', id: 'b5', book: {}, place: { kind: 'off' } }, TODAY).changes
  const again = planChanges(open.map((x) => (x.id === 'b5' ? { ...x, description: 'Long Price Quartet — Book 1', due: null } : x)), [], { op: 'update', id: 'b5', book: { finishBy: '2027-03-01' }, place: { kind: 'off' } }, TODAY).changes
  assert.ok(updates(offAlready).has('b5'))
  assert.deepEqual(updates(again).get('b5'), { deadline: '2027-03-01' }, 'off the plan already: stays off, takes the date')
})

test('a book that is gone, or finished, is refused by name; a finished copy of an open book is not counted twice', () => {
  assert.throws(() => planChanges(open, [], { op: 'remove', id: 'nope' }, TODAY), /no longer in the plan/)
  const done = parseBook({ ...open[1], completed_at: '2026-11-28T18:00:00Z' })
  assert.throws(() => planChanges(open.filter((x) => x.id !== 'b2'), [done], { op: 'remove', id: 'b2' }, TODAY), /“The War of Art” is finished/)
  // Todoist can briefly list a book as both open and done: the open task wins, and it can still be edited.
  const both = planChanges(open, [done], { op: 'update', id: 'b2', book: { title: 'The War of Art!' } }, TODAY)
  assert.deepEqual(updates(both.changes).get('b2'), { content: '📘 The War of Art!' })
  assert.equal(both.summary, 'Saved “The War of Art!”')
  assert.equal(planChanges(open, [], { op: 'remove', id: 'b9' }, TODAY).summary, 'Removed “The Power of Nuclear”')
  assert.equal(planChanges(open, [], { op: 'add', book: { title: 'Dune', type: 'fiction', note: null }, place: { kind: 'off' } }, TODAY).summary, 'Added “Dune”')
})

// Books finished out of turn: round 3 is part read (or wholly read) while round 1 is still open.
const readEarly = (...ids: string[]) => ({
  left: open.filter((x) => !ids.includes(x.id)),
  done: open.filter((x) => ids.includes(x.id)).map((x) => parseBook({ ...x, completed_at: '2026-11-28T20:00:00Z' }))
})
/** The open tasks after an edit's changes reach Todoist. */
const applied = (tasks: BookTask[], cs: TaskChange[]): BookTask[] => {
  const u = updates(cs)
  return tasks.map((x) => {
    const f = u.get(x.id)
    return {
      ...x,
      ...(f?.description !== undefined ? { description: f.description } : {}),
      ...(f?.due !== undefined ? { due: f.due ? { date: f.due } : null } : {}),
      ...(f?.deadline !== undefined ? { deadline: f.deadline ? { date: f.deadline } : null } : {})
    }
  })
}

test('a later round part read: its other book moves with the plan once, not again with every edit', () => {
  const { left, done } = readEarly('b5')
  const first = planChanges(left, done, { op: 'startRound', n: 2, date: '2026-12-10' }, TODAY).changes
  // Round 2 now ends Jan 15, so round 3's other book starts then, and round 4 follows it.
  assert.equal(updates(first).get('b6')!.due, '2027-01-15')
  assert.equal(updates(first).get('b7')!.due, '2027-02-01')
  assert.equal(updates(first).has('b5'), false, 'the finished book is never rewritten')
  const after = applied(left, first)
  assert.deepEqual(planChanges(after, done, { op: 'startRound', n: 2, date: '2026-12-10' }, TODAY).changes, [])
})

test('a later round wholly read early takes no time: the one after follows the round before it', () => {
  const { left, done } = readEarly('b5', 'b6')
  const u = updates(planChanges(left, done, { op: 'tidy' }, TODAY).changes)
  assert.equal(u.get('b7')!.due, '2027-02-05')
  const plan = readingPlan([...left.map((x) => parseBook(x)), ...done])
  assert.deepEqual(plan.rounds.map((r) => r.state), ['now', 'next', 'done', 'later'])
})

test('a book read early leaves the rounds before it open to new books, and fixes only its own round in place', () => {
  const { left, done } = readEarly('b7')
  const add = (n: number) => planChanges(left, done, { op: 'add', book: { title: 'Jade City', type: 'fiction', note: null }, place: { kind: 'round', n } }, TODAY)
  assert.equal(created(add(2).changes)[0]!.description.startsWith('Round 2/4'), true)
  const plan = readingPlan([...left.map((x) => parseBook(x)), ...done])
  const can = plan.rounds.map((r) => [canMoveRound(plan, r.n, -1), canMoveRound(plan, r.n, 1)])
  assert.deepEqual(can, [[false, false], [false, true], [true, false], [false, false]])
  assert.equal(planChanges(left, done, { op: 'moveRound', n: 2, dir: 1 }, TODAY).summary, 'Moved round 2 later')
  assert.throws(() => planChanges(left, done, { op: 'moveRound', n: 3, dir: 1 }, TODAY), /Round 4 is started/)
  assert.throws(() => planChanges(left, done, { op: 'moveRound', n: 2, dir: -1 }, TODAY), /Round 1 is started/)
  const all = readEarly('b5', 'b6', 'b7')
  assert.throws(() => planChanges(all.left, all.done, { op: 'add', book: { title: 'Jade City', type: 'fiction', note: null }, place: { kind: 'round', n: 3 } }, TODAY), /Round 3 is finished/)
  assert.equal(canMoveRound(plan, 9, 1), false)
})
