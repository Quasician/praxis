// 5.16 The packaged-app check: the app exactly as the installer ships it (release/win-unpacked on Windows, made with
// `electron-builder --dir`), with its Electron fuses set. Checks the fuses are what package.json asks for, that the app
// still starts with them (asar integrity, app.asar only) and serves its pages with the Content Security Policy, and that
// it can't be turned into a plain Node runtime.
// Run: npm run build && npx electron-builder --win --dir --publish never && npm run check:packaged
//      (on Linux: --linux --dir, under xvfb-run; on a Mac, 5.19: --mac --dir, which checks release/mac-arm64/Praxis.app).
import fuses from "@electron/fuses";
import { spawn, spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

const { getCurrentFuseWire, FuseV1Options } = fuses;
const FuseState = { DISABLE: 48, ENABLE: 49 }; // the bytes in the fuse wire: "0" and "1"

const PKG = JSON.parse(fs.readFileSync("package.json", "utf8"));
const isWin = process.platform === "win32", isMac = process.platform === "darwin";
const macApp = path.join("release", `mac-${process.arch}`, `${PKG.build.productName}.app`);
const exe = process.argv[2] || (isWin ? path.join("release", "win-unpacked", `${PKG.build.productName}.exe`)
  : isMac ? path.join(macApp, "Contents", "MacOS", PKG.build.productName)
  : path.join("release", "linux-unpacked", PKG.name));
// On a Mac the fuses live in the Electron framework inside the .app, which @electron/fuses finds from the .app's path.
const fuseTarget = isMac && !process.argv[2] ? macApp : exe;
const PORT = 4795, BASE = `http://localhost:${PORT}`;
let fail = false;
const check = async (name, fn) => {
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { fail = true; console.log(`  ✗ ${name}\n      ${e.message}`); }
};
console.log(`Praxis ${PKG.version}: packaged app checks (${exe})`);
if (!fs.existsSync(exe)) { console.log(`  ✗ no packaged app at ${exe}`); process.exit(1); }

const NAMES = { runAsNode: "RunAsNode", enableCookieEncryption: "EnableCookieEncryption", enableNodeOptionsEnvironmentVariable: "EnableNodeOptionsEnvironmentVariable",
  enableNodeCliInspectArguments: "EnableNodeCliInspectArguments", enableEmbeddedAsarIntegrityValidation: "EnableEmbeddedAsarIntegrityValidation",
  onlyLoadAppFromAsar: "OnlyLoadAppFromAsar", grantFileProtocolExtraPrivileges: "GrantFileProtocolExtraPrivileges" };
await check("the fuses are set as package.json asks", async () => {
  const wire = await getCurrentFuseWire(fuseTarget);
  const wrong = Object.entries(PKG.build.electronFuses).filter(([k, want]) => {
    const state = wire[FuseV1Options[NAMES[k]]];
    return state !== (want ? FuseState.ENABLE : FuseState.DISABLE);
  }).map(([k]) => k);
  if (wrong.length) throw new Error(`not as asked: ${wrong.join(", ")}`);
});

// On a Mac the app must carry a valid signature (ad hoc, "-") or Apple Silicon refuses to start it at all.
if (isMac && !process.argv[2]) {
  await check("the Mac app is signed (ad hoc) and its signature holds", async () => {
    const r = spawnSync("codesign", ["--verify", "--deep", "--strict", macApp], { encoding: "utf8" });
    if (r.status !== 0) throw new Error((r.stderr || r.stdout || "codesign failed").trim().split("\n").slice(0, 2).join(" | "));
  });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "praxis-packaged-"));
fs.writeFileSync(path.join(dir, "desktop.json"), JSON.stringify({ edgeStrip: false, openAtLogin: false }));
fs.writeFileSync(path.join(dir, "praxis.config.json"), JSON.stringify({ configVersion: 2, wallpaper: { enabled: false }, reminders: { style: "overlay", sound: false } }));
// PRAXIS_ARETE_DATA: look-only copies Arete's data from here, never from an Arete installed on this machine.
const env = { ...process.env, PRAXIS_USER_DATA: dir, PRAXIS_ARETE_DATA: path.join(dir, "no-arete"), PRAXIS_PORT: String(PORT), PRAXIS_NO_UPDATES: "1", TODOIST_TOKEN: "check", TODOIST_BASE: "http://127.0.0.1:9" };

// With the fuse off, the app ignores ELECTRON_RUN_AS_NODE and starts as itself (and is stopped after a few seconds).
await check("it can't be run as plain Node", async () => {
  const r = spawnSync(exe, ["-e", "process.stdout.write('ran-as-node'); process.exit(0)"], { env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", timeout: 8000 });
  if ((r.stdout || "").includes("ran-as-node")) throw new Error("ELECTRON_RUN_AS_NODE still turns the app into Node");
  if (isWin && r.pid) spawnSync("taskkill", ["/pid", String(r.pid), "/T", "/F"]);
  // Elsewhere the timeout only asks it to stop; make sure it's gone, so the start below is the only Praxis.
  else if (r.pid) try { process.kill(r.pid, "SIGKILL"); } catch { /* already gone */ }
});
// What that stopped copy wrote on its way out (a pipe closed under it on a Mac) isn't the real start's business.
await new Promise((res) => setTimeout(res, 1000));
fs.rmSync(path.join(dir, "errors.log"), { force: true });

const app = spawn(exe, [...(process.platform === "linux" ? ["--no-sandbox"] : []), "--hidden"], {
  env, stdio: ["ignore", "pipe", "pipe"],
});
let out = "";
app.stdout.on("data", (b) => (out += b)); app.stderr.on("data", (b) => (out += b));

await check("the packaged app starts and serves its page with the Content Security Policy", async () => {
  const t0 = Date.now();
  for (;;) {
    try { const r = await fetch(`${BASE}/api/status`, { headers: { "X-Planner": "1" } }); if (r.ok) break; } catch { /* not yet */ }
    if (app.exitCode !== null) throw new Error(`the app quit (exit code ${app.exitCode})`);
    if (Date.now() - t0 > 60_000) throw new Error("the app's server didn't answer within 60 s");
    await new Promise((r) => setTimeout(r, 500));
  }
  const page = await fetch(BASE);
  const csp = page.headers.get("content-security-policy") || "";
  if (!page.ok || !(await page.text()).includes('id="root"')) throw new Error(`the page didn't load (${page.status})`);
  if (!/script-src 'self'/.test(csp)) throw new Error(`no Content Security Policy on the page: "${csp}"`);
});

await check("nothing went wrong while it started", async () => {
  await new Promise((r) => setTimeout(r, 4000));
  const d = await (await fetch(`${BASE}/api/diagnostics`, { headers: { "X-Planner": "1" } })).json();
  if (d.errors?.count) throw new Error(d.errors.last.join("\n      "));
});

// The combined app: Arete's engine is off as released (not even loaded), and with the look-only setting it opens Arete's
// database from inside the package (sql.js and its wasm file in app.asar) and answers reads, refusing changes.
await check("Arete's engine is off as released, and look-only opens its data from inside the package", async () => {
  const H = { "X-Planner": "1", "Content-Type": "application/json" };
  const op = async (name, args) => {
    const r = await fetch(`${BASE}/api/arete/op/${name}`, { method: "POST", headers: H, body: JSON.stringify({ args }) });
    return { status: r.status, body: await r.json() };
  };
  const mode = async () => (await (await fetch(`${BASE}/api/arete/engine`, { headers: H })).json()).mode;
  if (await mode() !== "off") throw new Error("the engine isn't off by default");
  if ((await op("appInfo", [])).status !== 404) throw new Error("the engine answered while off");
  if (["arete", "arete-look"].some((f) => fs.existsSync(path.join(dir, f)))) throw new Error("an Arete data folder appeared while the engine was off");
  const set = await fetch(`${BASE}/api/config/patch`, { method: "POST", headers: H, body: JSON.stringify({ set: { combined: "look" }, unset: [] }) });
  if (!set.ok) throw new Error(`couldn't turn on look-only (${set.status})`);
  if (await mode() !== "look") throw new Error("the look-only setting didn't take");
  const info = await op("appInfo", []);
  if (info.status !== 200 || info.body.value?.version !== PKG.version || info.body.value?.packaged !== true) throw new Error(`appInfo answered ${info.status} ${JSON.stringify(info.body)}`);
  const list = await op("listWeights", ["2026-11-01", "2026-12-31"]);
  if (list.status !== 200 || !Array.isArray(list.body.value)) throw new Error(`listWeights answered ${list.status} ${JSON.stringify(list.body)}`);
  if ((await op("addWeight", [{ date: "2026-12-01", kg: 80.5 }])).status !== 403) throw new Error("look-only let a change through");
  if (!fs.existsSync(path.join(dir, "arete-look", "arete.sqlite"))) throw new Error("no arete-look/arete.sqlite in the data folder");
});

if (isWin) spawnSync("taskkill", ["/pid", String(app.pid), "/T", "/F"]); else app.kill("SIGKILL");
await new Promise((r) => setTimeout(r, 1000));
try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold a file */ }
if (fail && out) console.log("\nApp output:\n" + out.slice(-3000));
console.log(fail ? "\nPackaged app checks failed." : "\nAll packaged app checks passed.");
process.exit(fail ? 1 : 0);
