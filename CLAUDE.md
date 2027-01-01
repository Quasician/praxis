# Praxis: notes for Claude

Praxis is a Windows desktop planner (Electron + React + TypeScript) on top of the user's Todoist, the companion to
[Arete](https://github.com/Quasician/arete). The README says how every feature works for the user and CHANGELOG.md
says what changed in each version; read the part for the area you're changing before you change it.

**Arete's code lives in this repo too, in `arete/`,** with its full history, tests, Lean proofs and `arete/CLAUDE.md`
(read that before changing anything there). It shares the root's `package.json`, type check, lint and tests. The two apps are
one now (`docs/adr/0004-arete-in-this-repo.md`): Arete has no app of its own any more, and Quasician/arete is archived.
Praxis's server hosts Arete's engine (`arete/src/main`, through `server/arete.ts`), and Progress shows Arete's pages.
`PRAXIS_COMBINED=off` leaves the engine out (not even loaded), for checking Praxis on its own.

## Commands

Node 22.

```bash
npm ci
npm run typecheck      # tsc over src, server, electron and tests, then src/domain again with stricter flags
npm run lint           # eslint: src/domain imports no I/O, no unawaited promises, no `any`
npm test               # bundles tests/*.test.ts with esbuild, runs them with node --test, TZ=America/Los_Angeles
npm run build          # vite (UI) + esbuild (server, Electron main) into dist/
npm run check:app      # after build: the built app against a fake Todoist, clicked through in Playwright's Chromium,
                       # then with Arete's engine on (scripts/app-check/combined.mjs)
xvfb-run -a npm run check:desktop   # after build: the real Electron app (block gate; focus lock on Windows only)
npm run check:packaged # after `npx electron-builder --linux dir` (or `--win --dir`): the packaged app's fuses, and it starts
npm run mutate         # Stryker mutation testing on src/domain (~15 min); `-- --mutate src/domain/week.ts` for one file
npm run mutate:arete   # the same on arete/src/shared (~40 min); `-- --mutate src/shared/habits.ts` for one file
```

CI (`.github/workflows/check.yml`) runs all of these in that order on every push, after `npm audit`, plus a Windows
job that builds the wallpaper helper and runs `check:desktop` there. The type check, lint and tests cover Arete's code
in `arete/` too (one `package.json`, one lockfile), and the `proofs` job checks both sets of Lean proofs (Arete's
screens are checked in `check:app`'s combined part). **Run `npm run verify` before pushing:** it runs
the same steps in the same order (and the Lean proofs when `lake` is installed) and stops at the first failure.
`npm run verify -- --quick` runs only typecheck, lint, tests and the audit. `check:app` needs `npx playwright install
chromium` once.

CI fails when a dependency the app ships has a high or critical `npm audit` advisory; advisories in build tooling
only warn. Dependabot (`.github/dependabot.yml`) opens grouped update PRs weekly. Workflows default to read-only
permissions and pin third-party actions to commit SHAs: keep both when you add a workflow or step.

Mutation testing is not part of `verify` or the push checks: it runs weekly in CI (`.github/workflows/mutation.yml`) and
by hand. When you add or change a rule in `src/domain`, run it on that file and look at the survivors; a surviving mutant
is a change to the rule no test notices. `docs/mutation-testing.md` has the baseline and how to read the report.

Run some test files only with `npm test -- habits week` (files whose names contain any of the words, in `tests/` and
`arete/tests/`; `npm test -- arete` runs all of Arete's). Arete's tests run from `arete/` with Node's own type stripping.

**Tests run in Los Angeles time.** `scripts/test.mjs` and `scripts/app-check/run.mjs` force
`TZ=America/Los_Angeles`, so dates and times in tests are Pacific (PDT in summer, PST in winter). Write expected
times with that in mind, and remember DST when a test crosses March or November.

`npm run dev`, `start`, `dist` and `release` need a desktop or Windows; you usually can't run them here.
`npm run serve` runs the server on its own and does work in a container.

## Layout

- `src/domain/`: **pure logic, no I/O, no React.** The planner, triage, load and the day limit, week spreading,
  rewards, the review, reading Arete's side (`arete.ts`), the vault, focus lock rules. Almost all tests target this folder.
  New rules go here as pure functions so they can be tested.
- `src/lib/`: small shared helpers (dates, types, the API client, diagnostics, the version).
- `src/data/`: react-query hooks and actions that talk to the local server; `news.ts` is the in-app "What's new".
- `src/components/`: the React UI, one file per view or dialog. `src/state/ui.ts` is zustand UI state.
  `src/livingsky/` draws the living-sky wallpaper; `src/canvas/` the canvas backdrop. Styles are one file, `src/styles.css`.
  The Atlas (the hobbies as one island, `src/components/atlas/`) is a zoom of its own, loaded lazily: its rules are
  `src/domain/atlas.ts` (places, mist, gates, what a proof uncovers), `atlasCharts.ts` (the starting breakdown of each
  hobby), `atlasMeasures.ts` (rowing and lifting places proved from synced workouts) and `atlasRedraw.ts` (a hobby's
  places renamed for you by Claude, `chartHobby` in `server/claude.ts`: names only, never the shape, and a proven place keeps its name); `src/island/` draws it as SVG
  strings from a seed; `src/data/atlas.ts` keeps it in the settings file under `atlas`. In that zoom the island is the
  one loud thing.
- `server/`: the local server the UI talks to (`app.ts`), which relays to Todoist so the token never reaches the
  window. Settings (`store.ts`, `configMerge.ts`), settings-file upgrades (`migrate.ts`), history in SQLite
  (`historyDb.ts`), calendars (`calendar.ts`, `ics.ts`), Claude for brain dump (`claude.ts`, `claudecode.ts`), the
  Obsidian vault (`vault.ts`) and nightly backups and restore (`backup.ts`; one copy holds Arete's data in
  `<data folder>/arete/` too, never its keys).
  `arete.ts` hosts Arete's engine (its data in `<data folder>/arete/`): `POST /api/arete/op/<name>`
  runs one of its operations (`arete/src/main/ops.ts`), and `src/data/areteEngine.ts` is the window's typed client.
  Calls go one way: Praxis asks (`dayView`, `weekReview`, `trainingHistory`) and tells (`tickHabitTask`, `undoHabitTick`,
  `setSickDay`, `syncIfStale`), and hands the engine what it
  needs (the Todoist token, the vault folder) through its host. `GET /api/arete/engine` gives the mode and a change
  counter that moves on every write and every change the engine reports: read Arete's side again when it moves.
  `src/data/arete.ts` is the window's one seam: it asks the engine, habit ticks go to `tickHabitTask` (`actions.ts`)
  and the sick day to `setSickDay` (`sick.ts`, Praxis's record leads).
  Progress is a zoom of its own (`src/components/progress/`): Planning is Praxis's
  numbers and the other sections are Arete's pages (`src/components/progress/arete/`), loaded lazily, calling the engine
  through a `window.arete` made of `areteOp` (`areteWindow.ts`), with their own query cache; their styles are the last part
  of `src/styles.css`, nested under `.arete-scope` (`tests/stylesheet.test.ts` keeps them there). Their packages (React, react-query,
  zustand, echarts) come from the root's one `package.json`.
- `electron/`: the desktop shell: window, tray, hotkeys, updater (`main.ts`), the block gate and focus lock
  (`focus.ts`), the wallpaper and its Windows helper (`wallpaper.ts`, `wallpaper-native.cs`), weather.
- `scripts/`: the test runner, the Node build, and `app-check/` (the release checks and their fake Todoist).
- `tests/`: one `*.test.ts` per module, plain `node:test` with `node:assert/strict`. `tests/properties.test.ts` holds
  fast-check property tests for the core rules (free time, the auto-planner, reschedule dates, the tray): when you
  change one of those rules, keep its properties true or update them.
- `lean/`: the one Lean project. Arete's models are in `lean/Arete/` (see `arete/CLAUDE.md`); Praxis's prove the scheduling core: free time (`subtractBusy`), placing tasks (`fitsIn`,
  `carve`, `buildPlan`'s loop), quick reschedule dates (`nextDate`), spreading tasks over the week (`spreadOver`, the
  placing part of `fitTasks`/`spreadTasks`), the day limit (`overload`) and catching up (`nextTurn`, `catchUpPlan`,
  `catchUpMoves`). See `lean/README.md` and the rule below.
- `docs/adr/`: decisions worth knowing (history in SQLite, the bridge contract, nightly backups, Arete in this repo).
- `arete/`: Arete, whole: `src/shared` (its pure rules), `src/main` (database, syncs, keys, its operations), `tests/`,
  `docs/` (its screens are Praxis's, in `src/components/progress/arete/`); its Lean proofs are in `lean/Arete/`. It has no `package.json` of its own: the root's
  type check, lint and tests cover it (`npm run mutate:arete` for its mutation run), with the root's packages.

## Rules that matter

- **Todoist is the user's real task list.** Only send what changed, never rewrite finished tasks, and keep any bulk
  change behind a preview or an undo, as week spreading and the planner already do.
- **Tasks change through one path.** In the window use `changeOrThrow` or `sendChange` (`src/lib/api.ts`) for a date, an
  edit, finishing or adding; the relay (`src/domain/todoistRelay.ts`) refuses anything else but a comment. The server
  (`server/changes.ts`) reads the task, logs what it was in the history database, and sends the change, so
  `undoAction(change)` can take it back; while Todoist can't be reached the change waits in that database. The rules are
  `src/domain/changes.ts` and `waiting.ts`, and `recent.ts` for the list in ⋯ → Recent changes (a change that leaves a note
  in the day's record needs its own undo in `src/data/recent.ts`). Arete's engine finishes habit and book tasks through it too (`Host.tasks`); its
  other edits (making a habit's task, the reading plan) still go on its own client, `arete/src/main/todoist.ts`. See `docs/adr/0005-one-path-for-changes.md`.
- **Privacy.** Nothing personal goes in the repo, logs, bridge files or diagnostics: no tokens, keys, task names,
  notes or calendar addresses. Both repos are public. `npm run secrets` (first step of `verify`, CI's `build` job over the
  whole history, and a pre-push hook that `npm ci` installs from `.githooks/`) refuses anything shaped like a key or a
  data file; a made-up test value that trips it goes in `.secret-scan-allow` by fingerprint, never a real one. The token lives in the data folder's `.env` and stays in the server; diagnostics
  (`GET /api/diagnostics`) say what may be shared. Tests use made-up data.
- **Settings and history upgrades are one-way and tested.** To change the settings file's shape, add a step to
  `server/migrate.ts`, raise `CONFIG_VERSION` and add a test in `tests/migrate.test.ts`. The history database's
  schema in `server/historyDb.ts` is tracked by `PRAGMA user_version`: append new steps, never edit an old one.
  `tests/upgrades.test.ts` upgrades files from every older version; keep it passing when you add a step.
- **Arete's side has one shape.** What the engine's `dayView`, `weekReview` and `trainingHistory` answer is defined
  once, in `arete/src/shared/bridgeContract.ts` (the old bridge file's contract), which `src/domain/arete.ts` imports.
  Its contract tests on both sides fail when a field is added on one side only. See `docs/adr/0002-bridge-contract.md`.
- **The scheduling core is proved in Lean; keep the proofs and the code in step.** `lean/` models `subtractBusy`,
  `fitsIn`, `carve`, the placing loop of `buildPlan`, `nextDate`, `spreadOver`, `overload` and catching up (`nextTurn`,
  `catchUpPlan`, `catchUpMoves`), and proves what they promise (free time never overlaps a busy block, the planner never double-books or drops a task, reschedule dates
  land where they say, spreading never loses a task or overfills a day, the day limit moves only one-offs, lowest
  priority first, and no more than it needs; catching up moves a missed repeat only to its own next turn, loses
  nothing, moves nothing twice and keeps one-offs off today).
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
- **Arete is part of Praxis.** `combinedMode` (`src/domain/combined.ts`) is "on" wherever the app hosts the engine, and
  "off" only with `PRAXIS_COMBINED=off` (then none of the engine is loaded, and every Arete feature degrades to nothing).
  `PRAXIS_COMBINED=on` is development and the checks: the engine runs no syncs or timers of its own and writes no claim.
  In the app the engine runs Arete's syncs and timers (hourly, the morning look) and uses Praxis's Todoist token, never
  a Todoist key of its own. **One writer at a time,** while an old Arete app (0.34 or later) may still be installed: at
  every start Praxis writes its claim (`<data folder>/bridge/praxis-claim.json`) and that Arete steps aside (its
  `bridge/arete-owner.json`; rules in `arete/src/shared/owner.ts`, files in `server/areteOwner.ts`); taken back there
  ("Use Arete again"), Praxis makes none of Arete's outside writes until it starts again. The first time, when Praxis
  has none of Arete's data, the Arete app's data is copied in (database and settings, never its keys); its own files are
  never written. Praxis asks that Arete for the keys it lacks (`bridge/praxis-keys.json`: port, one-time token, names);
  Arete 0.35 posts them to `POST /api/arete/keys`, which keeps only those asked for, never over a key already here, in
  Praxis's key vault. `check:packaged` proves the engine opens its data from inside the package.

## UI rules

Every screen here is written by a Claude thread, and interfaces written that way drift toward the same decorations.
These rules are the check against that (after birep's gist "LLM UI Smells & How to Avoid Them").
The test for all of them: **an animation, a gradient, a border, a badge or a line of copy must tell the user where they
are, what state something is in, or what to do next.** "It looked plain without it" is not a reason.
`tests/uiRules.test.ts` holds the ones a test can; a change that makes the app meet another adds its check there.

- **The sky is the one loud thing, and it is information:** it is drawn from the real time, weather and projects.
  Everything else stays quiet. Don't add a second loud thing (a gradient, a glow, a blurred shape) to make a screen
  look finished.
- **Status only when it is news.** No pill, badge or dot for a state that is normal and doesn't change (connected,
  synced, the version, on). Show the exception: failed, out of date, in flight. A number that changes (a streak, a
  count) is content, not status.
- **Only what is in flight, or the sky, moves for ever.** A spinner while something runs, the ring while a focus timer
  runs. A looping animation needs its reason in `LOOPS` in `tests/uiRules.test.ts`.
- **Copy is about the user's task, never about how Praxis is made or where it runs.** Not the engine, the server, a
  bridge, a kind of key, a Todoist label or priority code, the desktop app against a browser tab. Read each string as
  the user: if they don't need it to act, cut it.
- **Say less.** A heading gets at most one line of help, and none when the heading already says it. A hint never
  repeats its control. A disabled button isn't an instruction. How a rule works belongs in Help, not on the screen.
  Plain nouns and verbs; no words that sell (seamless, powerful, effortless).
- **No eyebrows.** No small uppercase or letter-spaced label above a heading, no numbering or "//" for decoration.
  Monospace is for keys and code the user pastes, nowhere else.
- **Space and type before boxes.** Don't put a card in a card. Separate things with whitespace, a rule or a change of
  type first; a border and a shadow are for what floats above the page. Use the tokens at the top of
  `src/styles.css` (colours, `--radius`, `--shadow`), not a new hex value. Type is 12, 13, 15, 18, 22 or 30px and never
  smaller; a corner is 4px (a mark), 8px (a control), `--radius` (a panel) or a pill. The faintest text (`--ink-3`)
  keeps 4.5 to 1 against a panel and the page.
- **An icon means something, and there is one way to draw it:** `<Icon name=…>` (`src/components/Icon.tsx`, Lucide's
  shapes). No character used as a picture (★, ✓, ×, ▶), no emoji in headings, buttons, labels or toasts, no one-off
  SVG. An icon stands for one thing everywhere it appears: the sparkles are "Claude does this", the star a must-do, the
  diamond a project's next step, the two arrows a task that repeats, the arrow up and right a link that leaves Praxis.
- **Show a change in the real UI, never a mock-up:** screenshots from the app checks (`PRAXIS_CHECK_SHOTS=<folder>`),
  before and after, at 1920×1000 and 1440×900, shown to the user along with the PR.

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
