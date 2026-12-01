# 3. Nightly backups to a folder you choose, restored only on purpose

Status: proposed (5.14)

## Context

Since 5.13 everything Praxis knows about you is in two files in its data folder: `praxis.config.json` and
`praxis.history.sqlite`. A failed disk, a bad update or a mistaken bulk edit would lose years of records, and there was no
copy anywhere.

## Decision

- **Copy both files every night** (the first time Praxis is running after 3 AM, `backupDue` in `src/domain/backup.ts`) into
  `<folder you choose>/Praxis backups/<YYYY-MM-DD HH.MM.SS>/`, with a `backup.json` listing each file's size and SHA-256.
- **The database is copied with `VACUUM INTO`** from a separate read-only connection: one consistent snapshot even while
  Praxis writes, as a single file with no `-wal`, which is what a sync client like OneDrive should see. A copy is written
  under `.partial-<name>` and renamed when whole.
- **Not copied: `.env`** (Todoist token, Claude key). Cloud folders are the likely target; secrets stay on the computer, and a
  restore keeps the current ones.
- **Kept:** the newest copy in each of the last 7 days, 4 weeks and 6 months that have one (`backupsToKeep`). Counted over
  the copies that exist, not back from today, so a computer that was off for a month doesn't lose its older copies. Only
  folders with a backup name *and* a Praxis manifest are ever removed.
- **The backup setting lives in `praxis.backup.json`, not the settings file**, so restoring old settings doesn't bring back
  an old folder, and windows' settings patches never race with the nightly job.
- **Restore is hard to do by accident:** the copy is verified (checksums, readable settings, `PRAGMA integrity_check`), the
  word `restore` must be typed (checked by the server too), the current files are first copied to `before-restore/` (the
  newest 3 kept), and the store is held (no writes, database closed) until the desktop app restarts. Restarting, rather
  than reloading, is what keeps an open window from saving its older view of the history over the restored one.

## Consequences

- Copies in a cloud folder hold your history in that cloud; the Settings page says what's copied and where.
- Arete does the same for its own data (its `src/shared/backup.ts` has the same rules); the two can share one folder, each
  in its own subfolder.
