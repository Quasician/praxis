# 4. Arete's code lives in this repo, on the way to one app

Date: 2026-12-05

## Context

Praxis and Arete were two repos, two installers and two updaters that swap two small files a day. About fifteen files
existed in both as copies that had drifted apart (backups, moving between computers, the Mac release notice, the
security test, lint and mutation configs), and the bridge contract needed a copy step and a network check to stay in
step. The owner decided on 2026-12-04 to make them one app, built in this repo, and approved a preview of it.

## Decision

Arete's whole repo (Quasician/arete at 0.33.0) was brought in under `arete/` with its history, rewritten with
`git filter-repo --to-subdirectory-filter arete` and merged with a merge commit so `git log arete/` and `git blame`
still work.

- `arete/` keeps its own `package.json`, lockfile, tests, lint and type-check settings and Lean project for now. Root
  lint, tests and mutation runs ignore it (the root type check reaches only the engine files Praxis's server imports).
- CI runs both: Arete's audit, lint, tests and build are steps of the required `build` job, its Lean proofs are part
  of `proofs`, and its release checks are the `arete-app-check` job.
- The bridge contract is compared on disk (`arete/src/shared/bridgeContract.ts` against
  `src/domain/bridgeContract.ts`), with no network, and a change to it is one pull request.
- Until the switch, the installed Arete is still released from Quasician/arete, which is frozen except for a last
  version that hands over to Praxis. Praxis's build carries Arete's engine (bundled into `dist/`, with sql.js's wasm
  file) but loads it only when the combined switch is on, and it is off in what ships.

We chose one repo with history over a git submodule or a package: the code is about to be imported directly by
Praxis's server, and one pull request has to be able to change both sides.

## Consequences

Arete's engine can be started inside Praxis's server, behind a switch that is off in released builds (done in
December 2026: `server/arete.ts`, one route for every operation, a look-only mode), and the bridge can become a direct
call. The twin files stay as they are until after the switch, then become one each, with
one `package.json`, one test runner and one Lean project. A fix made in `arete/` does not reach an installed Arete
before the switch; an urgent one has to be made in Quasician/arete too.

The list of every Arete screen and where it lives in Praxis, ticked as each is built and checked with real data, is
`docs/combined-app-checklist.md`: the first condition for switching to one app.

## Update, 2026-12-06: Arete's own app is gone

Once the owner had moved Arete into Praxis and uninstalled it, Arete's window, installer, updater, IPC and preload,
and its own release checks (the `arete-app-check` job) were deleted. `arete/` keeps the engine, rules, screens, tests
and Lean proofs; its screens are checked in Praxis's app checks.

The same day the file bridge and the switch's in-between modes went too. Praxis no longer reads or writes
`arete-today.json`/`praxis-today.json`, and look-only, moving in and the "Arete in Praxis" settings are gone: the engine is
on wherever the app hosts it (`PRAXIS_COMBINED=off` leaves it out, for checking Praxis on its own). What stays, while
an old Arete app may still be installed on one of the owner's computers, is the hand-over: Praxis's claim at every
start (so that Arete steps aside), a first-start copy of that Arete's data when Praxis has none, and the key hand-over.

## Update, 2026-12-06: one package.json

`arete/` no longer has its own `package.json`, lockfile, tsconfigs or eslint config. Its packages are the root's, the
root's type check covers `arete/src` and `arete/tests` (and `arete/src/shared` strictly), the root's eslint config
holds Arete's layout rules, and `npm test` runs Arete's tests after Praxis's (from `arete/`, with Node's own type
stripping, since they read files relative to that folder). Its mutation run is `npm run mutate:arete`, still with its
own Stryker config for the same reason. CI no longer installs or checks `arete/` separately, and Dependabot watches
one `package.json`.
