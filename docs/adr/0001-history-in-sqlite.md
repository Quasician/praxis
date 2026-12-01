# 1. History, reviews and letters live in SQLite, not the settings file

Status: accepted (5.13)

## Context

`praxis.config.json` held your settings and also every day's record (`history`), every weekly review (`reviews`) and every
Sunday letter (`letters`). Those grow by a little every day, without end. The file had reached the point where the save limit
was raised from 1 MB to 20 MB (5.1.1), and every change, however small, rewrote the whole file.

## Decision

`history`, `reviews` and `letters` move into `praxis.history.sqlite`, next to the settings file, one row per entry
(`entries(map, key, value)`, the value as JSON). The store (`server/store.ts`) splits them out on save and joins them back on
read, so the rest of Praxis (the window, the wallpaper, the focus guard) still sees one settings object and didn't change.
A save writes only the rows whose JSON changed, in one transaction, then the now small settings file.

SQLite comes from Node itself (`node:sqlite`, Electron 45 ships Node 24). Arete uses sql.js, which keeps the database in
memory and rewrites the whole file on each save; that's the very cost this change removes, so Praxis doesn't follow it here.
No native module is needed either way.

The move happens whenever the settings file still holds any of the three (the first start after updating, or after going
back to an older Praxis and forward again): the file is copied to `praxis.config.before-history-db-<time>.json` first, the
entries go into the database (the file's win over the database's), and only then are they taken out of the file. A crash at
any point leaves either the old file or both copies, and the next start finishes the move.

If SQLite isn't there (`npm run serve` on Node before 22.13) or the database can't be opened, everything stays in the
settings file, as before. Praxis never deletes or replaces the database file.

## Consequences

- Going back to a Praxis before 5.13 shows no history (it's in the database, which it doesn't know). Its own saves go into
  the settings file and are moved in on the next update; nothing is lost.
- The database's schema changes add only (new tables or columns), so an older Praxis can still read a newer file.
- A window's save still sends whole maps over the local connection (`/api/config/patch` sets `history` as one part); only the
  disk write got smaller. Sending single days is a possible next step.
