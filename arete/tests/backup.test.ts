// 0.30: nightly copies of your data to a folder you choose, and restoring one. The rules (names, which copies are kept,
// when one is due) are checked as properties; copying and restoring against a real database and settings file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import fc from 'fast-check'
import { backupDue, backupName, backupsToKeep, KEEP, MAX_KEPT, parseBackupName } from '../src/shared/backup.ts'
import { BACKUP_DIR, BEFORE_RESTORE, checkBackupFolder, createBackups, listBackups, pruneBackups, settingsForBackup, verifyBackup, writeBackup } from '../src/main/backup.ts'
import { Store } from '../src/main/db.ts'
import { Repo } from '../src/main/repo.ts'

const require = createRequire(import.meta.url)
const wasm = require.resolve('sql.js/dist/sql-wasm.wasm')
const RUNS = { numRuns: 300 }
const moment = fc.date({ min: new Date('2020-01-01T00:00:00'), max: new Date('2035-12-31T23:59:59'), noInvalidDate: true })
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p))

// ---- The rules ----

test('property: a copy’s name gives back when it was made, to the second', () => {
  fc.assert(
    fc.property(moment, (d) => {
      const at = new Date(d)
      at.setMilliseconds(0)
      const back = parseBackupName(backupName(at))
      assert.equal(back && backupName(back), backupName(at))
    }),
    RUNS
  )
  for (const n of ['notes', '2026-13-01 03.15.22', '2026-02-30 03.15.22', '.partial-2026-12-01 03.15.22']) assert.equal(parseBackupName(n), null, n)
})

test('property: keeping always keeps the newest, never more than the limit, and keeping again changes nothing', () => {
  fc.assert(
    fc.property(fc.array(moment, { maxLength: 120 }), (ds) => {
      const times = ds.map((d) => +d)
      const kept = backupsToKeep(times)
      assert.ok(kept.size <= MAX_KEPT)
      for (const t of kept) assert.ok(times.includes(t))
      if (times.length) assert.ok(kept.has(Math.max(...times)))
      assert.deepEqual([...backupsToKeep([...kept])].sort(), [...kept].sort())
    }),
    RUNS
  )
})

test('property: one copy a day keeps each of the last 7 days, and copies reaching back weeks and months', () => {
  fc.assert(
    fc.property(moment, fc.integer({ min: 8, max: 400 }), (start, n) => {
      const times = Array.from({ length: n }, (_, i) => +new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 3))
      const kept = [...backupsToKeep(times)].sort((a, b) => b - a)
      for (const t of times.slice(-7)) assert.ok(kept.includes(t))
      const span = (kept[0] - kept[kept.length - 1]) / 864e5
      if (n >= 28) assert.ok(span >= 14, `after ${n} days, kept copies reach back only ${span} days`)
      if (n >= 200) assert.ok(span >= 110, `after ${n} days, kept copies reach back only ${span} days`)
    }),
    RUNS
  )
})

test('property: a copy is due once a day, after 3 AM', () => {
  fc.assert(
    fc.property(moment, fc.integer({ min: 0, max: 72 * 60 }), (now, minsAgo) => {
      const last = +now - minsAgo * 60_000
      if (minsAgo >= 25 * 60) assert.equal(backupDue(last, now), true)
      if (new Date(last).toDateString() === now.toDateString() && new Date(last).getHours() >= 3) assert.equal(backupDue(last, now), false)
      assert.equal(backupDue(+now, now), false)
    }),
    RUNS
  )
  assert.equal(backupDue(null, new Date()), true)
  assert.equal(backupDue(+new Date(2026, 11, 1, 23), new Date(2026, 11, 2, 2)), false, '11 PM, then 2 AM: not yet')
  assert.equal(backupDue(+new Date(2026, 11, 1, 23), new Date(2026, 11, 2, 4)), true, '11 PM, then 4 AM: due')
})

// ---- Copying and restoring ----

async function setup() {
  const dataDir = tmp('arete-data-')
  const folder = tmp('arete-onedrive-')
  const dbFile = path.join(dataDir, 'arete.sqlite')
  const settingsFile = path.join(dataDir, 'settings.json')
  const store = await Store.open(dbFile, wasm)
  const repo = new Repo(store)
  repo.addActivity({ kind: 'climb', date: '2026-11-25' })
  repo.addWeight({ date: '2026-11-25', kg: 80.5 })
  store.saveNow()
  fs.writeFileSync(settingsFile, JSON.stringify({ units: 'kg', habits: [], secrets: { hevy: 'ENCRYPTED-KEY' } }))
  let t = +new Date(2026, 11, 1, 3)
  const held: boolean[] = []
  const backups = createBackups({
    dataDir,
    dbFile,
    settingsFile,
    flush: () => store.saveNow(),
    hold: (on) => {
      held.push(on)
      store.hold(on)
    },
    checkDb: (data) => store.check(data),
    now: () => new Date(t)
  })
  return { dataDir, folder, dbFile, settingsFile, store, repo, backups, held, later: (ms: number) => (t += ms) }
}

test('a copy holds the database as last changed and the settings without the keys', async () => {
  const { folder, backups, repo } = await setup()
  backups.setFolder(folder)
  // A change still waiting to be saved goes into the copy.
  repo.addWeight({ date: '2026-11-26', kg: 80.1 })
  const r = backups.run()
  assert.ok(r.ok, r.ok ? '' : r.error)
  const root = path.join(folder, BACKUP_DIR)
  const [copy] = listBackups(root)
  assert.deepEqual(copy.files.sort(), ['arete.sqlite', 'settings.json'])
  const settings = fs.readFileSync(path.join(root, copy.name, 'settings.json'), 'utf8')
  assert.ok(!settings.includes('secrets') && !settings.includes('ENCRYPTED-KEY'))
  assert.equal(JSON.parse(settings).units, 'kg')
  const reopened = new Repo(await Store.open(path.join(root, copy.name, 'arete.sqlite'), wasm))
  assert.equal(reopened.listWeights('2026-11-01', '2026-11-30').length, 2)
  assert.equal(backups.tick(), null, 'not due again the same night')
})

test('restoring brings the data and settings back, keeps this PC’s keys and a safety copy, and holds saving', async () => {
  const { folder, backups, repo, store, dbFile, settingsFile, dataDir, held, later } = await setup()
  backups.setFolder(folder)
  backups.run()
  later(864e5)
  repo.addWeight({ date: '2026-11-30', kg: 79 })
  fs.writeFileSync(settingsFile, JSON.stringify({ units: 'lb', secrets: { hevy: 'NEWER-KEY' } }))
  const name = listBackups(path.join(folder, BACKUP_DIR))[0].name
  const r = backups.restore(name)
  assert.deepEqual(held, [true])
  // Held: a change now isn't saved over the restored file (Arete restarts next).
  repo.addWeight({ date: '2026-12-01', kg: 78 })
  store.close()
  const after = new Repo(await Store.open(dbFile, wasm))
  assert.deepEqual(after.listWeights('2026-11-01', '2026-12-31').map((w) => w.kg), [80.5])
  const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
  assert.equal(s.units, 'kg')
  assert.deepEqual(s.secrets, { hevy: 'NEWER-KEY' })
  // What was here before is in the safety copy, and the backup folder setting wasn't touched.
  assert.ok(r.safetyCopy.startsWith(path.join(dataDir, BEFORE_RESTORE)))
  const safe = new Repo(await Store.open(path.join(r.safetyCopy, 'arete.sqlite'), wasm))
  assert.equal(safe.listWeights('2026-11-01', '2026-11-30').length, 2)
  assert.equal(backups.state().folder, path.resolve(folder))
  assert.deepEqual(backups.tick(), null, 'no copies while restoring')
})

test('a changed, damaged or newer copy is refused before anything is replaced', async () => {
  const { folder, backups, store, settingsFile, held } = await setup()
  backups.setFolder(folder)
  backups.run()
  const root = path.join(folder, BACKUP_DIR)
  const name = listBackups(root)[0].name
  const before = fs.readFileSync(settingsFile, 'utf8')
  fs.appendFileSync(path.join(root, name, 'settings.json'), ' ')
  assert.throws(() => backups.restore(name), /changed since it was made/)
  assert.throws(() => backups.restore('../../x'), /No such backup/)
  assert.equal(fs.readFileSync(settingsFile, 'utf8'), before)
  assert.deepEqual(held, [])
  // The database check: garbage, and a database from a newer Arete.
  assert.match(store.check(new Uint8Array([1, 2, 3, 4])) ?? '', /can’t be opened|damaged/)
  const SQL = await (await import('sql.js')).default({ wasmBinary: fs.readFileSync(wasm).buffer as ArrayBuffer })
  const db = new SQL.Database()
  db.exec('CREATE TABLE t (x); PRAGMA user_version = 9999')
  assert.match(store.check(db.export()) ?? '', /newer Arete/)
  assert.equal(verifyBackup(path.join(root, name), (d) => store.check(d)) !== null, true)
})

test('old copies are removed by the rules, and nothing else in the folder is touched', async () => {
  const { dbFile, settingsFile } = await setup()
  const root = path.join(tmp('arete-prune-'), BACKUP_DIR)
  for (let i = 0; i < 60; i++) writeBackup(root, { dbFile, settingsFile }, new Date(2026, 8, 1 + i, 3))
  fs.mkdirSync(path.join(root, '2026-01-01 03.00.00'))
  fs.writeFileSync(path.join(root, 'my notes.txt'), 'keep me')
  const removed = pruneBackups(root)
  const left = listBackups(root)
  assert.equal(left.length + removed.length, 60)
  assert.ok(left.length <= MAX_KEPT && left.length >= KEEP.days)
  assert.ok(fs.existsSync(path.join(root, 'my notes.txt')))
  assert.ok(fs.existsSync(path.join(root, '2026-01-01 03.00.00')))
})

test('a backup folder must exist, be a full path, and sit outside Arete’s data folder; failures are recorded', async () => {
  const dataDir = tmp('arete-data-')
  assert.match(checkBackupFolder('relative', dataDir) ?? '', /full path/)
  assert.match(checkBackupFolder(path.join(dataDir, 'missing'), dataDir) ?? '', /doesn’t exist/)
  assert.match(checkBackupFolder(dataDir, dataDir) ?? '', /outside/)
  assert.equal(checkBackupFolder(tmp('arete-ok-'), dataDir), null)
  assert.equal(settingsForBackup('not json'), null)

  const { folder, backups } = await setup()
  backups.setFolder(folder)
  fs.rmSync(folder, { recursive: true })
  const r = backups.run()
  assert.equal(r.ok, false)
  assert.match(backups.state().lastError ?? '', /doesn’t exist/)
})
