# Proofs

Small models of two of Arete's core rules, written in [Lean](https://lean-lang.org) so that their properties are
proved rather than tested. The app itself stays TypeScript. `tests/lean-vectors.test.ts` checks that the
TypeScript gives the same answers as these models on several thousand worked examples.

- `Arete/Strength.lean`: habit strength (`habitStatus` in `src/shared/habits.ts`). Proved: strength stays under
  100% forever; a kept day never lowers it; a miss never raises it; a miss dips it rather than resetting it (at
  least 82% is kept, and the first miss costs only 3%); repetitions count exactly the kept days; the miss streak
  resets on a kept day.
- `Arete/Progression.lean`: double progression (`progressExercise` in `src/shared/progression.ts`). Proved: every
  target is inside the rep range; the weight never drops to nothing; it goes heavier only when every set reached the
  top, and then by exactly one step; it goes lighter than what you lifted only when you were well short of the
  range; a weight under plan is left alone unless you tried it after Arete set it, or you topped the range anyway;
  holds add five seconds.

## Changing a rule

Change the TypeScript and the Lean model together, then:

```bash
cd lean
lake build                                    # checks every proof
lake exe vectors > ../tests/lean-vectors.json # new worked examples
cd .. && npm test
```

CI runs the same and fails if a proof breaks or `tests/lean-vectors.json` is out of date. Lean's version is pinned
in `lean-toolchain`; install it with [elan](https://github.com/leanprover/elan).
