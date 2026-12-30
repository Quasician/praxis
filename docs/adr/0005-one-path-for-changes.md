# 5. Changes to Todoist go through one path that remembers them

Date: 2026-12-30. Status: accepted, being done in stages (stage 1: dates and times).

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
- Next: finishing, adding, editing and the backlog clean-up, with the waiting list moving to the server; then Arete's
  engine; then the relay takes only reads, and a list of recent changes can offer Undo on each.
