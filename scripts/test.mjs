// Runs the tests in tests/: bundles each with esbuild (the same tool the build uses), then hands them to Node's own test runner.
import { build } from "esbuild";
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";

const out = "dist-tests";
fs.rmSync(out, { recursive: true, force: true });
// `npm test -- arete week` runs only the files whose names contain one of those words.
const only = process.argv.slice(2);
const entries = fs.readdirSync("tests").filter((f) => f.endsWith(".test.ts") && (!only.length || only.some((w) => f.includes(w)))).map((f) => path.join("tests", f));
if (!entries.length) { console.error(`No test file matches ${only.join(", ")}.`); process.exit(1); }
await build({ entryPoints: entries, outdir: out, bundle: true, platform: "node", format: "esm", target: "node20", outExtension: { ".js": ".mjs" }, logLevel: "warning",
  // The version the app build bakes in (vite.config.ts), so tests can import modules that show it.
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync("package.json", "utf8")).version) } });
const r = spawnSync(process.execPath, ["--test", ...fs.readdirSync(out).map((f) => path.join(out, f))], { stdio: "inherit", env: { ...process.env, TZ: "America/Los_Angeles" } });
fs.rmSync(out, { recursive: true, force: true });
process.exit(r.status ?? 1);
