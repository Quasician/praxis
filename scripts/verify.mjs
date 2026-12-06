// `npm run verify`: every check CI runs, in CI's order, so a change is checked the same way before it is pushed.
// `npm run verify -- --quick` stops after the type check, the tests and the audit (no build, no app checks, no proofs).
// Stops at the first failure. Steps that need a tool this machine lacks (Lean, a screen) say so and are skipped.
import { spawnSync } from "child_process";
import fs from "fs";

const quick = process.argv.includes("--quick");
const linux = process.platform === "linux";
const has = (cmd) => spawnSync(linux || process.platform === "darwin" ? "which" : "where", [cmd], { stdio: "ignore" }).status === 0;
const skipped = [];

function run(label, cmd, args, opts = {}) {
  console.log(`\n▶ ${label}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...opts });
  if (r.status !== 0) {
    console.error(`\n✗ ${label} failed.`);
    process.exit(r.status ?? 1);
  }
}

run("No keys or private data in what you'd push", "node", ["scripts/secret-scan.mjs"]);
run("Type check", "npm", ["run", "typecheck"]);
// Lint runs once the repo has a `lint` script (it is being added separately).
if (JSON.parse(fs.readFileSync("package.json", "utf8")).scripts?.lint) run("Lint", "npm", ["run", "lint"]);
run("Tests", "npm", ["test"]);
// What ships must have no high or critical advisory; build tooling is listed but does not fail (as in CI).
run("Audit: what ships", "npm", ["audit", "--omit=dev", "--audit-level=high"]);
const dev = spawnSync("npm", ["audit"], { stdio: "inherit", shell: process.platform === "win32" });
if (dev.status !== 0) console.warn("⚠ npm audit lists advisories in build tooling (above). CI reports these as a warning.");

// Arete's code (arete/) keeps its own package.json and checks until the two apps are one: its verify runs here too.
if (fs.existsSync("arete/node_modules")) run("Arete's own verify (arete/)", "npm", ["run", "verify", ...(quick ? ["--", "--quick"] : [])], { cwd: "arete" });
else skipped.push("Arete's checks (run `npm ci` in arete/ first)");

if (!quick) {
  run("Build", "npm", ["run", "build"]);
  run("App check (built app, fake Todoist, Playwright)", "npm", ["run", "check:app"]);
  // On Linux the desktop check needs a screen: use xvfb-run when there is no display.
  if (linux && !process.env.DISPLAY) {
    if (has("xvfb-run")) run("Desktop check (Electron, virtual screen)", "xvfb-run", ["-a", "npm", "run", "check:desktop"]);
    else skipped.push("desktop check (no display and no xvfb-run)");
  } else run("Desktop check (Electron)", "npm", ["run", "check:desktop"]);

  if (has("lake")) {
    run("Lean proofs", "lake", ["build"], { cwd: "lean" });
    run("Lean worked examples", process.execPath, ["-e", `
      const { execSync } = require("child_process"); const fs = require("fs");
      const now = execSync("lake exe vectors", { cwd: "lean", maxBuffer: 1 << 28 }).toString();
      if (now !== fs.readFileSync("tests/lean-vectors.json", "utf8")) {
        console.error("tests/lean-vectors.json is out of date. Run: cd lean && lake exe vectors > ../tests/lean-vectors.json");
        process.exit(1);
      }
      const arete = execSync("lake exe arete-vectors", { cwd: "lean", maxBuffer: 1 << 28 }).toString();
      if (arete !== fs.readFileSync("arete/tests/lean-vectors.json", "utf8")) {
        console.error("arete/tests/lean-vectors.json is out of date. Run: cd lean && lake exe arete-vectors > ../arete/tests/lean-vectors.json");
        process.exit(1);
      }`]);
  } else skipped.push("Lean proofs (lake is not installed; see lean/README.md)");
}

console.log(`\n✓ verify passed${quick ? " (quick)" : ""}.`);
if (skipped.length) console.log(`  Skipped: ${skipped.join("; ")}. CI runs these.`);
