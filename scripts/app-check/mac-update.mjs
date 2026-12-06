// 6.5 The Mac self-update, end to end, on a Mac: the packaged app (release/mac-arm64/Praxis.app) is "installed" in a
// folder of its own, a stand-in for GitHub on 127.0.0.1 offers a newer version (the same app with the next patch
// version, re-signed ad hoc and zipped with ditto, exactly as the release zips it), and the installed copy must download
// it, check it, quit, swap it in and open it again. Then a second offer whose checksum is wrong must leave it alone.
// Run: npm run build && npx electron-builder --mac --dir --publish never && npm run check:mac-update
import { spawn, spawnSync } from "child_process";
import { createHash } from "crypto";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";

if (process.platform !== "darwin") { console.log("The Mac update check runs on a Mac only."); process.exit(0); }
const PKG = JSON.parse(fs.readFileSync("package.json", "utf8"));
const NAME = PKG.build.productName;
const built = path.join("release", `mac-${process.arch}`, `${NAME}.app`);
const [a, b, c] = PKG.version.split(".").map(Number);
const NEXT = `${a}.${b}.${c + 1}`;
let fail = false;
const check = async (name, fn) => {
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { fail = true; console.log(`  ✗ ${name}\n      ${e.message}`); }
};
const sh = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.trim();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
console.log(`Praxis ${PKG.version} → ${NEXT}: the Mac updates itself (${built})`);
if (!fs.existsSync(built)) { console.log(`  ✗ no packaged app at ${built}`); process.exit(1); }

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "praxis-mac-update-")));
const installed = path.join(root, "Applications", `${NAME}.app`);
const data = path.join(root, "data");
fs.mkdirSync(path.dirname(installed), { recursive: true });
fs.mkdirSync(data);
fs.writeFileSync(path.join(data, "desktop.json"), JSON.stringify({ edgeStrip: false, openAtLogin: false }));
fs.writeFileSync(path.join(data, "praxis.config.json"), JSON.stringify({ configVersion: 2, wallpaper: { enabled: false }, reminders: { style: "overlay", sound: false } }));
sh("ditto", [built, installed]);
const version = () => sh("plutil", ["-extract", "CFBundleShortVersionString", "raw", "-o", "-", path.join(installed, "Contents", "Info.plist")]);

// The "new version": the same app, renumbered and signed again (ad hoc), zipped as release.yml zips it.
const fresh = path.join(root, "build", `${NAME}.app`);
fs.mkdirSync(path.dirname(fresh));
sh("ditto", [built, fresh]);
for (const key of ["CFBundleShortVersionString", "CFBundleVersion"]) sh("plutil", ["-replace", key, "-string", NEXT, path.join(fresh, "Contents", "Info.plist")]);
sh("codesign", ["--force", "--deep", "--sign", "-", fresh]);
const zip = path.join(root, `${NAME}-${NEXT}-arm64.zip`);
sh("ditto", ["-c", "-k", "--keepParent", fresh, zip]);
const bytes = fs.readFileSync(zip);
const sha = createHash("sha256").update(bytes).digest("hex");

let digest = `sha256:${sha}`, downloads = 0;
const server = http.createServer((req, res) => {
  const base = `http://127.0.0.1:${server.address().port}`;
  if (req.url === "/latest") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ tag_name: `v${NEXT}`, html_url: `${base}/release`, assets: [
      { name: `${NAME}-${NEXT}-arm64.dmg`, browser_download_url: `${base}/dmg`, digest: null, size: 1 },
      { name: `${NAME}-${NEXT}-arm64.zip`, browser_download_url: `${base}/zip`, digest, size: bytes.length },
    ] }));
  }
  if (req.url === "/zip") { downloads++; res.setHeader("Content-Length", bytes.length); return res.end(bytes); }
  res.statusCode = 404; res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const FEED = `http://127.0.0.1:${server.address().port}/latest`;
const PORT = 4796;
const env = { ...process.env, PRAXIS_USER_DATA: data, PRAXIS_ARETE_DATA: path.join(root, "no-arete"), PRAXIS_PORT: String(PORT), PRAXIS_UPDATE_FEED: FEED, TODOIST_TOKEN: "check", TODOIST_BASE: "http://127.0.0.1:9" };
delete env.PRAXIS_NO_UPDATES;
const exe = path.join(installed, "Contents", "MacOS", NAME);
const log = () => { try { return fs.readFileSync(path.join(data, "praxis.log"), "utf8"); } catch { return ""; } };
const running = () => spawnSync("pgrep", ["-f", exe]).status === 0;
const stopAll = async () => { spawnSync("pkill", ["-9", "-f", exe]); await sleep(1000); };
let out = "";
const start = () => {
  const p = spawn(exe, ["--hidden"], { env, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", (x) => (out += x)); p.stderr.on("data", (x) => (out += x));
  return p;
};

await check(`the installed copy downloads ${NEXT}, checks it, swaps it in and opens again`, async () => {
  const first = start();
  const t0 = Date.now();
  while (first.exitCode === null && first.signalCode === null) {
    if (Date.now() - t0 > 120_000) throw new Error("Praxis didn't quit to update within 2 minutes");
    await sleep(500);
  }
  if (downloads !== 1) throw new Error(`the zip was downloaded ${downloads} times`);
  for (;;) {
    if (version() === NEXT && /swapped in the new copy/.test(log())) break;
    if (Date.now() - t0 > 180_000) throw new Error(`still ${version()} after 3 minutes`);
    await sleep(500);
  }
  sh("codesign", ["--verify", "--deep", "--strict", installed]);
  for (;;) {
    if (running()) break;
    if (Date.now() - t0 > 180_000) throw new Error("the new copy wasn't opened again");
    await sleep(500);
  }
  if (fs.readdirSync(os.tmpdir()).some((f) => f === `praxis-update-${NEXT}`)) throw new Error("the update folder was left behind");
});
await stopAll();

await check("a download that doesn't match GitHub's checksum is never installed", async () => {
  // Back to the old copy, and offer the new one with a wrong checksum: Praxis must keep running, unchanged.
  fs.rmSync(installed, { recursive: true, force: true });
  sh("ditto", [built, installed]);
  digest = `sha256:${"0".repeat(64)}`;
  const before = downloads;
  const p = start();
  const t0 = Date.now();
  while (downloads === before || !/update failed/.test(log())) {
    if (p.exitCode !== null) throw new Error(`Praxis quit (exit code ${p.exitCode})`);
    if (Date.now() - t0 > 120_000) throw new Error("no failed update in the log within 2 minutes");
    await sleep(500);
  }
  await sleep(2000);
  if (p.exitCode !== null) throw new Error("Praxis quit after the failed download");
  if (version() !== PKG.version) throw new Error(`the installed copy is now ${version()}`);
  if (!/doesn't match GitHub's checksum/.test(log())) throw new Error("the log doesn't say why");
});
await stopAll();

server.close();
if (fail) console.log(`\nLog:\n${log().slice(-3000)}\n\nApp output:\n${out.slice(-3000)}`);
try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
console.log(fail ? "\nMac update checks failed." : "\nAll Mac update checks passed.");
process.exit(fail ? 1 : 0);
