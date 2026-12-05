// SQLite through sql.js (WebAssembly), so there is no native module to build.
// The whole database lives in memory and is saved to one file after each change.
import fs from 'node:fs'
import path from 'node:path'
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import { drizzle, type SQLJsDatabase } from 'drizzle-orm/sql-js'
import { MIGRATIONS } from './schema.ts'

export class Store {
  readonly orm: SQLJsDatabase
  private saveTimer: NodeJS.Timeout | null = null
  /** 0.30: while a backup is restored, nothing is saved (Arete restarts on the restored file). */
  private held = false

  private constructor(
    private readonly SQL: SqlJsStatic,
    private readonly raw: Database,
    private readonly file: string
  ) {
    this.orm = drizzle(raw)
  }

  /** wasmFile is the path to sql.js's sql-wasm.wasm. */
  static async open(file: string, wasmFile: string): Promise<Store> {
    const wasm = fs.readFileSync(wasmFile)
    const wasmBinary = wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer
    const SQL = await initSqlJs({ wasmBinary })
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const existing = fs.existsSync(file) ? fs.readFileSync(file) : null
    const raw = existing ? new SQL.Database(existing) : new SQL.Database()
    const store = new Store(SQL, raw, file)
    store.migrate()
    return store
  }

  private migrate(): void {
    const version = Number(this.raw.exec('PRAGMA user_version')[0]?.values[0]?.[0] ?? 0)
    if (version > MIGRATIONS.length) {
      throw new Error(
        `This database was created by a newer version of Arete (schema ${version}). Update Arete to open it.`
      )
    }
    if (version === MIGRATIONS.length) return
    // Keep a copy of the file as it was before upgrading.
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, `${this.file}.v${version}.bak`)
    for (let v = version; v < MIGRATIONS.length; v++) {
      this.raw.exec('BEGIN')
      try {
        this.raw.exec(MIGRATIONS[v])
        this.raw.exec(`PRAGMA user_version = ${v + 1}`)
        this.raw.exec('COMMIT')
      } catch (err) {
        this.raw.exec('ROLLBACK')
        throw err
      }
    }
    this.saveNow()
  }

  /** Call after any write. Saves shortly after, batching bursts of writes. */
  changed(): void {
    if (this.saveTimer || this.held) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.saveNow()
    }, 300)
  }

  /** Write the database to disk via a temporary file, so a crash can't leave a half-written file. */
  saveNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    if (this.held) return
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, Buffer.from(this.raw.export()))
    fs.renameSync(tmp, this.file)
  }

  /** 0.30: stops all saving while a backup is restored, or lets it save again (and saves what changed meanwhile). */
  hold(on: boolean): void {
    if (on) this.saveNow()
    this.held = on
    if (!on) this.saveNow()
  }

  /** 0.30: whether a database file (a backup's) is whole and this Arete can open it: null if so, else the problem. */
  check(data: Uint8Array): string | null {
    return checkDatabase(this.SQL, data)
  }

  close(): void {
    this.saveNow()
    this.raw.close()
  }
}

/** Whether `data` is a whole SQLite database this Arete can open: null if so, else the problem, in plain words. */
export function checkDatabase(SQL: SqlJsStatic, data: Uint8Array): string | null {
  let db: Database | null = null
  try {
    db = new SQL.Database(data)
    const ok = db.exec('PRAGMA integrity_check')[0]?.values[0]?.[0]
    if (ok !== 'ok') return 'The database in that backup is damaged.'
    const version = Number(db.exec('PRAGMA user_version')[0]?.values[0]?.[0] ?? 0)
    if (version > MIGRATIONS.length) return 'That backup was made by a newer Arete. Update Arete first.'
    if (!db.exec("SELECT name FROM sqlite_master WHERE type = 'table'").length) return 'The database in that backup is empty.'
    return null
  } catch {
    return 'The database in that backup can’t be opened.'
  } finally {
    db?.close()
  }
}
