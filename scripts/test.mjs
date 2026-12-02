// Runs the tests in tests/: bundles each with esbuild (scripts/bundle-tests.mjs), then hands them to Node's own test runner.
import { spawnSync } from "child_process";
import fs from "fs";
import { bundleTests } from "./bundle-tests.mjs";

const out = "dist-tests";
// `npm test -- arete week` runs only the files whose names contain one of those words.
const only = process.argv.slice(2);
const files = await bundleTests(out, only);
if (!files.length) { console.error(`No test file matches ${only.join(", ")}.`); process.exit(1); }
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit", env: { ...process.env, TZ: "America/Los_Angeles" } });
fs.rmSync(out, { recursive: true, force: true });
process.exit(r.status ?? 1);
