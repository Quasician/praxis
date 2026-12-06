// Mutation testing (`npm run mutate`): Stryker makes small changes ("mutants") to src/shared, such as `<` to `<=` or a
// deleted line, and runs the tests against each. A mutant the tests don't notice ("survived") marks a rule the tests
// don't pin down. Run by hand or weekly in CI (.github/workflows/mutation.yml), not on every push: a full run takes a
// while. The report lands in reports/mutation/ (HTML and JSON); docs/mutation-testing.md says how to read it.
// Run from the repo root: `npm run mutate:arete`, or `npm run mutate:arete -- --mutate src/shared/habits.ts` for one
// file. The tests run from arete/, with the root's packages, in Los Angeles time as in `npm test`.
process.env.TZ = "America/Los_Angeles";

/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  mutate: [
    "src/shared/**/*.ts",
    // Types only: nothing to mutate.
    "!src/shared/types.ts",
  ],
  testRunner: "tap",
  // Each test file runs as `npm test` runs it: Node strips the types itself.
  tap: { testFiles: ["tests/*.test.ts"], nodeArgs: ["--experimental-transform-types", "--no-warnings"] },
  // Run only the test files that reach a mutant, not every file for every mutant.
  coverageAnalysis: "perTest",
  ignorePatterns: ["out", "dist", "release", "reports", "lean/.lake", "app-check-shots"],
  reporters: ["html", "json", "clear-text", "progress"],
  htmlReporter: { fileName: "reports/mutation/index.html" },
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  // Report only: no score fails the run yet. The baseline is in docs/mutation-testing.md.
  thresholds: { high: 80, low: 60, break: null },
  timeoutMS: 10000,
  tempDirName: ".stryker-tmp",
  cleanTempDir: true,
};
