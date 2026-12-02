# Mutation testing

`npm run mutate` runs [Stryker](https://stryker-mutator.io/) on `src/domain`. Stryker makes one small change to the
code at a time (a "mutant"): `<` becomes `<=`, `&&` becomes `||`, a condition becomes `true`, a line disappears. It
then runs the tests against each one. A mutant is **caught** when a test fails, and it **survives** when every test
still passes. A survivor is a change to a rule that no test notices. A mutant that no test even runs is
**not reached**.

The **score** is caught ÷ (caught + survived + not reached). It is a stricter measure than coverage: a line counts only
if a test checks what it does, not merely runs it.

## Running it

- `npm run mutate` runs everything: about 10,000 mutants, about 13 minutes on 4 cores.
- `npm run mutate -- --mutate src/domain/week.ts` runs one file in a minute or two. Use this after changing a rule.
- The report is written to `reports/mutation/index.html`: open it to see each survivor in place. The JSON next to it
  feeds `node scripts/mutation-summary.mjs reports/mutation/mutation.json --functions --survivors`, which prints the
  tables below and lists every survivor.
- CI runs the full set every Monday and on demand (Actions → Mutation → Run workflow, optionally with one file). The
  scores go in the run's summary and the HTML report is attached as an artifact. No score fails a run yet.
- `src/domain/bridgeContract.ts` is left out because it is Arete's file, and it is mutation-tested there.

## Reading the scores

Not every survivor needs a test. The low scores come from three kinds of code:

- **Rules that decide something:** what goes on which day, what moves, and what Todoist is sent. These are the
  survivors worth killing, and they are where the tests below went.
- **Tables and words:** `TEMPLATES`, `CONTEXTS`, the command words in `commands.ts`, and message text. Changing a
  string or emptying a list "survives" because no test asserts the exact words. That's usually fine.
- **Drawing:** `sky.ts` and parts of `layout.ts` shape the living sky and the day view. They are checked by
  eye and by `check:app`, not by unit tests.

The proved functions (`subtractBusy`, `fitsIn`, `carve`, `nextDate`, `spreadOver`, `overload`) already score 85–100%:
the Lean vectors and the properties pin them down. What survives in them is mostly rounding at the edges, such as
`>= 15` against `> 15` for a sliver of free time.

## Baseline (December 2026, Praxis 5.16)

Overall: **55.4% → 62.4%** of about 10,000 mutants, after the tests added with this setup.

| File | Before | After | What the new tests pin down |
|---|---:|---:|---|
| `week.ts` | 23% | 77% | `draftWeek` (it had no tests at all) and `dayCapacity`: fixed and locked tasks, overdue and stale, milestone steps, quiet areas, Someday suggestions, the 60% rule, deep limits, and the order when room runs out |
| `progress.ts` | 7% | 76% | What the planner learns: duration factors, the Deep-work hour, adaptive fill, the never-miss-twice streak, history trimming |
| `planner.ts` | 64% | 78% | `candidates` (milestone steps, the tray, resting projects) and `buildPlan`'s ranking, slips, energy modes and seed |
| `load.ts` | 72% | 86% | The day limit: what may move, in what order, and when it stops |

Weakest still (most missed mutants), for the next round of tests:

| Function | Score | Survived | Not reached | Note |
|---|---:|---:|---:|---|
| `nudges.ts` `dueNudges` | 33% | 148 | 44 | Which nudges show when: worth tests |
| `commands.ts` `parseCommand` | 54% | 110 | 12 | Quick-add phrasing: worth tests |
| `areas.ts` `computeArea` | 18% | 68 | 48 | Area stats (feeds the weekly draft's quiet areas) |
| `record.ts` `insights` | 23% | 67 | 30 | The record's insight lines |
| `collisions.ts` `rhythmOf` | 47% | 62 | 10 | Reading Todoist repeat rules (decides what stays put) |
| `arete.ts` `parseAreteToday` | 59% | 59 | 12 | Reading Arete's bridge file (has a contract test; field-level checks missing) |
| `sky.ts` `layoutSky`, `mergeSky` | 0–24% | 79 | 346 | Drawing: leave to `check:app` |
