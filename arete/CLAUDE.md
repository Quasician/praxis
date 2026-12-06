# Arete: notes for Claude

Arete measures training, food, sleep, weight and habits. **It is part of Praxis now** (6.x): it has no window, installer
or updater of its own any more (deleted in step 9 of the merge, Dec 2026). What is here is its engine (`src/main`,
hosted by Praxis's server through `../server/arete.ts`), its pure rules (`src/shared`), its screens (`src/renderer`,
shown in Praxis's Progress tab), tests and Lean proofs. The README describes its features; Praxis's README is the
user-facing description now. See `../docs/adr/0004-arete-in-this-repo.md`. Run every command below from `arete/`. CI,
Dependabot and the weekly mutation run are the Praxis repo's workflows (`../.github/`).

## Commands

Node 22. In a Linux container, install with `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci` (CI does the same).

```bash
npm test           # node --test on tests/*.test.ts (no framework, node:assert/strict), ~4s
npm run typecheck  # tsc for the engine and tests (tsconfig.node.json), screens (tsconfig.web.json), then src/shared strictly
npm run lint       # eslint: src/shared imports no I/O, no unawaited promises, no `any`
npm run verify     # everything CI runs for this folder, in order, plus the Lean proofs when `lake` is installed
npm run mutate     # Stryker mutation testing on src/shared; `-- --mutate src/shared/habits.ts` for one file
```

Mutation testing is not part of `verify` or the push checks: it runs weekly in CI (`.github/workflows/mutation.yml`) and
by hand. When you add or change a rule in `src/shared`, run it on that file and look at the survivors; a surviving mutant
is a change to the rule no test notices. `docs/mutation-testing.md` has the baseline and how to read the report.

**Run `npm run verify` before pushing;** it stops at the first failure (`npm run verify -- --quick` runs only lint,
tests, typecheck and the audit). CI fails when a dependency the app ships has a high or critical `npm audit` advisory;
advisories in build tooling only warn. Dependabot (`.github/dependabot.yml`) opens grouped update PRs weekly.
Workflows default to read-only permissions and pin third-party actions to commit SHAs: keep both when you add a
workflow or step.

The screens are checked in the real app by Praxis's release checks (`../scripts/app-check/combined.mjs`): run those
after a change to a screen.

Run one test file: `node --test --experimental-transform-types --no-warnings tests/habits.test.ts`.

## Layout

- `src/shared/` — **pure logic, no Electron, no I/O.** Habit strength and stages (`habits.ts`), double progression
  (`progression.ts`), goals, sleep stats, reading plan, bridge file format, week summary, dates (`logic.ts`), types.
  Almost all tests target this folder. New rules go here as pure functions so they can be tested.
- `src/main/` — **the engine**, plain Node: database (`db.ts`, `schema.ts`, `repo.ts`), settings and encrypted keys
  (`settings.ts`), syncs (`sync/`, `importers/`, `todoist.ts`, `garmin.ts`, `withings.ts`, `habitSync.ts`, `engine.ts`),
  Arete's side of the day (`today.ts`: `dayView`, `weekReview`, `trainingHistory`), habit ticks Praxis tells it
  (`ticks.ts`), the Obsidian vault (`vault.ts`), logging, and every operation the screens can ask for, in one table
  (`ops.ts`). What it needs from Praxis (the data folder, the key vault, Praxis's Todoist token and vault folder,
  opening a link, telling the window something changed) is the `Host` in `host.ts`. Calls go one way: no engine file
  imports Praxis's code. `tests/engine.test.ts` fails when an engine file imports Electron or anything outside
  `arete/`, and runs the operations in plain Node. A new call needs its type in `AreteApi` (`src/shared/types.ts`), its
  argument schema in `src/shared/ipcArgs.ts`, an `op('name', …)` in `ops.ts` (type-checked against `AreteApi`) and its
  kind in `OP_KINDS` (`'read'` only if it changes nothing anywhere). Praxis serves the table at
  `POST /api/arete/op/<name>`, and its `window.arete` for the screens (`../src/components/progress/areteWindow.ts`)
  forwards any operation there. `SHELL_CHANNELS` are calls only Arete's old window answered; the screens still type them.
- `src/renderer/src/` — the screens Praxis's Progress tab shows: one page per section in `pages/`, shared pieces in
  `components/`, state in `store.ts` (zustand) and data via `@tanstack/react-query` in `api.ts`. Styles are one file,
  `styles.css`, nested under `.arete-scope` when Praxis builds. `env.d.ts` types `window.arete`.
- `tests/` — one `*.test.ts` per shared module, importing source with `.ts` extensions.
  `tests/properties.test.ts` holds fast-check property tests for the core rules (habit strength, one workout
  counts once, double progression): when you change one of those rules, keep its properties true or update them.
- `lean/` — Lean proofs about models of habit strength and double progression (see `lean/README.md`);
  `tests/lean-vectors.test.ts` checks the TypeScript against thousands of worked examples the models print
  (`tests/lean-vectors.json`). CI's `proofs` job rebuilds the proofs and fails if that file is out of date.

## Rules that matter

- **Privacy.** Nothing personal ever goes in the repo, logs, bridge files or diagnostics: no keys, tokens, meal
  descriptions, weights, notes or names. `log.ts` says what may be recorded; keep to it. Keys are stored only through
  the host's key vault in `settings.ts` (Praxis's `safeStorage`) and never reach the screens; with no vault a key is
  refused, never saved in the clear.
- **Database migrations are append-only.** Add a new string to the end of `MIGRATIONS` in `src/main/schema.ts`;
  never edit or reorder an existing one. `PRAGMA user_version` tracks which ran, and users' databases depend on it.
- **The Praxis bridge is a contract with another app.** `src/shared/bridgeContract.ts` defines both files' fields
  once (a schema, its types and a full example of each file); `src/shared/bridge.ts` builds and reads them. Change a
  field in the contract first: `tests/bridgeContract.test.ts` fails when what Arete writes has a field the contract
  doesn't, or when the reader drops a field of Praxis's file. Add fields rather than renaming or removing them, keep
  reads tolerant of missing fields, and never edit Praxis's copy (`../src/domain/bridgeContract.ts`) by hand: run
  `npm run bridge:sync` at the repo's root in the same pull request (its `bridge:check` fails until the copy matches).
- **One writer at a time.** An installed Arete 0.34 or later (released from Quasician/arete) steps aside once Praxis
  claims its writes (`<Praxis data>/bridge/praxis-claim.json`, written at every start); the pure rules are `src/shared/owner.ts`, Praxis's side
  is `../server/areteOwner.ts`. The engine stops its syncs whenever its host says `quiet()`.
- **The pure logic is type-checked more strictly.** `tsconfig.strict.json` adds `noUncheckedIndexedAccess` and
  `exactOptionalPropertyTypes` for `src/shared`. An index, a regex group or `xs[0]` may be undefined there: handle it
  (`?.`, `??`, destructuring with a default, an early return) rather than writing `!`. A field built from something
  that may be undefined is spread in only when it's there (`...(x ? { x } : {})`) or typed `?: T | undefined`. Other
  folders join by widening `include`.
- **Lint is the layout rules, checked.** `eslint.config.mjs` stops `src/shared` importing Node, Electron, React,
  the database or `src/main`/`src/renderer`, and fails on unawaited promises, promises passed where nothing waits for
  them, non-exhaustive switches and `any` (plus unsafe `any` assignments in `src/main/`). Violations that predate the
  linter are listed in `eslint-suppressions.json`; don't add to it. When you fix some, run
  `npx eslint . --prune-suppressions` to shrink it. Suppress a new one only with
  `// eslint-disable-next-line <rule> -- why`.
- **Todoist is the user's real task list.** Only send what changed, never rewrite finished tasks, and keep any
  bulk change behind a preview or confirmation, as the reading plan and Hevy progression already do.
- **External syncs fail quietly.** A failing sync (Hevy, Concept2, Garmin, Withings, Todoist) is logged and shown
  in Settings; it must never stop the bridge file, other syncs or the UI.

## Changing habit strength or double progression

These two rules are proved in Lean, so changing them takes one more step than other code. It applies when a change
alters what `habitStatus` (`src/shared/habits.ts`) computes for strength, repetitions or the miss streak, or what
`progressExercise` (`src/shared/progression.ts`) returns (including the constants they use and the words its `why`
starts with). Other changes to those files, and everything else, don't touch Lean.

1. Change the TypeScript, and the matching model: `lean/Arete/Strength.lean` or `lean/Arete/Progression.lean`.
2. Install Lean if it isn't there, at the version in `lean/lean-toolchain` (the CI step shows how: download
   `lean-<v>-linux.tar.zst` from the lean4 releases and put its `bin/` on `PATH`; without `zstd`, Python's
   `zstandard` unpacks it). There are no Lean packages to fetch.
3. `cd lean && lake build` (a few seconds) until every proof checks.
4. `lake exe vectors > ../tests/lean-vectors.json`, then `cd .. && npm test`. Never edit that file by hand; if two
   branches conflict on it, take either side and regenerate it.
5. Keep the matching properties in `tests/properties.test.ts` true or update them, as for any rule change.

Never delete, weaken or `sorry` a theorem to make the build pass. If the change means a proved property is no longer
true (say, a miss may now cost more than 18%), that is a decision for the user: say so in the PR, and change the
theorem only once they agree. Mention in the PR which theorems you touched.

## Releases and PRs

- **Nothing in this folder is released on its own.** It ships inside Praxis: a change here that users notice goes out
  in a Praxis release (see `../CLAUDE.md`). Quasician/arete is archived; don't bump `version` in `arete/package.json`.
- Add tests in `tests/` for every new rule in `src/shared/`, and run `npm test`, `npm run lint` and `npm run typecheck`
  before pushing.
