// Runs the tests: Praxis's in tests/ (bundled with esbuild by scripts/bundle-tests.mjs), then Arete's in arete/tests/
// (Node strips their types itself; they run from arete/, where their paths start). Both with Node's own test runner.
import { spawnSync } from "child_process";
import fs from "fs";
import { bundleTests } from "./bundle-tests.mjs";

const out = "dist-tests";
const env = { ...process.env, TZ: "America/Los_Angeles" };
// `npm test -- arete week` runs only the files whose names contain one of those words (`arete` runs all of Arete's).
const only = process.argv.slice(2);
const matches = (f) => !only.length || only.some((w) => f.includes(w));
const files = await bundleTests(out, only);
const areteFiles = fs.readdirSync("arete/tests").filter((f) => f.endsWith(".test.ts") && matches(`arete/tests/${f}`)).map((f) => `tests/${f}`);
if (!files.length && !areteFiles.length) { console.error(`No test file matches ${only.join(", ")}.`); process.exit(1); }
let status = 0;
if (files.length) status = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit", env }).status ?? 1;
fs.rmSync(out, { recursive: true, force: true });
if (areteFiles.length) {
  const r = spawnSync(process.execPath, ["--test", "--experimental-transform-types", "--no-warnings", ...areteFiles], { stdio: "inherit", env, cwd: "arete" });
  status ||= r.status ?? 1;
}
process.exit(status);
