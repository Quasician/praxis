// 0.33: moving your data between a Windows PC and a Mac with the backups: which copy is offered, which can be restored,
// and folders from the other computer cleared. The rules, then two real data folders sharing one backup folder.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { clearMissingPaths, machineKind, machineName, newerCopyElsewhere, readMadeBy, versionProblem } from '../src/shared/backupMove.ts'
import type { BackupInfo } from '../src/shared/backup.ts'
import { BACKUP_DIR, createBackups, listBackups } from '../src/main/backup.ts'
import { Store } from '../src/main/db.ts'
import { Repo } from '../src/main/repo.ts'

const require = createRequire(import.meta.url)
const wasm = require.resolve('sql.js/dist/sql-wasm.wasm')
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p))
const copy = (at: number, machine?: string, kind?: BackupInfo['kind']): BackupInfo => ({ name: String(at), at, bytes: 1, files: [], ...(machine ? { machine } : {}), ...(kind ? { kind } : {}) })

// ---- The rules ----

test('the kind of computer, and how it is named', () => {
  assert.equal(machineKind('win32'), 'windows')
  assert.equal(machineKind('darwin'), 'mac')
  assert.equal(machineKind('linux'), 'other')
  assert.equal(machineName('windows'), 'your Windows PC')
  assert.equal(machineName('mac'), 'your Mac')
  assert.equal(machineName('other'), 'your other computer')
  assert.equal(machineName(undefined), 'your other computer')
})

test('which computer made a copy is read tolerantly, and a bad field is left out', () => {
  assert.deepEqual(readMadeBy({ machine: 'abcdef0123456789', kind: 'mac', version: '0.34.0', app: 'arete' }), { machine: 'abcdef0123456789', kind: 'mac', version: '0.34.0' })
  assert.deepEqual(readMadeBy({ app: 'arete' }), {})
  assert.deepEqual(readMadeBy({ machine: 'Thomas-PC', kind: 'linux', version: 'v1' }), {})
  assert.deepEqual(readMadeBy({ machine: 'abc', kind: 'windows' }), { kind: 'windows' })
  assert.deepEqual(readMadeBy({ machine: 'abcdef01', version: '1.2.3.4' }), { machine: 'abcdef01' })
  assert.deepEqual(readMadeBy({ machine: 'abcdef0', kind: 'other', version: '1.2' }), { kind: 'other' })
  assert.deepEqual(readMadeBy({ machine: 'ABCDEF01', version: 'x1.2.3' }), {})
  assert.deepEqual(readMadeBy({ machine: 'abcdef01!', version: '1.2.3x' }), {})
  assert.deepEqual(readMadeBy(null), {})
  assert.deepEqual(readMadeBy('x'), {})
})

test('the newest copy is offered only when the other computer made it after this one last had its data saved', () => {
  const pc = 'aaaaaaaa', mac = 'bbbbbbbb'
  // A Mac just set up (nothing saved or restored): the PC's newest copy.
  assert.equal(newerCopyElsewhere([copy(10, pc, 'windows'), copy(20, pc, 'windows')], mac, null)?.at, 20)
  // The Mac has restored it (or copied since): nothing.
  assert.equal(newerCopyElsewhere([copy(20, pc)], mac, 20), null)
  assert.equal(newerCopyElsewhere([copy(20, pc)], mac, 25), null)
  // Home again: the PC sees the Mac's later copy.
  assert.equal(newerCopyElsewhere([copy(20, pc), copy(90, mac)], pc, 20)?.at, 90)
  // This computer made the newest copy: up to date, whatever the other made before.
  assert.equal(newerCopyElsewhere([copy(20, pc), copy(90, mac), copy(95, pc)], pc, 95), null)
  assert.equal(newerCopyElsewhere([copy(20, pc), copy(95, pc), copy(90, mac)], pc, null), null)
  // A copy that doesn't say which computer made it (before 0.33) is never offered.
  assert.equal(newerCopyElsewhere([copy(99)], mac, null), null)
  assert.equal(newerCopyElsewhere([], mac, null), null)
})

test('a copy from a newer Arete is refused, with what to do', () => {
  assert.match(versionProblem('0.35.0', '0.34.0') ?? '', /made by Arete 0\.35\.0, newer than this one \(0\.34\.0\)\. Update Arete first/)
  assert.equal(versionProblem('0.34.0', '0.34.0'), null)
  assert.equal(versionProblem('0.33.2', '0.34.0'), null)
  assert.equal(versionProblem(undefined, '0.34.0'), null)
})

test('folders the other computer had are cleared; folders here and other settings are kept', () => {
  const here = new Set(['/Users/me/Atelier'])
  const exists = (p: string) => here.has(p)
  const r = clearMissingPaths({ vaultPath: 'G:\\Atelier', units: 'kg' }, ['vaultPath'], exists)
  assert.deepEqual(r, { settings: { vaultPath: null, units: 'kg' }, cleared: ['vaultPath'] })
  assert.deepEqual(clearMissingPaths({ vaultPath: '/Users/me/Atelier' }, ['vaultPath'], exists), { settings: { vaultPath: '/Users/me/Atelier' }, cleared: [] })
  assert.deepEqual(clearMissingPaths({ vaultPath: null }, ['vaultPath'], exists), { settings: { vaultPath: null }, cleared: [] })
  assert.deepEqual(clearMissingPaths({ vaultPath: '' }, ['vaultPath'], exists), { settings: { vaultPath: '' }, cleared: [] })
  assert.deepEqual(clearMissingPaths({}, ['vaultPath'], exists), { settings: {}, cleared: [] })
  assert.deepEqual(clearMissingPaths({ vaultPath: 5 }, ['vaultPath'], () => false), { settings: { vaultPath: 5 }, cleared: [] })
})

// ---- A PC and a Mac sharing one backup folder ----

async function computer(folder: string, platform: string, appVersion: string, clock: { t: number }, vault: string | null) {
  const dataDir = tmp(`arete-${platform}-`)
  const dbFile = path.join(dataDir, 'arete.sqlite')
  const settingsFile = path.join(dataDir, 'settings.json')
  const store = await Store.open(dbFile, wasm)
  const repo = new Repo(store)
  store.saveNow()
  fs.writeFileSync(settingsFile, JSON.stringify({ units: 'kg', vaultPath: vault, secrets: { hevy: `KEY-ON-${platform}` } }))
  const backups = createBackups({
    dataDir, dbFile, settingsFile, platform, appVersion,
    flush: () => store.saveNow(),
    hold: (on) => store.hold(on),
    checkDb: (data) => store.check(data),
    exists: (p) => p === vault,
    now: () => new Date(clock.t)
  })
  backups.setFolder(folder)
  return { dataDir, settingsFile, store, repo, backups }
}

test('to the Mac and home again: the newer copy is offered, restored, and offered back', async () => {
  const folder = tmp('arete-cloud-')
  const clock = { t: +new Date(2026, 11, 18, 3) }
  const pc = await computer(folder, 'win32', '0.34.0', clock, 'G:\\Atelier')
  pc.repo.addWeight({ date: '2026-12-17', kg: 80.2 })
  assert.ok(pc.backups.run().ok)
  const [fromPc] = listBackups(path.join(folder, BACKUP_DIR))
  assert.equal(fromPc?.kind, 'windows')
  assert.equal(fromPc?.version, '0.34.0')
  assert.match(fromPc?.machine ?? '', /^[a-f0-9]{16}$/)
  assert.equal(pc.backups.state().newerCopy, null, 'the PC made it: nothing to offer the PC')

  // The Mac, set up the next day: it offers the PC's copy and makes none of its own meanwhile.
  clock.t += 864e5
  const mac = await computer(folder, 'darwin', '0.34.0', clock, '/Users/me/Atelier')
  const st = mac.backups.state()
  assert.equal(st.here, 'mac')
  assert.equal(st.newerCopy?.name, fromPc?.name)
  assert.equal(mac.backups.pending()?.name, fromPc?.name)
  assert.equal(mac.backups.tick(), null, 'no nightly copy of the Mac’s empty data over the PC’s')

  mac.backups.restore(fromPc?.name ?? '')
  const restored = JSON.parse(fs.readFileSync(mac.settingsFile, 'utf8'))
  assert.equal(restored.vaultPath, null, 'the PC’s G:\\ vault is cleared on the Mac')
  assert.equal(restored.secrets.hevy, 'KEY-ON-darwin', 'the Mac keeps its own keys')
  const back = await Store.open(path.join(mac.dataDir, 'arete.sqlite'), wasm)
  assert.equal(new Repo(back).listWeights('2026-12-01', '2026-12-31').some((w) => w.kg === 80.2), true)
  // Restored: up to date, nightly copies go on.
  const mac2 = createBackups({ dataDir: mac.dataDir, dbFile: path.join(mac.dataDir, 'arete.sqlite'), settingsFile: mac.settingsFile, platform: 'darwin', appVersion: '0.34.0',
    flush: () => undefined, hold: () => undefined, checkDb: (d) => back.check(d), now: () => new Date(clock.t) })
  assert.equal(mac2.state().newerCopy, null)

  // Two weeks on the Mac, then home: the PC offers the Mac's copy.
  clock.t += 14 * 864e5
  assert.ok(mac2.run().ok)
  const st2 = pc.backups.state()
  assert.equal(st2.newerCopy?.kind, 'mac')
  assert.equal(pc.backups.tick(), null)
})

test('keeping what is here sets the newer copy aside and starts nightly copies again', async () => {
  const folder = tmp('arete-cloud-')
  const clock = { t: +new Date(2026, 11, 18, 3) }
  const pc = await computer(folder, 'win32', '0.34.0', clock, null)
  assert.ok(pc.backups.run().ok)
  clock.t += 864e5
  const mac = await computer(folder, 'darwin', '0.34.0', clock, null)
  assert.ok(mac.backups.state().newerCopy)
  mac.backups.keepThisData()
  assert.equal(mac.backups.state().newerCopy, null)
  assert.ok(mac.backups.tick()?.ok)
})

test('a copy from a newer Arete is refused before anything changes', async () => {
  const folder = tmp('arete-cloud-')
  const clock = { t: +new Date(2026, 11, 18, 3) }
  const mac = await computer(folder, 'darwin', '0.35.0', clock, null)
  mac.repo.addWeight({ date: '2026-12-17', kg: 79 })
  assert.ok(mac.backups.run().ok)
  clock.t += 864e5
  const pc = await computer(folder, 'win32', '0.34.0', clock, null)
  const name = pc.backups.state().newerCopy?.name ?? ''
  assert.throws(() => pc.backups.restore(name), /Update Arete first/)
  assert.equal(fs.existsSync(path.join(pc.dataDir, 'before-restore')), false, 'nothing was touched')
})

test('older copies (before 0.33) still list and restore, and are never offered', async () => {
  const folder = tmp('arete-cloud-')
  const clock = { t: +new Date(2026, 11, 18, 3) }
  const pc = await computer(folder, 'win32', '0.34.0', clock, null)
  assert.ok(pc.backups.run().ok)
  const root = path.join(folder, BACKUP_DIR)
  const [c] = listBackups(root)
  const mf = path.join(root, c?.name ?? '', 'backup.json')
  const { machine: _m, kind: _k, version: _v, ...old } = JSON.parse(fs.readFileSync(mf, 'utf8'))
  fs.writeFileSync(mf, JSON.stringify(old))
  clock.t += 864e5
  const mac = await computer(folder, 'darwin', '0.34.0', clock, null)
  assert.equal(mac.backups.state().newerCopy, null)
  assert.equal(mac.backups.state().backups.length, 1)
  assert.doesNotThrow(() => mac.backups.restore(c?.name ?? ''))
})
