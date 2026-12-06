# Arete

Arete measures what daily practice adds up to: training, food, sleep, weight and habits. In Aristotle's ethics,
*arete* (excellence) isn't inborn. It's built through repeated action, *praxis*. Praxis plans and runs the day; Arete
measures what those days are building.

Arete is part of Praxis. It has no app, installer or updater of its own any more: its engine runs inside Praxis's
server, its screens are the sections of Praxis's Progress, and its data lives in Praxis's data folder. What it does
for you is described in [Praxis's README](../README.md#arete-inside-praxis); how it changed over time is in
[CHANGELOG.md](../CHANGELOG.md) (Praxis 6.0 and later) and in the archived
[Quasician/arete](https://github.com/Quasician/arete) (before).

## This folder

```
src/main/       The engine: database, settings and keys, syncs (Hevy, Concept2, Garmin, Withings, Todoist habits),
                and every operation the screens can ask for (ops.ts), hosted by ../server/arete.ts
src/main/sync/  Hevy and Concept2 importers, and mapping for Garmin activities
src/shared/     Pure rules and types, used by the engine, the screens and Praxis
tests/          Tests (node --test), run by the repo root's `npm test`
docs/           Mutation testing notes
```

Its screens are Praxis code now, in `../src/components/progress/arete/`. Its Lean proofs are in the repo's one Lean project, `../lean/Arete/`. Commands and rules for working here are in
`CLAUDE.md`; everything runs from the repo root.
