// Every database upgrade path: a database left at each older schema version, holding realistic data written the way
// that version wrote it, is opened by today's Arete. Nothing may be lost, the result must match a database created new,
// and the app's own reads (Repo) must see every row. A broken upgrade is the one bug a quick release can't undo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core'
import { Store } from '../src/main/db.ts'
import { Repo } from '../src/main/repo.ts'
import { MIGRATIONS, activities, habitTasks, meals, nights, weights } from '../src/main/schema.ts'

const require = createRequire(import.meta.url)
const wasm = require.resolve('sql.js/dist/sql-wasm.wasm')
let SQL: SqlJsStatic
const sql = async () => (SQL ??= await initSqlJs({ locateFile: () => wasm }))

type Row = Record<string, string | number | null>

/**
 * Rows as Arete wrote them, each with the schema version that first had its table and columns. A database at version v
 * holds every row whose version is v or lower. Text includes quotes, newlines and non-ASCII on purpose.
 */
const FIXTURES: { since: number; table: string; row: Row }[] = [
  // 1: activities, weights, meals
  { since: 1, table: 'activities', row: { kind: 'climb', source: 'manual', external_id: null, date: '2025-03-02', started_at: null, title: 'Bouldering – "the cave"', duration_sec: 5400, distance_m: null, detail: '{}' } },
  { since: 1, table: 'activities', row: { kind: 'strength', source: 'hevy', external_id: 'hevy-9f1c', date: '2025-03-04', started_at: '2025-03-04T07:12:00Z', title: 'Push day', duration_sec: 3720, distance_m: null, detail: JSON.stringify({ hevyVersion: 1, exercises: [{ name: 'Bench Press (Barbell)', sets: [{ kg: 60, reps: 8 }, { kg: 60, reps: 7 }] }] }) } },
  { since: 1, table: 'activities', row: { kind: 'row', source: 'concept2', external_id: '81234567', date: '2025-03-05', started_at: '2025-03-05T18:30:00Z', title: 'Just Row', duration_sec: 1200, distance_m: 5012.5, detail: JSON.stringify({ paceSecPer500: 119.7, strokeRate: 24 }) } },
  { since: 1, table: 'weights', row: { date: '2025-03-02', measured_at: '2025-03-02T07:01:00Z', kg: 81.35, fat_pct: null, source: 'manual', external_id: null } },
  { since: 1, table: 'weights', row: { date: '2025-03-03', measured_at: '2025-03-03T06:58:12Z', kg: 81.1, fat_pct: 18.4, source: 'withings', external_id: 'w-55012' } },
  { since: 1, table: 'meals', row: { date: '2025-03-02', slot: 'breakfast', description: 'Oats, 2 eggs\nand a "flat white" — café', portion: 'normal', kcal: 540, protein_g: 31, source: 'manual' } },
  { since: 1, table: 'meals', row: { date: '2025-03-02', slot: 'dinner', description: 'Leftover curry', portion: 'large', kcal: null, protein_g: null, source: 'manual' } },
  // 2: meal estimates keep their range and a note
  { since: 2, table: 'meals', row: { date: '2025-04-10', slot: 'lunch', description: 'Salmon poke bowl', portion: 'normal', kcal: 650, protein_g: 38, source: 'estimate', kcal_low: 560, kcal_high: 740, note: 'Rice is most of the range' } },
  // 3: Todoist tasks made for habits
  { since: 3, table: 'habit_tasks', row: { habit_id: 'read', date: '2025-05-01', task_id: '8123456789', state: 'closed' } },
  { since: 3, table: 'habit_tasks', row: { habit_id: 'stretch', date: '2025-05-02', task_id: '8123456790', state: 'open' } },
  { since: 3, table: 'habit_tasks', row: { habit_id: 'read', date: '2025-05-02', task_id: '8123456791', state: 'removed' } },
  // 4: nights from Garmin
  { since: 4, table: 'nights', row: { date: '2025-06-01', minutes: 452, score: 83, hrv_avg: 54.5, hrv_weekly: 52, hrv_status: 'BALANCED', source: 'garmin' } },
  { since: 4, table: 'nights', row: { date: '2025-06-02', minutes: 301, score: null, hrv_avg: null, hrv_weekly: null, hrv_status: null, source: 'garmin' } },
  // 5: when you fell asleep and woke up
  { since: 5, table: 'nights', row: { date: '2025-07-01', minutes: 410, score: 77, hrv_avg: 49, hrv_weekly: 51, hrv_status: 'BALANCED', source: 'garmin', sleep_start: '23:41', sleep_end: '06:31' } }
]

const DRIZZLE_TABLES: SQLiteTable[] = [activities, weights, meals, habitTasks, nights]

/** A database exactly as Arete left it at `version`, with that version's rows in it. */
async function databaseAt(version: number): Promise<Database> {
  const db = new (await sql()).Database()
  for (let v = 0; v < version; v++) db.exec(MIGRATIONS[v])
  db.exec(`PRAGMA user_version = ${version}`)
  for (const { since, table, row } of FIXTURES) {
    if (since > version) continue
    const cols = Object.keys(row)
    db.run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, Object.values(row))
  }
  return db
}

function tables(db: Database): string[] {
  return db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")[0]?.values.map((r) => String(r[0])) ?? []
}

function rows(db: Database, table: string): Row[] {
  const res = db.exec(`SELECT rowid AS _rowid, * FROM ${table} ORDER BY rowid`)[0]
  if (!res) return []
  return res.values.map((vals) => Object.fromEntries(res.columns.map((c, i) => [c, vals[i] as Row[string]])))
}

/** Tables, columns (with types, defaults and NOT NULL) and indexes, comparable between two databases. */
function shape(db: Database) {
  return tables(db).map((t) => ({
    table: t,
    columns: db.exec(`PRAGMA table_info(${t})`)[0].values.map((c) => c.slice(1, 6)),
    indexes: (db.exec(`SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = '${t}' ORDER BY name`)[0]?.values ?? [])
  }))
}

function tmpFile(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'arete-upgrade-')), 'arete.sqlite')
}

async function reopenRaw(file: string): Promise<Database> {
  return new (await sql()).Database(fs.readFileSync(file))
}

const CURRENT = MIGRATIONS.length

test('a brand-new database is at the current schema and matches the tables Arete reads through', async () => {
  const file = tmpFile()
  ;(await Store.open(file, wasm)).close()
  const db = await reopenRaw(file)
  assert.equal(db.exec('PRAGMA user_version')[0].values[0][0], CURRENT)
  // Every column Drizzle reads or writes exists, with the same NOT NULL rule, and the database has no column Drizzle
  // doesn't know. A migration and schema.ts that drift apart fail here, not on someone's machine.
  for (const t of DRIZZLE_TABLES) {
    const cfg = getTableConfig(t)
    const info = db.exec(`PRAGMA table_info(${cfg.name})`)[0].values
    const actual = Object.fromEntries(info.map((c) => [String(c[1]), { notNull: c[3] === 1 || c[5] !== 0 }]))
    const expected = Object.fromEntries(cfg.columns.map((c) => [c.name, { notNull: c.notNull || c.primary }]))
    assert.deepEqual(actual, expected, `columns of ${cfg.name}`)
    const indexes = (db.exec(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = '${cfg.name}' AND sql IS NOT NULL ORDER BY name`)[0]?.values ?? []).map((r) => String(r[0]))
    assert.deepEqual(indexes, cfg.indexes.map((i) => i.config.name).sort(), `indexes of ${cfg.name}`)
  }
  assert.deepEqual(tables(db).filter((t) => t !== 'sqlite_sequence'), DRIZZLE_TABLES.map((t) => getTableConfig(t).name).sort())
})

for (let from = 0; from < CURRENT; from++) {
  test(`upgrading a database from version ${from} to ${CURRENT} keeps every row and ends up like a new one`, async () => {
    const file = tmpFile()
    const old = await databaseAt(from)
    const before = Object.fromEntries(tables(old).map((t) => [t, rows(old, t)]))
    const bytes = Buffer.from(old.export())
    fs.writeFileSync(file, bytes)

    ;(await Store.open(file, wasm)).close()

    const after = await reopenRaw(file)
    assert.equal(after.exec('PRAGMA user_version')[0].values[0][0], CURRENT)
    // Same tables, columns and indexes as a database created by this version.
    const fresh = await databaseAt(CURRENT)
    assert.deepEqual(shape(after), shape(fresh))
    // Every row that was there is still there, unchanged, with the same id; columns added since are empty.
    for (const [t, was] of Object.entries(before)) {
      const now = rows(after, t)
      assert.equal(now.length, was.length, `${t}: row count`)
      now.forEach((r, i) => {
        for (const [col, val] of Object.entries(r)) {
          if (col in was[i]) assert.deepEqual(val, was[i][col], `${t} row ${i} ${col}`)
          else assert.equal(val, null, `${t} row ${i}: new column ${col} starts empty`)
        }
      })
    }
    // The file as it was is kept next to it, byte for byte.
    assert.deepEqual(fs.readFileSync(`${file}.v${from}.bak`), bytes)
  })

  test(`after upgrading from version ${from}, Arete reads the old rows and can write new ones`, async () => {
    const file = tmpFile()
    fs.writeFileSync(file, Buffer.from((await databaseAt(from)).export()))
    const store = await Store.open(file, wasm)
    const repo = new Repo(store)
    const has = (table: string) => FIXTURES.filter((f) => f.since <= from && f.table === table).length
    assert.equal(repo.listActivities('2025-01-01', '2025-12-31').length, has('activities'))
    assert.equal(repo.listWeights('2025-01-01', '2025-12-31').length, has('weights'))
    assert.equal(repo.listMealsRange('2025-01-01', '2025-12-31').length, has('meals'))
    assert.equal(repo.listNights('2025-01-01', '2025-12-31').length, has('nights'))
    if (from >= 1) {
      const push = repo.listActivities('2025-03-04', '2025-03-04')[0]
      assert.equal(push.title, 'Push day')
      assert.deepEqual(push.detail, JSON.parse(FIXTURES[1].row.detail as string))
      assert.equal(repo.listMeals('2025-03-02')[0].description, 'Oats, 2 eggs\nand a "flat white" — café')
      assert.equal(repo.listWeights('2025-03-03', '2025-03-03')[0].fatPct, 18.4)
    }
    if (from >= 3) assert.equal(repo.habitTask('read', '2025-05-01')?.state, 'closed')
    if (from >= 4) assert.equal(repo.listNights('2025-06-01', '2025-06-01')[0].start, null)

    // Everything this version writes works on the upgraded file.
    repo.addActivity({ kind: 'walk', date: '2026-12-01' })
    repo.addWeight({ date: '2026-12-01', kg: 80.2 })
    repo.addMeal({ date: '2026-12-01', slot: 'lunch', description: 'Soup', portion: 'normal', kcal: 400 })
    repo.saveHabitTask('read', '2026-12-01', '9000000001', 'skipped')
    repo.saveNights([{ date: '2026-12-01', minutes: 420, score: 80, hrvAvg: 50, hrvWeekly: 50, hrvStatus: 'BALANCED', start: '23:00', end: '06:00' }])
    store.close()

    const again = new Repo(await Store.open(file, wasm))
    assert.equal(again.listActivities('2026-12-01', '2026-12-01').length, 1)
    assert.equal(again.listWeights('2026-12-01', '2026-12-01')[0].kg, 80.2)
    assert.equal(again.listMeals('2026-12-01')[0].kcal, 400)
    assert.equal(again.habitTask('read', '2026-12-01')?.state, 'skipped')
    assert.equal(again.listNights('2026-12-01', '2026-12-01')[0].end, '06:00')
    assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.bak')), [`arete.sqlite.v${from}.bak`], 'one backup, from the upgrade')
  })
}

test('opening a current database changes nothing and makes no backup', async () => {
  const file = tmpFile()
  const bytes = Buffer.from((await databaseAt(CURRENT)).export())
  fs.writeFileSync(file, bytes)
  ;(await Store.open(file, wasm)).close()
  const db = await reopenRaw(file)
  assert.deepEqual(rows(db, 'nights'), rows(await databaseAt(CURRENT), 'nights'))
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.bak')), [])
})

test('an upgrade that fails part way leaves the file on disk exactly as it was', async () => {
  const file = tmpFile()
  const old = await databaseAt(3)
  // A table already named like the one migration 4 creates makes that step fail.
  old.exec('CREATE TABLE nights (date TEXT)')
  const bytes = Buffer.from(old.export())
  fs.writeFileSync(file, bytes)
  await assert.rejects(Store.open(file, wasm), /already exists/)
  assert.deepEqual(fs.readFileSync(file), bytes)
  // And the old file can still be read at its old version.
  const db = await reopenRaw(file)
  assert.equal(db.exec('PRAGMA user_version')[0].values[0][0], 3)
  assert.equal(rows(db, 'habit_tasks').length, 3)
})

// Users' databases have run these exact steps; editing one would leave theirs different from a new install's with no
// way to tell. A new migration adds a line here (the test prints its fingerprint); an existing line never changes.
const RELEASED = [
  '7617862f7058dedb', // 1 (0.1): activities, weights, meals
  'f007ced2255ea822', // 2 (0.5): meal estimates
  '6ee8ee7f64d85f15', // 3 (0.6): habit tasks
  '89fa6eaec8ebc623', // 4 (0.14): nights from Garmin
  'e15dcec7aaefdc37' // 5 (0.18): bedtime and wake-up
]

test('released migrations are never edited, and every migration has a starting database above', () => {
  const prints = MIGRATIONS.map((m) => crypto.createHash('sha256').update(m.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16))
  RELEASED.forEach((p, i) => assert.equal(prints[i], p, `migration ${i + 1} was edited; add a new migration instead`))
  assert.equal(prints.length, RELEASED.length, `add migration ${RELEASED.length + 1} to RELEASED: '${prints[RELEASED.length]}'`)
  const latest = Math.max(...FIXTURES.map((f) => f.since))
  assert.equal(latest, CURRENT, `add rows to FIXTURES for what migration ${CURRENT} adds, so its upgrade is tested with data`)
})
