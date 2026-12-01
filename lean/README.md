# Proofs

Small models of Praxis's scheduling core, written in [Lean](https://lean-lang.org) so that their properties are
proved rather than tested. The app itself stays TypeScript. `tests/lean-vectors.test.ts` checks that the TypeScript
gives the same answers as these models on a few thousand worked examples, so the models can't quietly drift from the
code they describe. The same pattern as Arete's `lean/`.

- `Praxis/Free.lean`: free time (`subtractBusy` in `src/domain/planner.ts`). Proved: free time never overlaps a busy
  block; it stays inside the planning window; each piece starts on a 5-minute mark and is at least 15 minutes long;
  the pieces come in order without overlapping each other.
- `Praxis/Place.lean`: the auto-planner placing tasks (`fitsIn`, `carve` and the placing loop of `buildPlan`).
  Proved: every place `fitsIn` offers is inside a free piece (and the allowed ranges) with room for the whole task;
  for **any** way of choosing a place that stays inside the free time, no two planned tasks overlap, none lands on a
  busy block, each stays inside the window; every task ends up planned or unplaced, exactly once; the planned time
  never goes over the budget.
- `Praxis/Reschedule.lean`: quick reschedule (`nextDate` in `src/domain/triage.ts`). Proved for every weekday:
  "This weekend" is a Saturday or Sunday at most 6 days away (Saturday on a weekday, tomorrow on Saturday, today on
  Sunday); "Next week" is a Monday 1 to 7 days away; "Tomorrow" is the next day.

What the models leave out, and what covers it instead:

- `buildPlan` has several ways to choose a place (time windows, peak hours, keeping room for windows still waiting, a
  seam between contexts). The proofs hold for any choice that starts inside a current free piece with room for the
  task, which each of those ways does; the vectors check the plain case (earliest place) exactly, and a fast-check
  property in `tests/properties.test.ts` checks the real `buildPlan`, every way included, on random days.
- Which tasks are candidates, their ranking, and the energy rules are outside the model. (On a low-energy day, Deep
  work without a tiny version is set aside before placing and listed with the unplaced tasks; the fast-check property
  checks that no candidate goes missing.)
- Minutes are whole numbers from 0. Calendar dates, time zones and clock changes are `addDays`'s job, covered by
  fast-check properties and by the vectors running on clock-change weeks in Los Angeles time.

## Changing a rule

Change the TypeScript and the Lean model together, then:

```bash
cd lean
lake build                                    # checks every proof
lake exe vectors > ../tests/lean-vectors.json # new worked examples
cd .. && npm test
```

CI runs the same and fails if a proof breaks or `tests/lean-vectors.json` is out of date. Lean's version is pinned
in `lean-toolchain` (no Mathlib, only Lean's own library, so a build takes seconds); install it with
[elan](https://github.com/leanprover/elan).
