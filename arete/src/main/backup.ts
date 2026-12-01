// 0.30: a nightly copy of your data to a folder you choose (a OneDrive folder works), and a way back from one.
//
// What's copied: arete.sqlite (every workout, meal, weigh-in, night of sleep and habit log) and settings.json without
// its keys (habits, goals, plan, program and the rest). Your API keys are never copied: they're encrypted for this PC
// only, so they'd be no use elsewhere, and a restore keeps the ones you have now. Each copy is a folder in
// "<your folder>/Arete backups", named by when it was made, with a backup.json listing its files and their checksums.
//
// The database lives in memory and is saved whole after each change (db.ts), so the copy is taken right after a save,
// in the same tick: nothing can change between the two. A copy is written under a ".partial-" name and renamed only
// once it's whole, so a half-made copy never looks like a real one.
//
// No Electron here, so it can be tested; the rules for which copies to keep and when one is due are in
// src/shared/backup.ts. Never log the folder: its path usually holds your name.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { backupDue, backupName, backupsToKeep, parseBackupName, type BackupInfo, type BackupState } from '../shared/backup.ts'

export const BACKUP_DIR = 'Arete backups'
const MANIFEST = 'backup.json'
const DB = 'arete.sqlite'
const SETTINGS = 'settings.json'
/** Safety copies made just before a restore, in Arete's own data folder; the newest few are kept. */
export const BEFORE_RESTORE = 'before-restore'
const KEEP_BEFORE_RESTORE = 3

interface Manifest {
  app: 'arete'
  made: string
  files: Record<string, { bytes: number; sha256: string }>
}

const sha256 = (data: Uint8Array) => crypto.createHash('sha256').update(data).digest('hex')
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Whether a folder can take backups: an existing folder, given as a full path, outside Arete's own data folder. */
export function checkBackupFolder(folder: string, dataDir: string): string | null {
  if (!folder || folder.length > 500) return 'Choose a folder.'
  if (!path.isAbsolute(folder)) return 'Give the folder’s full path (like C:\\Users\\you\\OneDrive\\Backups).'
  let st: fs.Stats
  try {
    st = fs.statSync(folder)
  } catch {
    return 'That folder doesn’t exist. Create it first (or check OneDrive has finished setting up).'
  }
  if (!st.isDirectory()) return 'That’s a file, not a folder.'
  const rel = path.relative(path.resolve(dataDir), path.resolve(folder))
  if (!rel || (!rel.startsWith('..') && !path.isAbsolute(rel))) return 'Choose a folder outside Arete’s own data folder.'
  return null
}

/** The settings as they go into a copy: everything but the keys. Null if the file isn't readable settings. */
export function settingsForBackup(text: string): string | null {
  try {
    const s = JSON.parse(text) as unknown
    if (!isObject(s)) return null
    const { secrets: _keys, ...rest } = s
    return JSON.stringify(rest, null, 2)
  } catch {
    return null
  }
}

/** Writes one copy of the database and settings files into `root` (made if needed). */
export function writeBackup(root: string, files: { dbFile: string; settingsFile: string }, at: Date): BackupInfo {
  fs.mkdirSync(root, { recursive: true })
  const name = backupName(at)
  const final = path.join(root, name)
  if (fs.existsSync(final)) throw new Error('A copy was made a moment ago.')
  const tmp = path.join(root, `.partial-${name}`)
  fs.rmSync(tmp, { recursive: true, force: true })
  fs.mkdirSync(tmp)
  try {
    const out: Record<string, Uint8Array> = {}
    if (fs.existsSync(files.dbFile)) out[DB] = fs.readFileSync(files.dbFile)
    if (fs.existsSync(files.settingsFile)) {
      const s = settingsForBackup(fs.readFileSync(files.settingsFile, 'utf8'))
      if (s !== null) out[SETTINGS] = Buffer.from(s, 'utf8')
    }
    if (!Object.keys(out).length) throw new Error('There’s nothing to copy yet.')
    const manifest: Manifest = { app: 'arete', made: at.toISOString(), files: {} }
    for (const [f, data] of Object.entries(out)) {
      fs.writeFileSync(path.join(tmp, f), data)
      manifest.files[f] = { bytes: data.byteLength, sha256: sha256(data) }
    }
    fs.writeFileSync(path.join(tmp, MANIFEST), JSON.stringify(manifest, null, 2) + '\n')
    fs.renameSync(tmp, final)
    return { name, at: +at, bytes: Object.values(manifest.files).reduce((s, f) => s + f.bytes, 0), files: Object.keys(manifest.files) }
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true })
    throw e
  }
}

function readManifest(dir: string): Manifest | null {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8')) as Manifest
    if (m?.app !== 'arete' || !isObject(m.files)) return null
    if (Object.keys(m.files).some((f) => f !== DB && f !== SETTINGS)) return null
    return m
  } catch {
    return null
  }
}

/** The copies in `root`, newest first. Only folders Arete made (a backup name and an Arete backup.json) count. */
export function listBackups(root: string): BackupInfo[] {
  let names: string[] = []
  try {
    names = fs.readdirSync(root)
  } catch {
    return []
  }
  const out: BackupInfo[] = []
  for (const name of names) {
    const at = parseBackupName(name)
    if (!at) continue
    const m = readManifest(path.join(root, name))
    if (!m) continue
    out.push({ name, at: +at, bytes: Object.values(m.files).reduce((s, f) => s + (Number(f.bytes) || 0), 0), files: Object.keys(m.files) })
  }
  return out.sort((a, b) => b.at - a.at)
}

/** Removes the copies the rules don't keep, and leftovers of copies that never finished. Touches nothing else in `root`. */
export function pruneBackups(root: string, keep: (times: number[]) => Set<number> = backupsToKeep, now = Date.now()): string[] {
  const all = listBackups(root)
  const kept = keep(all.map((b) => b.at))
  const removed: string[] = []
  for (const b of all) {
    if (kept.has(b.at)) continue
    fs.rmSync(path.join(root, b.name), { recursive: true, force: true })
    removed.push(b.name)
  }
  try {
    for (const n of fs.readdirSync(root)) {
      if (!n.startsWith('.partial-') || !parseBackupName(n.slice(9))) continue
      const p = path.join(root, n)
      if (now - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { recursive: true, force: true })
    }
  } catch {
    // Nothing to tidy.
  }
  return removed
}

/**
 * Checks a copy is whole before anything is replaced: every file matches its checksum, the settings are readable, and
 * the database opens and passes SQLite's own check (`checkDb`). Returns the problem, or null.
 */
export function verifyBackup(dir: string, checkDb: (data: Uint8Array) => string | null): string | null {
  const m = readManifest(dir)
  if (!m) return 'That isn’t an Arete backup.'
  if (!m.files[DB]) return 'That backup has no database.'
  for (const [f, info] of Object.entries(m.files)) {
    const p = path.join(dir, f)
    if (!fs.existsSync(p)) return `That backup is missing ${f} (if it’s in OneDrive, it may not have downloaded yet).`
    if (sha256(fs.readFileSync(p)) !== info.sha256) return `${f} in that backup has changed since it was made, so it isn’t safe to restore.`
  }
  if (m.files[SETTINGS] && settingsForBackup(fs.readFileSync(path.join(dir, SETTINGS), 'utf8')) === null) {
    return 'The settings in that backup can’t be read.'
  }
  return checkDb(fs.readFileSync(path.join(dir, DB)))
}

export interface BackupDeps {
  dataDir: string
  dbFile: string
  settingsFile: string
  /** Saves the in-memory database to its file now. */
  flush(): void
  /** Stops the database and settings being saved (Arete restarts right after a restore), or lets them save again. */
  hold(on: boolean): void
  /** Opens a database file's bytes: null if it's whole and this Arete can read it, else the problem. */
  checkDb(data: Uint8Array): string | null
  now?: () => Date
  log?: (...parts: unknown[]) => void
}

export function createBackups(deps: BackupDeps) {
  const now = deps.now ?? (() => new Date())
  const log = deps.log ?? (() => undefined)
  const stateFile = path.join(deps.dataDir, 'backup.json')
  const files = { dbFile: deps.dbFile, settingsFile: deps.settingsFile }

  // Kept in its own file, not settings.json: a restore brings back old settings, and it mustn't bring back an old folder.
  function read(): Pick<BackupState, 'folder' | 'lastAt' | 'lastError'> {
    try {
      const s = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as Record<string, unknown>
      return {
        folder: typeof s.folder === 'string' && s.folder ? s.folder : null,
        lastAt: typeof s.lastAt === 'number' && Number.isFinite(s.lastAt) ? s.lastAt : null,
        lastError: typeof s.lastError === 'string' ? s.lastError : null
      }
    } catch {
      return { folder: null, lastAt: null, lastError: null }
    }
  }
  function write(s: Pick<BackupState, 'folder' | 'lastAt' | 'lastError'>): void {
    const tmp = `${stateFile}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2) + '\n')
    fs.renameSync(tmp, stateFile)
  }
  const root = (folder: string | null) => (folder ? path.join(folder, BACKUP_DIR) : null)

  let held = false
  /** Makes a copy now and tidies old ones. Failures are recorded (shown in Settings) and returned, never thrown. */
  function run(): { ok: true; backup: BackupInfo; removed: string[] } | { ok: false; error: string } {
    const s = read()
    const r = root(s.folder)
    if (!r || !s.folder) return { ok: false, error: 'Choose a backup folder first.' }
    if (held) return { ok: false, error: 'Arete is restoring a backup.' }
    try {
      const bad = checkBackupFolder(s.folder, deps.dataDir)
      if (bad) throw new Error(bad)
      deps.flush()
      const backup = writeBackup(r, files, now())
      const removed = pruneBackups(r, backupsToKeep, +now())
      write({ ...read(), lastAt: backup.at, lastError: null })
      log('backup made', `${backup.bytes} bytes`, `${removed.length} old removed`)
      return { ok: true, backup, removed }
    } catch (e) {
      const error = errText(e)
      try {
        write({ ...read(), lastError: error })
      } catch {
        // The data folder itself is failing; nothing more to do.
      }
      log('backup FAILED')
      return { ok: false, error }
    }
  }

  return {
    state(): BackupState {
      const s = read()
      const r = root(s.folder)
      return { ...s, backupDir: r, backups: r ? listBackups(r) : [] }
    },
    setFolder(folder: string | null): void {
      if (folder !== null) {
        const bad = checkBackupFolder(folder, deps.dataDir)
        if (bad) throw new Error(bad)
      }
      write({ folder: folder === null ? null : path.resolve(folder), lastAt: null, lastError: null })
    },
    run,
    /** Makes the nightly copy if one is due. Called every so often; does nothing without a folder. */
    tick() {
      const s = read()
      if (!s.folder || held || !backupDue(s.lastAt, now())) return null
      return run()
    },
    /**
     * Replaces the database and settings with a copy's, keeping the keys you have now. Checks the copy first, saves what's
     * here now to before-restore/ in Arete's data folder, then holds all saving: the caller restarts Arete.
     */
    restore(name: string): { safetyCopy: string } {
      const r = root(read().folder)
      if (!r) throw new Error('Choose a backup folder first.')
      if (!parseBackupName(name) || path.basename(name) !== name) throw new Error('No such backup.')
      const dir = path.join(r, name)
      const bad = verifyBackup(dir, deps.checkDb)
      if (bad) throw new Error(bad)
      const m = readManifest(dir)!

      deps.flush()
      deps.hold(true)
      held = true
      const safetyRoot = path.join(deps.dataDir, BEFORE_RESTORE)
      let safety: BackupInfo
      try {
        safety = writeBackup(safetyRoot, files, now())
        pruneBackups(safetyRoot, (t) => new Set([...t].sort((a, b) => b - a).slice(0, KEEP_BEFORE_RESTORE)))
      } catch (e) {
        // Nothing has been replaced: carry on as before.
        deps.hold(false)
        held = false
        throw new Error(`Couldn’t save a copy of your data as it is now, so nothing was restored (${errText(e)}).`)
      }

      // The keys stay as they are on this PC.
      let keys: unknown
      try {
        keys = (JSON.parse(fs.readFileSync(deps.settingsFile, 'utf8')) as Record<string, unknown>).secrets
      } catch {
        keys = undefined
      }
      if (m.files[SETTINGS]) {
        const restored = JSON.parse(fs.readFileSync(path.join(dir, SETTINGS), 'utf8')) as Record<string, unknown>
        const tmp = `${deps.settingsFile}.restoring`
        fs.writeFileSync(tmp, JSON.stringify(keys === undefined ? restored : { ...restored, secrets: keys }, null, 2))
        fs.renameSync(tmp, deps.settingsFile)
      }
      fs.copyFileSync(path.join(dir, DB), `${deps.dbFile}.restoring`)
      fs.renameSync(`${deps.dbFile}.restoring`, deps.dbFile)
      log('backup restored', new Date(m.made).toISOString())
      return { safetyCopy: path.join(safetyRoot, safety.name) }
    }
  }
}
export type Backups = ReturnType<typeof createBackups>
