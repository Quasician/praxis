# 5. Changes to Todoist go through one path that remembers them

Date: 2026-12-30. Status: accepted, being done in stages (1: dates and times, 2: finishing, adding, editing, bulk changes and the waiting list).

## Context

The window built its own Todoist commands in about a dozen places. Each wrote its own undo or had none: accepting a week
or a day's plan couldn't be taken back, and undoing Someday lost a task's repeat. An undo also put the old date back
without looking, over a change made on the phone meanwhile. Arete's engine closes habit tasks on a path of its own.

## Decision

The window asks the server for a change (`POST /api/changes`: an id, what it is for, and the new values). The server
(`server/changes.ts`) does one change at a time: it reads the tasks from Todoist, logs what they were and what they will be
in `praxis.history.sqlite` (table `changes`, kept 30 days), then sends it. `POST /api/changes/undo` reads the tasks again
and puts back only those still as the change left them; the rest are named. The rules are pure, in `src/domain/changes.ts`.

The window makes the id, so it can write the change into a day's note before sending it, and a change kept while Todoist
was down is the same change when it is sent later.

## Consequences

- Every change costs one more read from Todoist. The window shows it at once, so only the confirmation comes later.
- The log holds task names. It stays in the data folder and its backups, and is in no log or diagnostics.
- A change that waits for Todoist is in the same database (table `waiting`), so it outlives a restart. The window sends the
  version of each task it knew; one that is newer in Todoist by the time the change goes wins.
- Each command's id is made from the change's id, so one sent again after a lost answer is done once. The exception is a
  line of text Todoist reads itself (quick add), which has no id: a lost answer there can add it twice.
- Undoing something added deletes it in Todoist, and only if nobody has touched it since. Nothing else here deletes.
- Undoing a finished repeat puts its date back; Todoist keeps that turn in its completed history.
- Next: Arete's engine closes habit tasks this way too; then a list of recent changes can offer Undo on each. The window
  itself writes nothing to Todoist any more but a comment.
