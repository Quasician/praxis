# 2. The Arete bridge format is defined once, in Arete

Date: 2026-12-01

## Context

Praxis and Arete swap two small files each day (`arete-today.json`, `praxis-today.json`). Each app had its own
hand-copied description of both files, and both readers silently skip what they don't know, so a field added or
renamed on one side was simply lost on the other with nothing failing.

## Decision

The format lives in one file, `src/shared/bridgeContract.ts` in Quasician/arete: a small schema with types derived
from it, a strict checker (unknown fields are problems), and a full example of each file. Praxis keeps a
byte-identical copy at `src/domain/bridgeContract.ts`.

- `npm run bridge:check` (in CI) fails when Praxis's copy differs from Arete's `main`; `npm run bridge:sync` takes it.
- Each app's contract test checks that what it writes fits the contract exactly, and that its reader keeps every
  field of the other app's example or names it as ignored.

We chose a vendored file over an npm package, a git dependency or a third repo: there is one file to share, both repos
are public so CI can read Arete's copy without tokens, and nothing needs publishing or version bumps.

## Consequences

A format change starts in Arete, then `npm run bridge:sync` here; Praxis's CI is red until the copy is synced, which
is the point. Readers stay tolerant at runtime; the strictness lives in the tests.

Update 2026-12-05: Arete's code now lives in this repo under `arete/` (see `0004-arete-in-this-repo.md`), so the check compares the two files on disk
and a format change is one pull request.

## Update, 2026-12-06

There are no bridge files any more: Arete is part of Praxis (ADR 0004), and Praxis asks its engine. The contract stays
as the one definition of the shape those answers take, in `arete/src/shared/bridgeContract.ts`, which Praxis imports
directly; Praxis's copy and `npm run bridge:check`/`bridge:sync` are gone.
