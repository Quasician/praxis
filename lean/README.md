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

- `Praxis/Spread.lean`: spreading tasks over the week (`spreadOver` in `src/domain/week.ts`, the placing part of
  `fitTasks` and `spreadTasks`, which move real Todoist tasks). Proved: every task ends up on exactly one day or
  homeless, once (nothing lost or doubled); every task goes to one of the days given; the earliest day that stays at
  most 80% full wins when there is one; without `force`, no day ends over its capacity or its deep-task limit because
  of what was spread onto it, and a task is homeless only when no day has room for it, even at the end; with `force`
  nothing is homeless, and a task goes to a day without room only when no day has room.
- `Praxis/Limit.lean`: the day limit (`overload` in `src/domain/load.ts`). Proved: nothing is said with the limit off
  or at or under it, and something always is over it; the tasks offered to move are the start of the movable ones
  ranked lowest priority first and longest first, so never a repeating task, a p1, one due by a deadline today or one
  whose time has come, and none twice; after moving them the day fits unless moving everything movable wouldn't do
  it; and no more is moved than needed (without the last one the day would still be over).
- `Praxis/CatchUp.lean`: catching up after falling behind (`nextTurn`, `catchUpPlan` and `catchUpMoves` in
  `src/domain/catchup.ts`). Proved: a missed repeat's next turn is today or later, after the day it was due, and never a
  time already gone today; it falls on the repeat's own rhythm, so catching up adds no turn it wouldn't have had (no
  session doubled up); it's the first such day, at most the repeat's own gap away (`n` days, or a week for set weekdays);
  and a missed repeat that comes round often always has one (unless missed for over a year). Every task left on a past
  day goes exactly one way (waits, today or spread) and nothing else is touched; only rare repeats and dated ones stay
  on today. Catching up as a whole: nothing left behind is lost (each task moves, or a one-off with no room anywhere
  waits for you), no task moves twice (so the one undo puts each back), a one-off lands on one of the days after today
  and never today, and spreading them fills no day past its room (`Spread`).

What the models leave out, and what covers it instead:

- `buildPlan` has several ways to choose a place (time windows, peak hours, keeping room for windows still waiting, a
  seam between contexts). The proofs hold for any choice that starts inside a current free piece with room for the
  task, which each of those ways does; the vectors check the plain case (earliest place) exactly, and a fast-check
  property in `tests/properties.test.ts` checks the real `buildPlan`, every way included, on random days.
- Which tasks are candidates, their ranking, and the energy rules are outside the model. (On a low-energy day, Deep
  work without a tiny version is set aside before placing and listed with the unplaced tasks; the fast-check property
  checks that no candidate goes missing.)
- How a day's room for spreading is worked out (`dayCapacity`, the tasks already on it, which are deep) is outside
  `Spread`: it takes the numbers as given. `dayCapacity` adds up `subtractBusy`'s free time, which is proved above.
  Which tasks a caller hands to spreading is the caller's choice: the slammed-day spread leaves timed tasks out and
  asks about them, and finished tasks are never in the list Todoist returns.
- Which tasks stay on the day for the limit (repeating, a deadline today, a time already past) comes from dates;
  `Limit` takes it as a yes or no, and the vectors try each reason on every example.
- Catching up's model works in day numbers (weekday = day mod 7) and minutes on the clock. Which repeat phrases Praxis
  reads (`rhythmOf`), which tasks are training, and which are dated on purpose (a bill) come from text and are tests'
  job; the vectors run around both clock changes, which is how they found that a turn's time was counted from midnight
  (an hour off on those days; now read on the clock).
- Minutes are whole numbers from 0. Calendar dates, time zones and clock changes are `addDays`'s job, covered by
  fast-check properties and by the vectors running on clock-change weeks in Los Angeles time.

## Arete's rules

The same project holds small models of two of Arete's core rules (library `Arete`, examples printed by
`lake exe arete-vectors`, checked by `arete/tests/lean-vectors.test.ts`):

- `Arete/Strength.lean`: habit strength (`habitStatus` in `arete/src/shared/habits.ts`). Proved: strength stays under
  100% forever; a kept day never lowers it; a miss never raises it; a miss dips it rather than resetting it (at
  least 82% is kept, and the first miss costs only 3%); repetitions count exactly the kept days; the miss streak
  resets on a kept day.
- `Arete/Progression.lean`: double progression (`progressExercise` in `arete/src/shared/progression.ts`). Proved:
  every target is inside the rep range; the weight never drops to nothing; it goes heavier only when every set
  reached the top, and then by exactly one step; it goes lighter than what you lifted only when you were well short
  of the range; a weight under plan is left alone unless you tried it after Arete set it, or you topped the range
  anyway; holds add five seconds.

## Changing a rule

Change the TypeScript and the Lean model together, then:

```bash
cd lean
lake build                                    # checks every proof
lake exe vectors > ../tests/lean-vectors.json # new worked examples
lake exe arete-vectors > ../arete/tests/lean-vectors.json   # Arete's, for a change to one of its rules
cd .. && npm test                             # (and `cd arete && npm test` for Arete's)
```

CI runs the same and fails if a proof breaks or either `lean-vectors.json` is out of date. Lean's version is pinned
in `lean-toolchain` (no Mathlib, only Lean's own library, so a build takes seconds); install it with
[elan](https://github.com/leanprover/elan).
