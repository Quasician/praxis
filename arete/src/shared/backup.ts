// 0.30: nightly copies of your data to a folder you choose. Pure rules (names, which copies to keep, when one is due);
// src/main/backup.ts does the copying. Praxis has the same rules in its src/domain/backup.ts.

/** Each copy is a folder named by when it was made, in local time, so it sorts and reads well in Explorer. */
const NAME = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})\.(\d{2})\.(\d{2})$/
const pad = (n: number) => String(n).padStart(2, '0')

export function backupName(at: Date): string {
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}.${pad(at.getMinutes())}.${pad(at.getSeconds())}`
}

/** When a copy was made, from its folder's name; null for anything that isn't one of ours. */
export function parseBackupName(name: string): Date | null {
  const m = NAME.exec(name)
  if (!m) return null
  const [y = NaN, mo = NaN, d = NaN, h = NaN, mi = NaN, s = NaN] = m.slice(1).map(Number)
  const at = new Date(y, mo - 1, d, h, mi, s)
  return at.getFullYear() === y && at.getMonth() === mo - 1 && at.getDate() === d && at.getHours() === h ? at : null
}

/** How many copies to keep: the newest of each of the last 7 days that have one, of the last 4 weeks, of the last 6 months. */
export const KEEP = { days: 7, weeks: 4, months: 6 } as const
export const MAX_KEPT = KEEP.days + KEEP.weeks + KEEP.months

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
const weekKey = (d: Date) => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)))
const monthKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`

/**
 * Which copies to keep (by when they were made): the newest in each of the most recent days, weeks and months that have
 * any. Counted over the copies there are, not back from today, so a PC that was off for a month still keeps its older
 * copies. The newest copy is always kept; keeping again changes nothing.
 */
export function backupsToKeep(times: number[], keep: { days: number; weeks: number; months: number } = KEEP): Set<number> {
  const newestFirst = [...new Set(times)].sort((a, b) => b - a)
  const out = new Set<number>()
  const rules: [(d: Date) => string, number][] = [
    [dayKey, keep.days],
    [weekKey, keep.weeks],
    [monthKey, keep.months]
  ]
  for (const [key, n] of rules) {
    const seen = new Set<string>()
    for (const t of newestFirst) {
      const k = key(new Date(t))
      if (seen.has(k)) continue
      if (seen.size >= n) break
      seen.add(k)
      out.add(t)
    }
  }
  return out
}

/** The hour the nightly copy is made, if the PC is on; otherwise it's made as soon as Arete next runs. */
export const BACKUP_HOUR = 3

/** Whether a copy is due: none yet, or the last one was made before the most recent 3 AM. */
export function backupDue(lastAt: number | null, now: Date, hour = BACKUP_HOUR): boolean {
  if (lastAt === null || !Number.isFinite(lastAt)) return true
  const cut = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour)
  if (cut > now) cut.setDate(cut.getDate() - 1)
  return lastAt < +cut
}

/** What restoring needs typed, so it can't happen with one stray click. */
export const RESTORE_WORD = 'restore'

export interface BackupInfo {
  name: string
  /** When it was made (ms). */
  at: number
  bytes: number
  files: string[]
  /** 0.33: which computer made it (a random id), what kind, and with which Arete. Missing on older copies. */
  machine?: string
  kind?: 'windows' | 'mac' | 'other'
  version?: string
}

export interface BackupState {
  folder: string | null
  lastAt: number | null
  lastError: string | null
  /** Where the copies go: "<folder>/Arete backups". */
  backupDir: string | null
  /** Newest first. */
  backups: BackupInfo[]
  /** 0.33: what kind of computer this is, and a copy your other computer made after this one's data last changed hands. */
  here: 'windows' | 'mac' | 'other'
  newerCopy: BackupInfo | null
}
