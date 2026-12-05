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
  lint, type check, tests and mutation runs ignore it.
- CI runs both: Arete's audit, lint, tests and build are steps of the required `build` job, its Lean proofs are part
  of `proofs`, and its release checks are the `arete-app-check` job.
- The bridge contract is compared on disk (`arete/src/shared/bridgeContract.ts` against
  `src/domain/bridgeContract.ts`), with no network, and a change to it is one pull request.
- Until the switch, nothing in `arete/` ships: Praxis packages only `dist/`, and the installed Arete is still
  released from Quasician/arete, which is frozen except for a last version that hands over to Praxis.

We chose one repo with history over a git submodule or a package: the code is about to be imported directly by
Praxis's server, and one pull request has to be able to change both sides.

## Consequences

Arete's engine can next be started inside Praxis's server, behind a switch that is off in released builds, and the
bridge can become a direct call. The twin files stay as they are until after the switch, then become one each, with
one `package.json`, one test runner and one Lean project. A fix made in `arete/` does not reach an installed Arete
before the switch; an urgent one has to be made in Quasician/arete too.
