import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays } from '../src/shared/logic.ts'
import { areteToday, contextOfKind, minimumText, minutesForTick, parsePraxisToday } from '../src/shared/bridge.ts'
import type { Habit } from '../src/shared/habits.ts'
import type { Activity, Meal } from '../src/shared/types.ts'

let id = 1
function act(date: string, kind: Activity['kind'], minutes: number | null, extra: Partial<Activity> = {}): Activity {
  return { id: id++, kind, source: 'manual', externalId: null, date, startedAt: null, title: null, durationSec: minutes == null ? null : minutes * 60, distanceM: null, detail: {}, ...extra }
}
function meal(date: string): Meal {
  return { id: id++, date, slot: 'lunch', description: 'secret soup', portion: 'normal', kcal: 500, proteinG: 30, source: 'manual', kcalLow: null, kcalHigh: null, note: null }
}

const row: Habit = {
  id: 'h1', name: 'Morning row', kind: 'row', days: [0, 1, 2, 3, 4, 5, 6], cue: 'After my alarm',
  time: '06:30', fullMinutes: 25, minimumMinutes: 5, startDate: '2026-11-01', active: true, todoistTaskIds: ['t-row']
}
const art: Habit = { ...row, id: 'h2', name: 'Draw', kind: 'art', fullMinutes: 30, minimumMinutes: 1, todoistTaskIds: [] }
const queued: Habit = { ...row, id: 'h3', name: 'Piano', kind: 'piano', queued: true, active: false }
const TODAY = '2026-11-28'

test('contexts: art, music and piano are creative; everything else is body', () => {
  assert.equal(contextOfKind('art'), 'creative')
  assert.equal(contextOfKind('piano'), 'creative')
  assert.equal(contextOfKind('row'), 'body')
  assert.equal(contextOfKind('meditate'), 'body')
})

test('the minimum reads like Praxis\'s tiny versions', () => {
  assert.equal(minimumText(row), 'Just 5 minutes: Morning row')
  assert.equal(minimumText(art), 'Just 1 minute: Draw')
})

test("Arete's file: habits with their task ids and minimum, today's synced sessions, a meal count", () => {
  const acts = [
    ...Array.from({ length: 10 }, (_, i) => act(addDays('2026-11-17', i), 'row', 25)),
    act(TODAY, 'row', 31, { source: 'concept2', startedAt: '2026-11-28T14:32:00.000Z', title: 'Zone 2' }),
    act(TODAY, 'art', 30, { source: 'habit' }),
    act('2026-11-27', 'lift', 50, { source: 'hevy' })
  ]
  const f = areteToday([row, art, queued], acts, [meal(TODAY), meal(TODAY)], TODAY, '0.12.0', new Date('2026-11-28T15:00:00Z'))
  assert.equal(f.app, 'arete')
  assert.equal(f.version, 1)
  assert.equal(f.date, TODAY)
  assert.deepEqual(f.habits.map((h) => h.id), ['h1', 'h2'], 'queued habits are left out')
  const h = f.habits[0]
  assert.deepEqual(h.taskIds, ['t-row'])
  assert.equal(h.context, 'body')
  assert.equal(h.minimum, 'Just 5 minutes: Morning row')
  assert.equal(h.doneToday, 'full')
  assert.ok(h.strength > 0 && h.strength < 1)
  // The habit check-in (ticked in Praxis or Todoist) isn't a session; yesterday's lift isn't today's.
  assert.equal(f.sessions.length, 1)
  assert.deepEqual(f.sessions[0], { kind: 'row', context: 'body', source: 'concept2', startedAt: '2026-11-28T14:32:00.000Z', minutes: 31, title: 'Zone 2' })
  assert.deepEqual(f.food, { meals: 2 })
  assert.ok(!JSON.stringify(f).includes('secret soup'), 'no meal descriptions leave Arete')
})

test("don't-miss-twice reaches Praxis", () => {
  const acts = Array.from({ length: 11 }, (_, i) => act(addDays('2026-11-16', i), 'row', 25)) // Nov 16-26 done, Nov 27 missed
  assert.equal(areteToday([row], acts, [], TODAY, '0.12.0').habits[0].dontMissTwice, true)
  const kept = [...acts, act('2026-11-27', 'row', 25)]
  assert.equal(areteToday([row], kept, [], TODAY, '0.12.0').habits[0].dontMissTwice, false)
})

const praxisText = (o: Record<string, unknown>) => JSON.stringify({
  version: 1, app: 'praxis', appVersion: '5.3.0', writtenAt: '2026-11-28T15:00:00Z', date: TODAY,
  energy: 'low', blocks: [{ id: 't-row', title: 'Morning row', start: '2026-11-28T14:30:00Z', end: '2026-11-28T15:00:00Z', ctx: 'Body' }],
  tinyDone: ['t-row'], wantSync: '2026-11-28T15:00:00Z', ...o
})

test("Praxis's file is read only for today, and only when it's Praxis's", () => {
  const p = parsePraxisToday(praxisText({}), TODAY)!
  assert.equal(p.energy, 'low')
  assert.deepEqual(p.tinyDone, ['t-row'])
  assert.equal(p.blocks.length, 1)
  assert.equal(p.wantSync, '2026-11-28T15:00:00Z')
  assert.equal(parsePraxisToday(praxisText({ date: '2026-11-27' }), TODAY), null)
  assert.equal(parsePraxisToday(praxisText({ app: 'other' }), TODAY), null)
  assert.equal(parsePraxisToday('{not json', TODAY), null)
  assert.equal(parsePraxisToday(null, TODAY), null)
  const odd = parsePraxisToday(praxisText({ energy: 'wired', blocks: [{ id: 1 }], tinyDone: [3, 'x'] }), TODAY)!
  assert.equal(odd.energy, null)
  assert.deepEqual(odd.blocks, [])
  assert.deepEqual(odd.tinyDone, ['x'])
})

test('a tick from a tiny version in Praxis logs the minimum, not the full length', () => {
  const p = parsePraxisToday(praxisText({}), TODAY)
  assert.equal(minutesForTick(row, 't-row', p, false), 5)
  assert.equal(minutesForTick(row, 't-other', p, false), 25)
  assert.equal(minutesForTick(row, 't-row', null, false), 25, 'no Praxis file: the full length, as before')
  assert.equal(minutesForTick(row, 't-other', p, true), 5, 'recovery weeks log the minimum, as before')
})

test("Arete writes its file for Praxis and reads Praxis's", async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-bridge-'))
  const praxisFile = path.join(dir, 'praxis-today.json')
  process.env['ARETE_PRAXIS_BRIDGE'] = praxisFile
  const { startBridge, readPraxisToday } = await import('../src/main/bridge.ts')
  const { toLocalDate } = await import('../src/shared/logic.ts')
  const today = toLocalDate(new Date())
  const done = [act(today, 'row', 31, { source: 'concept2', startedAt: new Date().toISOString() })]
  let syncs = 0
  startBridge({
    repo: { listActivities: () => done, listMeals: () => [meal(today)] } as never,
    settings: { habits: [row] } as never,
    appVersion: '0.12.0',
    dataDir: dir,
    appDataDir: dir,
    sync: async () => { syncs++ }
  })
  const own = path.join(dir, 'bridge', 'arete-today.json')
  for (let i = 0; i < 40 && !fs.existsSync(own); i++) await new Promise((r) => setTimeout(r, 100))
  const written = JSON.parse(fs.readFileSync(own, 'utf8'))
  assert.equal(written.app, 'arete')
  assert.equal(written.date, today)
  assert.equal(written.habits[0].minimum, 'Just 5 minutes: Morning row')
  assert.equal(written.sessions[0].minutes, 31)

  assert.equal(readPraxisToday(), null, 'no Praxis file yet')
  fs.writeFileSync(praxisFile, JSON.stringify({ version: 1, app: 'praxis', date: today, energy: 'full', blocks: [], tinyDone: ['t-row'], wantSync: null }))
  assert.deepEqual(readPraxisToday()?.tinyDone, ['t-row'])
  assert.equal(syncs, 0)
  fs.rmSync(dir, { recursive: true, force: true })
  delete process.env['ARETE_PRAXIS_BRIDGE']
})
