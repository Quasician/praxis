# Mutation testing

`npm run mutate:arete` (from the repo root) runs [Stryker](https://stryker-mutator.io/) on `src/shared`. Stryker makes one small change to the
code at a time (a "mutant"): `<` becomes `<=`, `&&` becomes `||`, a condition becomes `true`, a line disappears. It
then runs the tests against each one. A mutant is **caught** when a test fails, and it **survives** when every test
still passes. A survivor is a change to a rule that no test notices. A mutant that no test even runs is
**not reached**.

The **score** is caught ÷ (caught + survived + not reached). It is a stricter measure than coverage: a line counts only
if a test checks what it does, not merely runs it.

## Running it

- `npm run mutate:arete` runs everything: about 7,300 mutants, about 37 minutes on 4 cores. Each test file starts Node with
  type stripping, which is what makes it slower than Praxis.
- `npm run mutate:arete -- --mutate src/shared/habits.ts` runs one file in a few minutes. Use this after changing a rule.
- The report is written to `reports/mutation/index.html`: open it to see each survivor in place. The JSON next to it
  feeds `node scripts/mutation-summary.mjs reports/mutation/mutation.json --functions --survivors`, which prints the
  tables below and lists every survivor.
- CI runs the full set every Monday and on demand (Actions → Mutation → Run workflow, optionally with one file). The
  scores go in the run's summary and the HTML report is attached as an artifact. No score fails a run yet.
- `src/shared/types.ts` is left out because it holds types only.

## Reading the scores

Not every survivor needs a test. The low scores come from three kinds of code:

- **Rules that decide something:** habit status, progression, and the changes sent to Todoist. These are the
  survivors worth killing.
- **Tables, examples and words:** `SUGGESTED` goals, `KIND_WORDS`, `exampleAreteToday` in the contract, and summary
  text. Changing a string or emptying a list "survives" because no test asserts the exact words. That's usually fine.
- **Not wired to tests yet:** `sun.ts` and `energy.ts`'s `balanceSeries` aren't reached by any test.

The proved parts of `habitStatus` (strength, repetitions, the miss streak) are pinned by the Lean vectors. What survived
was everything around them; see below.

## Baseline (December 2026, Arete 0.31)

Overall: **66.1% → 66.7%** of about 7,300 mutants, after the tests added with this setup.

| Function | Before | After | What the new tests pin down |
|---|---:|---:|---|
| `habits.ts` `habitStatus` | 68% | 90% | The fields around the proved core: kept counts over 14 and 28 days, the 28-day calendar, the next planned day, `formedOn`, `needsAttention` after two misses, stage boundaries, `lastDone`, which activities count |
| `readingEdit.ts` `planChanges` | 66% | 68% | Same-round updates, refusing gone and finished books, a book listed as both open and done, summaries |

Weakest still (most missed mutants), for the next round of tests:

| Function | Score | Survived | Not reached | Note |
|---|---:|---:|---:|---|
| `habits.ts` `validHabit` | 46% | 120 | 34 | Which habit edits are refused: worth tests (or a fast-check property) |
| `wins.ts` `findWins` | 32% | 96 | 28 | Which wins the week shows |
| `goals.ts` `validGoal`, `goalProgress` | 36%, 63% | 103 | 62 | Goal checks and progress |
| `readingEdit.ts` `planChanges` | 68% | 78 | 19 | Round moves and dates: still the most survivors among the Todoist writers |
| `todoistHabits.ts` `mergeTodoistHabits` | 62% | 81 | 16 | Turning @habit tasks into habits: writes back to Todoist, worth tests |
| `habits.ts` `queueAdvice` | 44% | 55 | 28 | The "Up next" queue's advice |
| `progression.ts` `progressExercise` | 79% | 34 | 0 | Proved in Lean for one loaded weight; the survivors sit outside the model: ramped sets moved by the same shift, lifts with no weight, the 0.05 kg tolerance, and the set filter |
| `review.ts` `weeklyReview` | 42% | 57 | 8 | The weekly review's numbers |
