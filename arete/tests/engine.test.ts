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
import { connectInProcess, readPraxisToday, readPraxisWrittenAt } from '../src/main/bridge.ts'
import { examplePraxisToday } from '../src/shared/bridgeContract.ts'
import { toLocalDate } from '../src/shared/logic.ts'

const require = createRequire(import.meta.url)
const wasm = require.resolve('sql.js/dist/sql-wasm.wasm')

/** The files that may use Electron: the window, its IPC, the updater and the Electron host. Everything else is engine. */
const SHELL_FILES = ['index.ts', 'ipc.ts', 'backupIpc.ts', 'ipcGuard.ts', 'hostElectron.ts', 'updater.ts', 'windowState.ts', 'startup.ts']

async function engine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-engine-'))
  const store = await Store.open(path.join(dir, 'arete.sqlite'), wasm)
  const seen = { opened: [] as string[], atLogin: [] as boolean[], changed: 0 }
  const host: Host = {
    version: '9.9.9',
    packaged: false,
    dataDir: dir,
    // A stand-in vault: reversible, and visibly not the plain text.
    keys: { available: () => true, encrypt: (t) => Buffer.from([...t].reverse().join(''), 'utf8'), decrypt: (d) => [...d.toString('utf8')].reverse().join('') },
    openExternal: async (url) => void seen.opened.push(url),
    canNotify: () => false,
    notify: () => undefined,
    changed: () => void seen.changed++,
    updateStatus: () => null,
    openAtLogin: (on) => void seen.atLogin.push(on)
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
    .filter((f) => !SHELL_FILES.includes(path.relative(main, f)))
    .filter((f) => /from\s+['"]electron['"]|require\(['"]electron['"]\)/.test(fs.readFileSync(f, 'utf8')))
  assert.deepEqual(offenders, [], 'these engine files import Electron; take what they need from the Host instead')
  for (const f of SHELL_FILES) assert.ok(fs.existsSync(path.join(main, f)), `${f} is listed as a shell file but is gone`)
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
  await assert.rejects(callOp(ops, 'copyDiagnostics', []), /no operation called/, 'a shell channel is not an engine operation')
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

test('the bridge in-process: Arete’s side built on asking, Praxis’s side followed when handed over, no files', async () => {
  const { e, store, dir } = await engine()
  let synced = 0
  const b = connectInProcess({ repo: e.repo, settings: e.settings, appVersion: '9.9.9', sync: async () => void synced++, habitSync: async () => undefined })
  const today = toLocalDate(new Date())
  const mine = b.areteToday() as { app: string; appVersion: string; date: string }
  assert.equal(mine.app, 'arete')
  assert.equal(mine.appVersion, '9.9.9')
  assert.equal(mine.date, today)
  assert.equal(readPraxisWrittenAt(), null, 'nothing handed over yet')
  const theirs = { ...examplePraxisToday(today), habitTicks: [], sick: { on: true, at: new Date().toISOString() } }
  assert.equal(b.fromPraxis(JSON.stringify(theirs)), true)
  assert.equal(b.fromPraxis(JSON.stringify({ ...theirs, writtenAt: '2030-01-01T00:00:00.000Z' })), false, 'only writtenAt changed')
  assert.equal(readPraxisToday()?.date, today)
  assert.equal(readPraxisWrittenAt(), theirs.writtenAt)
  assert.equal(e.settings.sick?.on, true, 'a sick day taken in Praxis is followed')
  assert.equal(synced, 1, 'Praxis waiting on a workout asks for a sync')
  assert.ok(!fs.readdirSync(dir).includes('bridge'), 'no bridge folder')
  store.close()
})
