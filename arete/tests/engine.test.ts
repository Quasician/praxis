// The engine (database, settings, syncs, every operation in ops.ts) runs without Electron: Arete's own window is one
// host for it, Praxis's server is another. These run it in plain Node with a stand-in host.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { Store } from '../src/main/db.ts'
import { Repo } from '../src/main/repo.ts'
import { Settings } from '../src/main/settings.ts'
import { buildOps, callOp, OpRefused, OP_KINDS, SHELL_CHANNELS } from '../src/main/ops.ts'
import type { Engine, Host } from '../src/main/host.ts'
import { IPC_ARGS } from '../src/shared/ipcArgs.ts'
import { buildAreteToday } from '../src/main/today.ts'
import { addDays, toLocalDate } from '../src/shared/logic.ts'
import { TRAINING_DAYS, type AreteDay, type BridgeTraining, type BridgeWeek } from '../src/shared/bridge.ts'
import type { Habit } from '../src/shared/habits.ts'
import type { ReadingView } from '../src/shared/reading.ts'

const require = createRequire(import.meta.url)
const wasm = require.resolve('sql.js/dist/sql-wasm.wasm')

async function engine(extra: Partial<Host> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-engine-'))
  const store = await Store.open(path.join(dir, 'arete.sqlite'), wasm)
  const seen = { opened: [] as string[], atLogin: [] as boolean[], changed: 0 }
  const host: Host = {
    version: '9.9.9',
    packaged: false,
    dataDir: dir,
    // A stand-in vault: reversible, and visibly not the plain text.
    keys: { available: () => true, encrypt: (t) => Buffer.from([...t].reverse().join(''), 'utf8'), decrypt: (d) => [...d.toString('utf8')].reverse().join('') },
    tasks: { finish: async () => undefined, waits: () => false, putBack: async () => ({ went: true, back: false }) },
    openExternal: async (url) => void seen.opened.push(url),
    canNotify: () => false,
    notify: () => undefined,
    changed: () => void seen.changed++,
    updateStatus: () => null,
    openAtLogin: (on) => void seen.atLogin.push(on),
    ...extra
  }
  const settings = new Settings(path.join(dir, 'settings.json'), host.keys)
  const e: Engine = { repo: new Repo(store), settings, host }
  return { dir, store, e, ops: buildOps(e), seen }
}

test('no engine file imports Electron', () => {
  const walk = (d: string): string[] =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)]))
  const main = path.join('src', 'main')
  const offenders = walk(main)
    .filter((f) => /from\s+['"]electron['"]|require\(['"]electron['"]\)/.test(fs.readFileSync(f, 'utf8')))
  assert.deepEqual(offenders, [], 'these engine files import Electron; take what they need from the Host instead')
})

test('every channel is an engine operation or one the desktop shell answers, never both or neither', async () => {
  const { ops, store } = await engine()
  const names = [...Object.keys(ops), ...SHELL_CHANNELS].sort()
  assert.deepEqual(names, Object.keys(IPC_ARGS).sort())
  assert.equal(new Set(names).size, names.length)
  store.close()
})

test('operations run in plain Node: data in and out, settings, and what the host is asked to do', async () => {
  const { ops, store, seen } = await engine()
  assert.deepEqual(await callOp(ops, 'appInfo', []), { version: '9.9.9', packaged: false })
  const w = (await callOp(ops, 'addWeight', [{ date: '2026-12-01', kg: 80.5 }])) as { id: number; kg: number }
  assert.equal(w.kg, 80.5)
  assert.equal(((await callOp(ops, 'listWeights', ['2026-11-01', '2026-12-31'])) as unknown[]).length, 1)
  await callOp(ops, 'deleteWeight', [w.id])
  assert.equal(((await callOp(ops, 'listWeights', ['2026-11-01', '2026-12-31'])) as unknown[]).length, 0)
  const s = (await callOp(ops, 'updateSettings', [{ units: 'kg', openAtLogin: false }])) as { units: string }
  assert.equal(s.units, 'kg')
  assert.deepEqual(seen.atLogin, [false], 'starting with the computer is the host’s to apply')
  store.close()
})

test('foodTargets: nothing without a goal, then targets from the trend weight once a goal is set', async () => {
  const { ops, store } = await engine()
  const none = (await callOp(ops, 'foodTargets', [])) as { targets: unknown; hasGoal: boolean }
  assert.equal(none.hasGoal, false)
  assert.equal(none.targets, null)
  const today = toLocalDate(new Date())
  await callOp(ops, 'addWeight', [{ date: today, kg: 90 }])
  await callOp(ops, 'updateSettings', [{ weightGoal: { targetKg: 84, by: addDays(today, 84) } }])
  const v = (await callOp(ops, 'foodTargets', [])) as { targets: { kcal: number; proteinG: number; basis: string; aim: string } | null; hasGoal: boolean }
  assert.equal(v.hasGoal, true)
  assert.equal(v.targets?.aim, 'lose')
  assert.equal(v.targets?.basis, 'rough')
  assert.equal(v.targets?.proteinG, 150)
  assert.ok(v.targets && v.targets.kcal > 1500 && v.targets.kcal < 2790)
  store.close()
})

test('a key is saved through the host’s vault, never as typed, and the window only learns that it is there', async () => {
  const { ops, store, dir, e } = await engine()
  const s = (await callOp(ops, 'setSecret', ['hevy', 'made-up-key-123'])) as { secrets: Record<string, boolean> }
  assert.equal(s.secrets['hevy'], true)
  assert.ok(!JSON.stringify(s).includes('made-up-key-123'))
  assert.ok(!fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').includes('made-up-key-123'))
  assert.equal(e.settings.getSecret('hevy'), 'made-up-key-123')
  store.close()
})

test('with no vault a key is refused rather than saved in the clear', async () => {
  const { store, dir, e } = await engine()
  const none = new Settings(path.join(dir, 'other.json'), { available: () => false, encrypt: () => Buffer.alloc(0), decrypt: () => '' })
  assert.throws(() => none.setSecret('hevy', 'made-up-key-123'), /not saved/)
  assert.equal(none.public().canEncrypt, false)
  assert.equal(e.settings.public().canEncrypt, true)
  store.close()
})

test('a call that does not fit is refused by name, and an unknown operation is refused', async () => {
  const { ops, store } = await engine()
  await assert.rejects(callOp(ops, 'listWeights', ['yesterday', '2026-12-31']), /couldn't read that request/)
  await assert.rejects(callOp(ops, 'addWeight', []), /couldn't read that request/)
  await assert.rejects(callOp(ops, 'toString', []), /no operation called toString/)
  await assert.rejects(callOp(ops, 'importWithings', []), /no operation called/, 'a shell channel is not an engine operation')
  store.close()
})

test('every operation is a read or a write, and look-only runs the reads and refuses every write before it runs', async () => {
  const { ops, store, e } = await engine()
  assert.deepEqual(Object.keys(OP_KINDS).sort(), Object.keys(ops).sort())
  assert.equal(((await callOp(ops, 'listWeights', ['2026-11-01', '2026-12-31'], { lookOnly: true })) as unknown[]).length, 0)
  assert.deepEqual(await callOp(ops, 'appInfo', [], { lookOnly: true }), { version: '9.9.9', packaged: false })
  await assert.rejects(callOp(ops, 'addWeight', [{ date: '2026-12-01', kg: 80.5 }], { lookOnly: true }), (err: unknown) => {
    assert.ok(err instanceof OpRefused)
    assert.equal(err.status, 403)
    assert.match(err.message, /look-only/)
    return true
  })
  await assert.rejects(callOp(ops, 'updateSettings', [{ units: 'kg' }], { lookOnly: true }), /look-only/)
  assert.equal(e.repo.listWeights('2026-11-01', '2026-12-31').length, 0, 'the refused write changed nothing')
  assert.notEqual(e.settings.public().units, 'kg')
  store.close()
})

test('refusals carry the status Praxis answers with: 404 unknown, 400 bad arguments', async () => {
  const { ops, store } = await engine()
  await assert.rejects(callOp(ops, 'nope', []), (err: unknown) => err instanceof OpRefused && err.status === 404)
  await assert.rejects(callOp(ops, 'getWeek', ['soon']), (err: unknown) => err instanceof OpRefused && err.status === 400)
  store.close()
})

test('a key the host lends (Praxis’s Todoist token) is read from the host, never stored, and can’t be set here', async () => {
  const { dir } = await engine()
  let token: string | null = 'made-up-token-456'
  const vault = { available: () => true, encrypt: (t: string) => Buffer.from(t), decrypt: (d: Buffer) => d.toString() }
  const s = new Settings(path.join(dir, 'lent.json'), vault, { todoist: () => token })
  assert.equal(s.getSecret('todoist'), 'made-up-token-456')
  assert.equal(s.public().secrets.todoist, true)
  assert.throws(() => s.setSecret('todoist', 'another'), /comes from Praxis/)
  s.setSecret('hevy', 'made-up-hevy')
  assert.ok(!fs.readFileSync(path.join(dir, 'lent.json'), 'utf8').includes('made-up-token-456'))
  token = null
  assert.equal(s.getSecret('todoist'), null)
  assert.equal(s.public().secrets.todoist, false)
})

test('nothing in the engine reads Praxis: every import stays inside Arete’s own folder', () => {
  const walk = (d: string): string[] =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)]))
  const root = path.resolve('.')
  const offenders: string[] = []
  for (const f of walk(path.join('src', 'main'))) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:from\s+|import\(|require\()['"](\.[^'"]*)['"]/g)) {
      const spec = m[1] ?? ''
      const to = path.resolve(path.dirname(f), spec)
      if (!to.startsWith(root + path.sep)) offenders.push(`${f}: ${spec}`)
    }
  }
  assert.deepEqual(offenders, [], 'calls go one way: Praxis calls the engine, and the engine takes what it needs from the Host')
})

const rowing: Habit = {
  id: 'h1', name: 'Morning row', kind: 'row', days: [0, 1, 2, 3, 4, 5, 6], cue: 'After my alarm',
  time: '06:30', fullMinutes: 25, minimumMinutes: 5, startDate: '2026-11-01', active: true, todoistTaskIds: ['t-row']
}

test('Praxis asks for the day, the week’s review and the training history, look-only too', async () => {
  const { ops, store, e } = await engine()
  const today = toLocalDate(new Date())
  e.settings.update({ habits: [rowing] })
  e.repo.addActivity({ kind: 'row', date: today, title: 'Made-up row', durationSec: 25 * 60 })
  const day = (await callOp(ops, 'dayView', [], { lookOnly: true })) as AreteDay
  assert.equal(day.date, today)
  assert.equal(day.appVersion, '9.9.9')
  assert.deepEqual(day.habits.map((h) => [h.id, h.taskIds, h.doneToday]), [['h1', ['t-row'], 'full']])
  assert.deepEqual(day.sessions.map((x) => [x.kind, x.minutes]), [['row', 25]])
  assert.ok(!('week' in day) && !('training' in day), 'each is its own question')
  const training = (await callOp(ops, 'trainingHistory', [], { lookOnly: true })) as BridgeTraining
  assert.equal(training.days.length, TRAINING_DAYS)
  assert.equal(training.days.at(-1)?.date, today)
  assert.deepEqual(training.days.at(-1)?.sessions.map((x) => x.kind), ['row'])
  const week = (await callOp(ops, 'weekReview', [], { lookOnly: true })) as BridgeWeek | null
  assert.deepEqual(week?.habits.map((h) => h.name), ['Morning row'])
  e.settings.update({ habits: [{ ...rowing, active: false }] })
  assert.equal(await callOp(ops, 'weekReview', []), null, 'no active habits, no review')
  store.close()
})

test('the bridge file is the three answers together, so a separate Praxis and the combined app see the same', async () => {
  const { ops, store, e } = await engine()
  e.settings.update({ habits: [rowing] })
  const now = new Date()
  const file = buildAreteToday({ repo: e.repo, settings: e.settings, appVersion: '9.9.9' }, now)
  const { week, training, ...day } = file
  const { ticks, ...asked } = (await callOp(ops, 'dayView', [])) as AreteDay
  assert.deepEqual(ticks, [])
  assert.deepEqual({ ...day, writtenAt: '' }, { ...asked, writtenAt: '' })
  assert.deepEqual(training, await callOp(ops, 'trainingHistory', []))
  assert.deepEqual(week, await callOp(ops, 'weekReview', []))
  store.close()
})

test('hosted, the vault is the host’s (Praxis’s setting), never Arete’s own or one read from a file', async () => {
  const mkVault = () => {
    const v = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-vault-'))
    fs.mkdirSync(path.join(v, '.obsidian'))
    return v
  }
  const own = mkVault(), praxis = mkVault()
  let hosted: string | null = praxis
  const { ops, store, e } = await engine({ vaultPath: () => hosted })
  e.settings.update({ vaultPath: own })
  assert.equal(((await callOp(ops, 'readingPlan', [])) as ReadingView).vault, praxis)
  hosted = path.join(praxis, 'not-there')
  assert.equal(((await callOp(ops, 'readingPlan', [])) as ReadingView).vault, null, 'a vault that isn’t there is no vault')
  hosted = null
  assert.equal(((await callOp(ops, 'readingPlan', [])) as ReadingView).vault, null)
  store.close()
  // Arete's own window (no vaultPath on its host) keeps its own setting.
  const alone = await engine()
  alone.e.settings.update({ vaultPath: own })
  assert.equal(((await callOp(alone.ops, 'readingPlan', [])) as ReadingView).vault, own)
  alone.store.close()
})

test('Praxis tells the engine of a habit tick: logged at once, waiting until the sync closes its task, and can be taken back', async () => {
  const { ops, store, e, dir } = await engine()
  const today = toLocalDate(new Date())
  const walk: Habit = { ...rowing, id: 'h2', name: 'Walk', kind: 'walk', fullMinutes: 30, minimumMinutes: 5, todoistTaskIds: ['t-walk'] }
  e.settings.update({ habits: [rowing, walk] })
  await callOp(ops, 'tickHabitTask', ['t-row', 'tiny'])
  let day = (await callOp(ops, 'dayView', [])) as AreteDay
  assert.equal(day.habits.find((h) => h.id === 'h1')?.doneToday, 'minimum')
  assert.deepEqual(day.ticks.map((t) => [t.taskId, t.how]), [['t-row', 'tiny']])
  assert.deepEqual(e.repo.listActivities(today, today).map((a) => [a.kind, a.durationSec]), [['row', 5 * 60]], 'the tiny version logs the minimum')
  await callOp(ops, 'tickHabitTask', ['t-row', 'skip'])
  assert.equal(e.repo.listActivities(today, today).length, 1, 'the first tick of a habit each day counts')
  await callOp(ops, 'tickHabitTask', ['t-walk', 'skip'])
  day = (await callOp(ops, 'dayView', [])) as AreteDay
  assert.equal(day.habits.find((h) => h.id === 'h2')?.doneToday, 'none', 'a skip logs nothing')
  assert.deepEqual(day.ticks.map((t) => [t.taskId, t.how]), [['t-row', 'tiny'], ['t-walk', 'skip']])
  assert.ok(!fs.readFileSync(path.join(dir, 'habit-ticks.json'), 'utf8').includes('Walk'), 'task ids and times only')
  // The habit sync closed the walk's task: it no longer waits.
  e.repo.saveHabitTask('h2', today, 't-walk', 'skipped')
  day = (await callOp(ops, 'dayView', [])) as AreteDay
  assert.deepEqual(day.ticks.map((t) => t.taskId), ['t-row'])
  // Taken back: the row's check-in goes; the walk's task had already moved on.
  assert.deepEqual(await callOp(ops, 'undoHabitTick', ['t-row']), { undone: true, movedOn: false })
  assert.equal(e.repo.listActivities(today, today).length, 0)
  assert.deepEqual(await callOp(ops, 'undoHabitTick', ['t-walk']), { undone: true, movedOn: true })
  assert.deepEqual(await callOp(ops, 'undoHabitTick', ['t-walk']), { undone: false, movedOn: false })
  assert.deepEqual(((await callOp(ops, 'dayView', [])) as AreteDay).ticks, [])
  // A full tick logs the full length; a task that isn't a habit's is refused in words; look-only refuses them all.
  await callOp(ops, 'tickHabitTask', ['t-row', 'done'])
  assert.deepEqual(e.repo.listActivities(today, today).map((a) => a.durationSec), [25 * 60])
  await assert.rejects(callOp(ops, 'tickHabitTask', ['t-other', 'done']), /isn’t one of your habits/)
  await assert.rejects(callOp(ops, 'tickHabitTask', ['t-row', 'later']), (err: unknown) => err instanceof OpRefused && err.status === 400)
  await assert.rejects(callOp(ops, 'undoHabitTick', ['t-row'], { lookOnly: true }), (err: unknown) => err instanceof OpRefused && err.status === 403)
  // The bridge file to a separate Praxis never carries the engine's own ticks.
  assert.ok(!('ticks' in buildAreteToday({ repo: e.repo, settings: e.settings, appVersion: '9.9.9' })))
  store.close()
})

test('a tick of a habit whose task already closed today only logs it; ticks survive a restart, today’s only', async () => {
  const { ops, store, e, dir } = await engine()
  const today = toLocalDate(new Date())
  e.settings.update({ habits: [rowing] })
  e.repo.saveHabitTask('h1', today, 't-row', 'closed')
  await callOp(ops, 'tickHabitTask', ['t-row', 'done'])
  assert.equal(e.repo.listActivities(today, today).length, 1)
  assert.deepEqual(((await callOp(ops, 'dayView', [])) as AreteDay).ticks, [], 'nothing left to close')
  const { TickStore } = await import('../src/main/ticks.ts')
  const kept = new TickStore(path.join(dir, 'habit-ticks.json'))
  kept.save(today, [{ taskId: 't-row', how: 'skip', at: new Date().toISOString() }])
  assert.equal(new TickStore(path.join(dir, 'habit-ticks.json')).list(today).length, 1)
  assert.equal(kept.list('2099-01-01').length, 0, 'yesterday’s ticks are not today’s')
  fs.writeFileSync(path.join(dir, 'habit-ticks.json'), '{"date":"' + today + '","ticks":[{"taskId":"","how":"done","at":""},{"taskId":"x","how":"maybe","at":""}]}')
  assert.equal(kept.list(today).length, 0, 'odd entries are dropped')
  store.close()
})

test('a sync when Praxis asks, at most every three minutes', async () => {
  const { ops, store } = await engine()
  assert.deepEqual(await callOp(ops, 'syncIfStale', []), { started: true })
  assert.deepEqual(await callOp(ops, 'syncIfStale', []), { started: false })
  await new Promise((r) => setTimeout(r, 200))
  store.close()
})

test('a quiet engine (moved into Praxis) syncs nothing and runs no habit pass', async () => {
  const { e, store } = await engine({ quiet: () => true })
  e.settings.setSecret('hevy', 'made-up-hevy')
  const calls: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = ((url: string) => {
    calls.push(String(url))
    return Promise.reject(new Error('no network in tests'))
  }) as typeof fetch
  try {
    const { runSync, runHabitSync } = await import('../src/main/engine.ts')
    assert.deepEqual(await runSync(e), { results: {} })
    assert.equal(await runHabitSync(e), null)
    assert.deepEqual(calls, [], 'a quiet Arete must not reach any outside service')
  } finally {
    globalThis.fetch = real
    store.close()
  }
})
