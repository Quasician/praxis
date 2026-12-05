import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays } from '../src/shared/logic.ts'
import { areteToday, bridgeRoutines, bridgeTraining, TRAINING_DAYS, contextOfKind, lastText, minimumText, minutesForTick, parsePraxisToday, skippedInPraxis, targetText, ticksToApply, withEngineTicks } from '../src/shared/bridge.ts'
import { KG_PER_LB } from '../src/shared/logic.ts'
import type { Routine } from '../src/shared/progression.ts'
import type { GoalProgress } from '../src/shared/goals.ts'
import type { Habit } from '../src/shared/habits.ts'
import type { Activity, Meal } from '../src/shared/types.ts'
import { isHardSession } from '../src/shared/readiness.ts'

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
    repo: { allActivities: () => done, listMeals: () => [meal(today)] } as never,
    settings: { habits: [row], liftGoals: [], program: null, public: () => ({ units: 'lb' }), getSecret: () => null } as never,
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
  assert.equal(written.week?.habits?.[0]?.name, row.name, '0.14: the habit week goes to Praxis for its weekly review')
  assert.equal(written.habits[0].minimum, 'Just 5 minutes: Morning row')
  assert.equal(written.sessions[0].minutes, 31)

  assert.equal(readPraxisToday(), null, 'no Praxis file yet')
  fs.writeFileSync(praxisFile, JSON.stringify({ version: 1, app: 'praxis', date: today, energy: 'full', blocks: [], tinyDone: ['t-row'], wantSync: null }))
  assert.deepEqual(readPraxisToday()?.tinyDone, ['t-row'])
  assert.equal(syncs, 0)
  fs.rmSync(dir, { recursive: true, force: true })
  delete process.env['ARETE_PRAXIS_BRIDGE']
})

const lb = (n: number) => n * KG_PER_LB

test('targets and last time read the way you log them (both dumbbells together, in your units)', () => {
  assert.equal(targetText([{ type: 'warmup', weight_kg: lb(40), reps: 10 }, ...[9, 9, 9].map((r) => ({ type: 'normal', weight_kg: lb(70), reps: r }))], 'lb'), '3 × 9 · 70 lb')
  assert.equal(targetText([{ type: 'normal', reps: null, rep_range: { start: 6, end: 10 } }, { type: 'normal', reps: null, rep_range: { start: 6, end: 10 } }], 'lb'), '2 × 6')
  assert.equal(targetText([{ type: 'normal', duration_seconds: 45 }], 'lb'), '45 s')
  assert.equal(targetText([{ type: 'normal', weight_kg: 30, reps: 8 }, { type: 'normal', weight_kg: 30, reps: 8 }], 'kg'), '2 × 8 · 30 kg')
  assert.equal(lastText({ date: '2026-11-24', sets: [9, 8, 8].map((r) => ({ kg: lb(70), reps: r, sec: null })) }, 'lb'), '9, 8, 8 · 70 lb')
  assert.equal(lastText({ date: '2026-11-24', sets: [7, 6, 6].map((r) => ({ kg: null, reps: r, sec: null })) }, 'lb'), '7, 6, 6')
  assert.equal(lastText({ date: '2026-11-24', sets: [{ kg: null, reps: null, sec: 40 }] }, 'lb'), '40 s')
  assert.equal(lastText(undefined, 'lb'), null)
})

test("the start card's data: each routine's targets and last time, its goal, the program week and the last session", () => {
  const upperA: Routine = { id: 'r1', title: 'Upper A', notes: null, exercises: [
    { title: 'Bench Press (Dumbbell)', exercise_template_id: 'bench', superset_id: null, rest_seconds: 90, notes: null, sets: [9, 9, 9].map((r) => ({ type: 'normal', weight_kg: lb(70), reps: r })) },
    { title: 'Pull Up', exercise_template_id: 'pull', superset_id: null, rest_seconds: 90, notes: null, sets: [7, 7, 7].map((r) => ({ type: 'normal', reps: r })) },
    { title: 'Warm-up only', exercise_template_id: 'wu', superset_id: null, rest_seconds: null, notes: null, sets: [{ type: 'warmup', reps: 10 }] }
  ] }
  const lifted = act('2026-11-24', 'lift', 60, { source: 'hevy', title: 'Upper A', detail: { lifts: [
    { name: 'Bench Press (Dumbbell)', templateId: 'bench', sets: 3, bestE1rmKg: 40, topWeightKg: lb(70), bestReps: 9, workSets: [9, 8, 8].map((r) => ({ kg: lb(70), reps: r, sec: null })) }
  ] } })
  const goal = (status: GoalProgress['status'], deadline: string, label: string): GoalProgress => ({
    goal: { id: label, label, exercise: 'Bench Press (Dumbbell)', metric: 'e1rm', regions: [], startDate: '2026-11-01', deadline, baseline: null, target: null, rule: { pct: 10 } },
    history: null, baseline: 1, target: 2, latest: null, best: null, progress: 0.5, expected: 0.5, reachedOn: null, status, series: []
  })
  const [r] = bridgeRoutines([upperA], [lifted], [goal('reached', '2026-12-01', 'Old goal'), goal('on-pace', '2027-01-17', 'DB bench +10%')], 'lb')
  assert.equal(r.title, 'Upper A')
  assert.deepEqual(r.exercises, [
    { name: 'Bench Press (Dumbbell)', target: '3 × 9 · 70 lb', last: '9, 8, 8 · 70 lb' },
    { name: 'Pull Up', target: '3 × 7', last: null }
  ], 'warm-up-only exercises are left out')
  assert.equal(r.goal, 'Goal: DB bench +10% by Jan 17 · on pace', 'a goal still being worked on comes before a reached one')

  const rowed = act('2026-11-27', 'row', 31, { source: 'concept2', title: 'Zone 2', detail: { paceSecPer500: 148 } })
  const f = areteToday([row], [rowed, lifted], [], TODAY, '0.13.0', new Date(), {
    units: 'lb', program: { name: 'Rowing program', start: '2026-10-26', weeks: 12, kind: 'row' }, routines: [upperA]
  })
  assert.deepEqual(f.program, { name: 'Rowing program', kind: 'row', week: 5, weeks: 12 })
  assert.deepEqual(f.habits[0].last, { date: '2026-11-27', minutes: 31, title: 'Zone 2', paceSecPer500: 148 })
  assert.equal(f.routines[0].exercises[0].last, '9, 8, 8 · 70 lb')
  assert.equal(f.units, 'lb')
  const outside = areteToday([row], [], [], '2027-02-01', '0.13.0', new Date(), { program: { name: 'Rowing program', start: '2026-10-26', weeks: 12, kind: 'row' } })
  assert.equal(outside.program, null, 'no program week once the program is over')
})

test("0.29: Praxis's habit ticks are read tolerantly", () => {
  assert.deepEqual(parsePraxisToday(praxisText({}), TODAY)!.habitTicks, [], 'an older Praxis sends none')
  const p = parsePraxisToday(praxisText({ habitTicks: [
    { taskId: 't-row', how: 'done', at: '2026-11-28T15:01:00Z' },
    { taskId: 't-walk', how: 'skip' },
    { taskId: 't-x', how: 'maybe', at: '' }, { how: 'done' }, { taskId: '', how: 'done' }, null, 'x'
  ] }), TODAY)!
  assert.deepEqual(p.habitTicks, [
    { taskId: 't-row', how: 'done', at: '2026-11-28T15:01:00Z' },
    { taskId: 't-walk', how: 'skip', at: '' }
  ])
  assert.equal(parsePraxisToday(praxisText({ habitTicks: 'nope' }), TODAY)!.habitTicks.length, 0)
  assert.equal(skippedInPraxis('t-walk', p), true)
  assert.equal(skippedInPraxis('t-row', p), false)
  assert.equal(skippedInPraxis('t-walk', null), false)
})

test('0.29: each habit acts on one Praxis tick a day, only for its own active tasks, and not twice', () => {
  const walk = { ...row, id: 'walk', name: 'Walk', todoistTaskIds: ['t-walk'] }
  const old = { ...row, id: 'old', active: false, todoistTaskIds: ['t-old'] }
  const habits = [{ ...row, todoistTaskIds: ['t-row', 't-row2'] }, walk, old]
  const ticks = [
    { taskId: 't-row2', how: 'skip' as const, at: '2026-11-28T16:00:00Z' },
    { taskId: 't-row', how: 'done' as const, at: '2026-11-28T15:00:00Z' },
    { taskId: 't-walk', how: 'skip' as const, at: '2026-11-28T09:00:00Z' },
    { taskId: 't-old', how: 'done' as const, at: '2026-11-28T09:00:00Z' },
    { taskId: 't-unknown', how: 'done' as const, at: '2026-11-28T09:00:00Z' }
  ]
  const out = ticksToApply(habits, ticks, () => false)
  assert.deepEqual(out.map((t) => [t.habit.id, t.taskId, t.how]), [['walk', 't-walk', 'skip'], [row.id, 't-row', 'done']])
  assert.deepEqual(ticksToApply(habits, ticks, (id) => id === 'walk').map((t) => t.habit.id), [row.id], 'already handled today')
  assert.deepEqual(ticksToApply(habits, [], () => false), [])
})

// ---------- 0.30 training history for Praxis's weekly planner ----------

test('training history: every one of the last 28 days, with sleep, scheduled training habits and sessions', () => {
  const lifts: Habit = { ...row, id: 'h4', name: 'Lift', kind: 'lift', days: [1, 3], todoistTaskIds: ['t-lift'] }
  const acts = [
    act('2026-10-31', 'row', 30),                                            // 28 days ago and one: left out
    act('2026-11-01', 'row', 30, { title: 'Steady' }),
    act('2026-11-24', 'lift', 55, { title: 'Lower A', startedAt: '2026-11-24T17:00:00Z' }),
    act('2026-11-24', 'row', 20, { startedAt: '2026-11-24T14:00:00Z' }),
    act('2026-11-26', 'piano', 30),                                          // a practice, not training
    act(TODAY, 'row', null, { source: 'habit' })
  ]
  const nights = [{ date: '2026-11-24', minutes: 351.6, score: 70, hrvAvg: 40, hrvWeekly: 45, hrvStatus: 'BALANCED' }]
  const plan = [['row'], ['lift'], [], ['lift', 'meditate'], [], [], []] as Activity['kind'][][]
  const t = bridgeTraining([row, art, lifts], acts, nights, plan, { name: 'Base', kind: 'row', start: '2026-11-16', weeks: 6 }, TODAY)
  assert.equal(t.days.length, TRAINING_DAYS)
  assert.equal(t.days[0].date, '2026-11-01')
  assert.equal(t.days.at(-1)!.date, TODAY)
  const tue = t.days.find((d) => d.date === '2026-11-24')!
  assert.deepEqual(tue, {
    date: '2026-11-24', sleepMinutes: 352, planned: ['row', 'lift'],
    sessions: [{ kind: 'row', minutes: 20, hard: false }, { kind: 'lift', minutes: 55, hard: true }]
  })
  assert.deepEqual(t.days.find((d) => d.date === '2026-11-26')!.sessions, [])
  assert.deepEqual(t.days.at(-1)!.sessions, [{ kind: 'row', minutes: null, hard: false }])
  assert.deepEqual(t.plan, [['row'], ['lift'], [], ['lift'], [], [], []])
  assert.deepEqual(t.program, { name: 'Base', kind: 'row', start: '2026-11-16', weeks: 6 })
  // No titles, ever.
  assert.ok(!JSON.stringify(t).includes('Lower') && !JSON.stringify(t).includes('Steady'))
})

test('training history only goes in the file when the weekly plan is passed', () => {
  assert.equal(areteToday([row], [], [], TODAY, '0.30.0').training, undefined)
  const t = areteToday([row], [], [], TODAY, '0.30.0', new Date(), { plan: [[], [], [], [], [], [], []] }).training
  assert.ok(t && t.days.length === TRAINING_DAYS && t.days.every((d) => d.sleepMinutes === null) && t.program === null)
})

test('hard sessions: a lower-body lift, intervals, a hike, or two hours', () => {
  assert.equal(isHardSession(act(TODAY, 'lift', 50, { title: 'Legs' })), true)
  assert.equal(isHardSession(act(TODAY, 'lift', 50, { title: 'Push A' })), false)
  assert.equal(isHardSession(act(TODAY, 'row', 30, { detail: { workoutType: 'Interval' } } as Partial<Activity>)), true)
  assert.equal(isHardSession(act(TODAY, 'hike', 60)), true)
  assert.equal(isHardSession(act(TODAY, 'walk', 125)), true)
  assert.equal(isHardSession(act(TODAY, 'walk', null)), false)
})

test('0.34: ticks told to the engine join the file’s for the habit sync: a tiny one counts as the minimum, a skip as a skip', () => {
  const at = '2026-12-07T17:00:00Z'
  assert.equal(withEngineTicks(null, []), null, 'nothing told, nothing from a file: no ticks')
  const file = { habitTicks: [{ taskId: 't-a', how: 'done' as const, at }], tinyDone: ['t-a'] }
  assert.equal(withEngineTicks(file, []), file)
  const both = withEngineTicks(file, [{ taskId: 't-row', how: 'tiny', at }, { taskId: 't-walk', how: 'skip', at }, { taskId: 't-c', how: 'done', at }])
  assert.deepEqual(both?.habitTicks.map((t) => [t.taskId, t.how]), [['t-a', 'done'], ['t-row', 'done'], ['t-walk', 'skip'], ['t-c', 'done']])
  assert.deepEqual(both?.tinyDone, ['t-a', 't-row'])
  assert.equal(minutesForTick(row, 't-row', both, false), row.minimumMinutes)
  assert.equal(minutesForTick(row, 't-c', both, false), row.fullMinutes)
  assert.equal(skippedInPraxis('t-walk', both), true)
  assert.deepEqual(withEngineTicks(null, [{ taskId: 't-row', how: 'done', at }]), { habitTicks: [{ taskId: 't-row', how: 'done', at }], tinyDone: [] }, 'no file: the engine’s ticks alone')
})
