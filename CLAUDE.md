# Praxis: notes for Claude

Praxis is a Windows desktop planner (Electron + React + TypeScript) on top of the user's Todoist, the companion to
[Arete](https://github.com/Quasician/arete). The README says how every feature works for the user and CHANGELOG.md
says what changed in each version; read the part for the area you're changing before you change it.

**Arete's code lives in this repo too, in `arete/`,** with its full history, its own `package.json`, tests, Lean proofs
and `arete/CLAUDE.md` (read that before changing anything there, and run its commands from `arete/`). The two apps are
being made one (`docs/adr/0004-arete-in-this-repo.md`). Until that switch, the Arete people have installed is still
released from Quasician/arete, which is frozen: nothing changed in `arete/` reaches an installed Arete. Praxis's server
can host Arete's engine (`arete/src/main`, through `server/arete.ts`) behind the combined switch
(`src/domain/combined.ts`): look-only by default where Arete is installed (6.0), off without Arete, and off means
none of the engine is even loaded.

## Commands

Node 22.

```bash
npm ci
npm run typecheck      # tsc over src, server, electron and tests, then src/domain again with stricter flags
npm run lint           # eslint: src/domain imports no I/O, no unawaited promises, no `any`
npm test               # bundles tests/*.test.ts with esbuild, runs them with node --test, TZ=America/Los_Angeles
npm run bridge:check   # Praxis's copy of the bridge contract matches Arete's (arete/src/shared/bridgeContract.ts)
npm run build          # vite (UI) + esbuild (server, Electron main) into dist/
npm run check:app      # after build: the built app against a fake Todoist, clicked through in Playwright's Chromium,
                       # then again with the combined switch on (scripts/app-check/combined.mjs)
xvfb-run -a npm run check:desktop   # after build: the real Electron app (block gate; focus lock on Windows only)
npm run check:packaged # after `npx electron-builder --linux dir` (or `--win --dir`): the packaged app's fuses, and it starts
npm run mutate         # Stryker mutation testing on src/domain (~15 min); `-- --mutate src/domain/week.ts` for one file
```

CI (`.github/workflows/check.yml`) runs all of these in that order on every push, after `npm audit`, plus a Windows
job that builds the wallpaper helper and runs `check:desktop` there. The same `build` job then runs Arete's audit, lint,
tests and type check in `arete/`, and the `proofs` job checks both sets of Lean proofs (Arete's screens are checked in
`check:app`'s combined part). `npm run verify` runs Arete's own verify as well once `arete/node_modules` exists
(`cd arete && ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci`). **Run `npm run verify` before pushing:** it runs
the same steps in the same order (and the Lean proofs when `lake` is installed) and stops at the first failure.
`npm run verify -- --quick` runs only typecheck, lint, tests and the audit. `check:app` needs `npx playwright install
chromium` once.

CI fails when a dependency the app ships has a high or critical `npm audit` advisory; advisories in build tooling
only warn. Dependabot (`.github/dependabot.yml`) opens grouped update PRs weekly. Workflows default to read-only
permissions and pin third-party actions to commit SHAs: keep both when you add a workflow or step.

Mutation testing is not part of `verify` or the push checks: it runs weekly in CI (`.github/workflows/mutation.yml`) and
by hand. When you add or change a rule in `src/domain`, run it on that file and look at the survivors; a surviving mutant
is a change to the rule no test notices. `docs/mutation-testing.md` has the baseline and how to read the report.

Run some test files only with `npm test -- arete week` (files whose names contain any of the words).

**Tests run in Los Angeles time.** `scripts/test.mjs` and `scripts/app-check/run.mjs` force
`TZ=America/Los_Angeles`, so dates and times in tests are Pacific (PDT in summer, PST in winter). Write expected
times with that in mind, and remember DST when a test crosses March or November.

`npm run dev`, `start`, `dist` and `release` need a desktop or Windows; you usually can't run them here.
`npm run serve` runs the server on its own and does work in a container.

## Layout

- `src/domain/`: **pure logic, no I/O, no React.** The planner, triage, load and the day limit, week spreading,
  rewards, the review, the Arete bridge (`arete.ts`), the vault, focus lock rules. Almost all tests target this folder.
  New rules go here as pure functions so they can be tested.
- `src/domain/bridgeContract.ts`: **a byte-identical copy of Arete's. Never edit it here** (see below).
- `src/lib/`: small shared helpers (dates, types, the API client, diagnostics, the version).
- `src/data/`: react-query hooks and actions that talk to the local server; `news.ts` is the in-app "What's new".
- `src/components/`: the React UI, one file per view or dialog. `src/state/ui.ts` is zustand UI state.
  `src/livingsky/` draws the living-sky wallpaper; `src/canvas/` the canvas backdrop. Styles are one file, `src/styles.css`.
- `server/`: the local server the UI talks to (`app.ts`), which relays to Todoist so the token never reaches the
  window. Settings (`store.ts`, `configMerge.ts`), settings-file upgrades (`migrate.ts`), history in SQLite
  (`historyDb.ts`), calendars (`calendar.ts`, `ics.ts`), Claude for brain dump (`claude.ts`, `claudecode.ts`), the
  Arete bridge files (`bridge.ts`), the Obsidian vault (`vault.ts`) and nightly backups and restore (`backup.ts`; in the combined app one copy holds
  Arete's data in `<data folder>/arete/` too, never its keys).
  `arete.ts` hosts Arete's engine (its data in `<data folder>/arete/`) for the combined app: `POST /api/arete/op/<name>`
  runs one of its operations (`arete/src/main/ops.ts`), and `src/data/areteEngine.ts` is the window's typed client.
  Calls go one way: Praxis asks (`dayView`, `weekReview`, `trainingHistory`) and tells (`tickHabitTask`, `undoHabitTick`,
  `setSickDay`, `syncIfStale`), and hands the engine what it
  needs (the Todoist token, the vault folder) through its host. `GET /api/arete/engine` gives the mode and a change
  counter that moves on every write and every change the engine reports: read Arete's side again when it moves.
  `src/data/arete.ts` is the window's one seam: with the switch "on" it asks the engine and writes no bridge file, habit
  ticks go to `tickHabitTask` (`actions.ts`) and the sick day to `setSickDay` (`sick.ts`, Praxis's record leads); off
  and look-only, the files work as before.
  With the switch look-only or on, Progress is a zoom of its own (`src/components/progress/`): Planning is Praxis's
  numbers and the other sections are Arete's own pages from `arete/src/renderer`, loaded lazily, calling the engine
  through a `window.arete` made of `areteOp` (`areteWindow.ts`), with their own query cache and Arete's stylesheet
  nested under `.arete-scope` at build time (`vite.config.ts`, `src/lib/scopeCss.ts`). Their packages (React, react-query,
  zustand, echarts) come from the root; keep echarts in step with `arete/package.json` too.
- `electron/`: the desktop shell: window, tray, hotkeys, updater (`main.ts`), the block gate and focus lock
  (`focus.ts`), the wallpaper and its Windows helper (`wallpaper.ts`, `wallpaper-native.cs`), weather.
- `scripts/`: the test runner, the Node build, the bridge check, and `app-check/` (the release checks and their fake Todoist).
- `tests/`: one `*.test.ts` per module, plain `node:test` with `node:assert/strict`. `tests/properties.test.ts` holds
  fast-check property tests for the core rules (free time, the auto-planner, reschedule dates, the tray): when you
  change one of those rules, keep its properties true or update them.
- `lean/`: Lean proofs about models of the scheduling core: free time (`subtractBusy`), placing tasks (`fitsIn`,
  `carve`, `buildPlan`'s loop), quick reschedule dates (`nextDate`), spreading tasks over the week (`spreadOver`, the
  placing part of `fitTasks`/`spreadTasks`) and the day limit (`overload`). See `lean/README.md` and the rule below.
- `docs/adr/`: decisions worth knowing (history in SQLite, the bridge contract, nightly backups, Arete in this repo).
- `arete/`: Arete, whole: `src/shared` (its pure rules), `src/main` (database, syncs, keys, the bridge), `src/renderer`
  (its UI), `tests/`, `lean/`, `scripts/`. Root lint, tests and mutation runs leave it alone; it has its own. The root
  type check and build reach the engine files `server/arete.ts` imports, with the root's packages (drizzle-orm, sql.js,
  fflate: keep their versions in step with `arete/package.json`).

## Rules that matter

- **Todoist is the user's real task list.** Only send what changed, never rewrite finished tasks, and keep any bulk
  change behind a preview or an undo, as week spreading and the planner already do.
- **Privacy.** Nothing personal goes in the repo, logs, bridge files or diagnostics: no tokens, keys, task names,
  notes or calendar addresses. Both repos are public. `npm run secrets` (first step of `verify`, CI's `build` job over the
  whole history, and a pre-push hook that `npm ci` installs from `.githooks/`) refuses anything shaped like a key or a
  data file; a made-up test value that trips it goes in `.secret-scan-allow` by fingerprint, never a real one. The token lives in the data folder's `.env` and stays in the server; diagnostics
  (`GET /api/diagnostics`) say what may be shared. Tests use made-up data.
- **Settings and history upgrades are one-way and tested.** To change the settings file's shape, add a step to
  `server/migrate.ts`, raise `CONFIG_VERSION` and add a test in `tests/migrate.test.ts`. The history database's
  schema in `server/historyDb.ts` is tracked by `PRAGMA user_version`: append new steps, never edit an old one.
  `tests/upgrades.test.ts` upgrades files from every older version; keep it passing when you add a step.
- **The Arete bridge is a contract with another app.** The format is defined once, in
  `arete/src/shared/bridgeContract.ts`. Praxis keeps a copy that CI (`npm run bridge:check`) compares with it.
  A format change starts in Arete's file; in the same pull request run `npm run bridge:sync` at the root, then
  `npm test`, and fix whatever Praxis needs. The Arete people have installed still speaks the format as of 0.33, so
  only add fields, and keep reads tolerant of missing ones. See `docs/adr/0002-bridge-contract.md`.
- **The scheduling core is proved in Lean; keep the proofs and the code in step.** `lean/` models `subtractBusy`,
  `fitsIn`, `carve`, the placing loop of `buildPlan`, `nextDate`, `spreadOver` and `overload`, and proves what they
  promise (free time never overlaps a busy block, the planner never double-books or drops a task, reschedule dates
  land where they say, spreading never loses a task or overfills a day, the day limit moves only one-offs, lowest
  priority first, and no more than it needs).
  `tests/lean-vectors.test.ts` runs the TypeScript against examples the models print. When you change one of those
  functions' behaviour, change its Lean model in the same PR, run `cd lean && lake build`, regenerate
  `tests/lean-vectors.json` with `lake exe vectors > ../tests/lean-vectors.json`, then `npm test`; CI's `proofs` job
  fails otherwise. A refactor that keeps behaviour needs no Lean change: the vectors will say so. A new way for the
  planner to choose a place must still pick a start inside a current free piece with room for the whole task (the
  `Good` chooser in `Praxis/Place.lean`); that is what keeps the no-double-booking proof true for it. Never weaken or
  delete a theorem to make a change pass: if a proof no longer holds, the change broke a rule, so say so in the PR.
  Install Lean with elan (the version is pinned in `lean/lean-toolchain`); a build takes seconds.
- **Electron safety is tested.** `tests/electronSecurity.test.ts` fails when a `new BrowserWindow` lacks
  `contextIsolation: true` and `sandbox: true` (written out in its `webPreferences`), when anything but `electron/open.ts`
  opens a link (use its `openExternal`; the allowed links are `src/domain/links.ts`), when the CSP in `server/app.ts`
  loosens, or when the fuses in `package.json` change. A page that needs a new source (a font, an image host) must add
  it to `CSP` on purpose. Uncaught errors go to `errors.log` through `server/errorlog.ts`, scrubbed by
  `src/domain/errorlog.ts`; `check:app` and `check:desktop` fail if any were recorded.
- **The pure logic is type-checked more strictly.** `tsconfig.strict.json` adds `noUncheckedIndexedAccess` and
  `exactOptionalPropertyTypes` for `src/domain` (and the `src/lib` files it imports). An index, a regex group or
  `xs[0]` may be undefined there: handle it (`?.`, `??`, destructuring with a default, an early return) rather than
  writing `!`. A field built from something that may be undefined is spread in only when it's there
  (`...(x ? { x } : {})`) or typed `?: T | undefined`. `src/domain` must not import from `src/data`, `src/state` or
  `src/components`, even for a type: put shared types in `src/lib/types.ts`. Other folders join by widening `include`.
- **Lint is the layout rules, checked.** `eslint.config.mjs` stops `src/domain` importing Node, Electron, React, the
  server, the UI or the API client, and fails on unawaited promises, promises passed where nothing waits for them,
  non-exhaustive switches and `any` (plus unsafe `any` assignments in `server/`). Violations that predate the linter
  are listed in `eslint-suppressions.json`; don't add to it. When you fix some, run `npx eslint . --prune-suppressions`
  to shrink it. Suppress a new one only with an `// eslint-disable-next-line <rule> -- why` comment.
- **Without Arete, Praxis works exactly as before.** Every bridge feature must degrade to nothing when Arete's file
  is missing or stale.
- **The combined switch (6.0).** `combinedMode` (`src/domain/combined.ts`) is "off" unless the `combined` setting is
  "look" or "on", `PRAXIS_COMBINED` says otherwise, or (no setting yet) Arete is installed on this computer or its data
  is already in Praxis: then look-only, with a top-bar chip offering to move in once an Arete 0.34 or later is there.
  Without Arete, Praxis is as before and none of the engine is loaded. Look-only opens a fresh copy of the installed
  Arete's data (database and settings, never its keys) in `<data folder>/arete-look/` when the engine starts, again
  whenever the installed Arete has saved since (looked for at most once a minute), and runs only the operations
  Arete's `OP_KINDS` (`arete/src/shared/ipcArgs.ts`) calls reads, refused in one place (`callOp`). `<data folder>/arete/`
  is for the data Praxis owns after moving in; the installed Arete's own files are never written. "on" (writes) comes
  from `PRAXIS_COMBINED` (development, the checks) or from moving in (Settings › Arete in Praxis › Move in,
  `POST /api/arete/move-in`): Praxis writes its claim (`<data folder>/bridge/praxis-claim.json`), waits for an Arete 0.34
  or later to step aside (its `bridge/arete-owner.json`; rules in `arete/src/shared/owner.ts`, files in
  `server/areteOwner.ts`), copies Arete's data in without keys, and only then counts the setting "on". **One writer at a
  time:** the setting "on" counts only while Praxis owns Arete's writes; taken back in Arete ("Use Arete again") or handed
  back here, Praxis only looks. Only a moved-in engine runs Arete's syncs and timers (hourly, the morning look); one
  switched on by `PRAXIS_COMBINED` runs them only when asked. It writes no bridge file and uses Praxis's Todoist token,
  never a Todoist key of its own. Moved in, Praxis asks the Arete that stepped aside for the other keys it lacks
  (`bridge/praxis-keys.json`: port, one-time token, names); Arete 0.35 posts them to `POST /api/arete/keys`, which keeps
  only those asked for, never over a key already here, in Praxis's key vault.
  `check:packaged` proves the engine is off as released and opens its data from inside the package when switched on.

## Releases and PRs

- **Merging a version bump to `main` publishes a release** (`.github/workflows/release.yml`): it tags the commit,
  builds the Windows installer and publishes it, and installed copies pick it up within half an hour. Only bump
  `version` in `package.json` when the PR is a release the user asked for, and give that PR the `release` label:
  the Release guard check fails any PR to `main` that changes the version without it.
- A feature release bumps the minor version (5.12.0 → 5.13.0), a fix release the patch. A release adds a few plain lines
  to `src/data/news.ts` (what you'll notice, not how it was built) and updates `CHANGELOG.md`.
- PR title: a plain-language phrase for what the user gets, then the version for a release, e.g.
  `The weekly review sees Arete's side (5.12.0)`.
- PR body: short bullets in plain words about what changed for the user, then which checks you ran and passed.
- Say in the PR when it changes `arete/` too.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues for `Quasician/praxis` (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
