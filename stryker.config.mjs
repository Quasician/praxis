// Mutation testing (`npm run mutate`): Stryker makes small changes ("mutants") to src/domain, such as `<` to `<=` or
// a deleted line, and runs the tests against each. A mutant the tests don't notice ("survived") marks a rule the tests
// don't pin down. Run by hand or weekly in CI (.github/workflows/mutation.yml), not on every push: a full run takes a
// while. The report lands in reports/mutation/ (HTML and JSON); docs/mutation-testing.md says how to read it.
// `npm run mutate -- --mutate src/domain/week.ts` runs one file.

// Tests run in Los Angeles time, as in `npm test`. Set here so every test process Stryker starts inherits it.
process.env.TZ = "America/Los_Angeles";

/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  mutate: [
    "src/domain/**/*.ts",
    // A byte-identical copy of Arete's contract (mutation-tested there), not Praxis's own logic.
    "!src/domain/bridgeContract.ts",
  ],
  // Stryker copies the repo to a sandbox, mutates it, then bundles the tests there as `npm test` does.
  buildCommand: "node scripts/bundle-tests.mjs dist-tests",
  testRunner: "tap",
  tap: { testFiles: ["dist-tests/*.test.mjs"] },
  // Run only the test files that reach a mutant, not every file for every mutant.
  coverageAnalysis: "perTest",
  // Of arete/, only its source comes along: Praxis's server imports Arete's engine (server/arete.ts).
  ignorePatterns: ["/arete/*", "!/arete/src", "dist", "dist-tests", "release", "native-build", "reports", "lean/.lake", ".praxis-data"],
  reporters: ["html", "json", "clear-text", "progress"],
  htmlReporter: { fileName: "reports/mutation/index.html" },
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  // Report only: no score fails the run yet. The baseline is in docs/mutation-testing.md.
  thresholds: { high: 80, low: 60, break: null },
  timeoutMS: 10000,
  tempDirName: ".stryker-tmp",
  cleanTempDir: true,
};
