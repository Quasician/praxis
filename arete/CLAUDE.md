# Arete: notes for Claude

Arete is a Windows desktop app (Electron + React + TypeScript) that measures training, food, sleep, weight and habits,
the companion to [Praxis](https://github.com/Quasician/praxis). The README is the user-facing description of every
feature; read the section for the area you're changing before you change it.

**This folder is Arete inside the Praxis repo** (moved here with its history on 2026-12-05, from Quasician/arete at
0.33.0), on the way to the two apps becoming one: see `../docs/adr/0004-arete-in-this-repo.md`. Run every command
below from `arete/`. CI, Dependabot and the weekly mutation run are the Praxis repo's workflows (`../.github/`).

## Commands

Node 22. In a Linux container, install with `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci` (CI does the same).

```bash
npm test           # node --test on tests/*.test.ts (no framework, node:assert/strict), ~4s
npm run typecheck  # tsc for main/preload (tsconfig.node.json), renderer (tsconfig.web.json), then src/shared strictly
npm run lint       # eslint: src/shared imports no I/O, no unawaited promises, no `any`
npm run build      # typecheck + electron-vite build; CI runs `npm test` then this
npm run verify     # everything CI runs, in order (the release checks too), plus the Lean proofs when `lake` is installed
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

Release checks (`scripts/app-check/`): the built app in a real Electron window on its own data folder, against
stand-ins for Hevy and Garmin, clicked through the main screens, the recovery card and Settings → Backups. CI runs them
on every PR and before every release; run them after a UI change. They need Electron itself (plain `npm ci`):

```bash
npm run build && xvfb-run -a -s "-screen 0 1920x1080x24" npm run check:app   # ARETE_CHECK_SHOTS=dir keeps screenshots
npx electron-builder --linux dir --publish never && xvfb-run -a npm run check:packaged   # the packaged app: fuses, starts, IPC answered (CI runs it on Windows)
```

Run one test file: `node --test --experimental-transform-types --no-warnings tests/habits.test.ts`.
`npm run dev` and `dist:win` need a desktop and Windows; you usually can't run them here.

## Layout

- `src/shared/` — **pure logic, no Electron, no I/O.** Habit strength and stages (`habits.ts`), double progression
  (`progression.ts`), goals, sleep stats, reading plan, bridge file format, week summary, dates (`logic.ts`), types.
  Almost all tests target this folder. New rules go here as pure functions so they can be tested.
- `src/main/` — the main process, in two parts. **The engine** runs without Electron: database (`db.ts`, `schema.ts`,
  `repo.ts`), settings and encrypted keys (`settings.ts`), syncs (`sync/`, `importers/`, `todoist.ts`, `garmin.ts`,
  `withings.ts`, `habitSync.ts`, `engine.ts`), the Praxis bridge (`bridge.ts`), Arete's side of the day (`today.ts`:
  the bridge file and Praxis's `dayView`, `weekReview` and `trainingHistory` share it), habit ticks Praxis tells the
  engine directly (`ticks.ts`: kept until the habit sync closes their tasks), the Obsidian vault (`vault.ts`),
  logging, and every operation the window can ask for, in one table (`ops.ts`). What it needs from the app around it
  (the data folder, a key vault, opening a link, a notice, telling the window something changed) is the `Host` in
  `host.ts`. **The shell** is Arete's own window: `index.ts`, `hostElectron.ts` (the Host built from Electron), `ipc.ts`
  (serves `ops.ts` over IPC, plus the calls that need the desktop: the updater, a file picker, the clipboard),
  `backupIpc.ts`, `updater.ts`. Praxis's server is the engine's other host: calls go one way, so no engine file imports
  Praxis's code; what it needs from Praxis (its Todoist token, its vault folder) comes through the Host.
  `tests/engine.test.ts` fails when an engine file imports Electron or anything outside `arete/`, and runs the
  operations in plain Node.
- `src/preload/index.ts` — the `window.arete` API exposed to the renderer; `index.d.ts` attaches it to `Window`. A new call
  needs its type in `AreteApi` (`src/shared/types.ts`), its argument schema in `src/shared/ipcArgs.ts`, an `op('name', …)`
  in `ops.ts` (type-checked against `AreteApi`; in `ipc.ts` instead only when it needs the desktop itself, and then also
  in `SHELL_CHANNELS`), its kind in `OP_KINDS` (`'read'` only if it changes nothing anywhere, here or outside: Praxis's
  look-only mode runs only those), and an entry here. Register IPC handlers only through the `handle` wrappers in `ipc.ts` and
  `backupIpc.ts`: they call `assertAppSender` first, which refuses any call that isn't from Arete's own page
  (`src/shared/ipcSender.ts`). `tests/electronSecurity.test.ts` fails when a handler
  skips it, a window drops `sandbox`/`contextIsolation`, the CSP loosens, or the fuses in `electron-builder.yml` change.
- `src/renderer/src/` — React UI: one page per tab in `pages/`, shared pieces in `components/`, state in `store.ts`
  (zustand) and data via `@tanstack/react-query` in `api.ts`. Styles are one file, `styles.css`.
- `tests/` — one `*.test.ts` per shared module, importing source with `.ts` extensions.
  `tests/properties.test.ts` holds fast-check property tests for the core rules (habit strength, one workout
  counts once, double progression): when you change one of those rules, keep its properties true or update them.
- `lean/` — Lean proofs about models of habit strength and double progression (see `lean/README.md`);
  `tests/lean-vectors.test.ts` checks the TypeScript against thousands of worked examples the models print
  (`tests/lean-vectors.json`). CI's `proofs` job rebuilds the proofs and fails if that file is out of date.

## Rules that matter

- **Privacy.** Nothing personal ever goes in the repo, logs, bridge files or diagnostics: no keys, tokens, meal
  descriptions, weights, notes or names. `log.ts` and `diagnostics.ts` say what may be recorded; keep to it. Keys
  are stored only through the host's key vault in `settings.ts` (Electron's `safeStorage`, in `hostElectron.ts`) and
  never reach the renderer; with no vault a key is refused, never saved in the clear.
- **Database migrations are append-only.** Add a new string to the end of `MIGRATIONS` in `src/main/schema.ts`;
  never edit or reorder an existing one. `PRAGMA user_version` tracks which ran, and users' databases depend on it.
- **The Praxis bridge is a contract with another app.** `src/shared/bridgeContract.ts` defines both files' fields
  once (a schema, its types and a full example of each file); `src/shared/bridge.ts` builds and reads them. Change a
  field in the contract first: `tests/bridgeContract.test.ts` fails when what Arete writes has a field the contract
  doesn't, or when the reader drops a field of Praxis's file. Add fields rather than renaming or removing them, keep
  reads tolerant of missing fields, and never edit Praxis's copy (`../src/domain/bridgeContract.ts`) by hand: run
  `npm run bridge:sync` at the repo's root in the same pull request (its `bridge:check` fails until the copy matches).
- **One writer at a time (0.34).** Once Praxis claims Arete's writes (`<Praxis data>/bridge/praxis-claim.json`), this
  app is quiet: `host.quiet()` stops `runSync` and `runHabitSync`, and `ipc.ts` refuses every operation that isn't a
  read (`OP_KINDS`) with `MOVED_IN`. The rules are pure, in `src/shared/owner.ts`; the files and heartbeat are in
  `src/main/owner.ts`. Never let a quiet Arete reach Todoist, Hevy or the vault. 0.35: a quiet Arete hands its keys
  (never Todoist's) to Praxis's server on 127.0.0.1 when Praxis asks in `bridge/praxis-keys.json` with a one-time token.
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

- **Nothing in this folder is released from here.** The Arete people have installed is released from
  Quasician/arete, which is frozen except for its last version. Don't bump `version` in `arete/package.json`; the
  rest of this section describes how Arete was released there, and applies again only to that last release.
- Each feature release bumps the minor version (0.28.0 → 0.29.0) and adds or updates its README bullet, tagged
  with the version, e.g. `**Keeping habits (0.27):** …`, in the same plain, second-person style.
- PR title: a plain-language phrase for what the user gets, then the version, e.g.
  `Keeping habits: slips caught early, restart small or retire on purpose (0.27.0)`.
- PR body: short bullets in plain words about what changed for the user, then
  `Typecheck, build and all N tests pass.` with the real count.
- Add tests in `tests/` for every new rule in `src/shared/`, and run `npm test`, `npm run lint` and `npm run build` before pushing.
