// 5.16 The desktop app's safety settings, checked in the source so a new window or a new link can't quietly drop them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { CSP } from "../server/app";

const read = (f: string) => fs.readFileSync(f, "utf8");
const filesIn = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? filesIn(path.join(dir, d.name)) : /\.(ts|tsx|mjs|cjs|js)$/.test(d.name) ? [path.join(dir, d.name)] : []);

/** The text of the object literal passed to each `new BrowserWindow(`. */
function windowOptions(src: string): string[] {
  const out: string[] = [];
  for (let i = src.indexOf("new BrowserWindow("); i >= 0; i = src.indexOf("new BrowserWindow(", i + 1)) {
    const start = src.indexOf("{", i);
    let depth = 0, j = start;
    for (; j < src.length; j++) { if (src[j] === "{") depth++; else if (src[j] === "}" && --depth === 0) break; }
    out.push(src.slice(start, j + 1));
  }
  return out;
}

const electronFiles = filesIn("electron");

test("every window is sandboxed and isolated, with no Node in the page", () => {
  let windows = 0;
  for (const f of electronFiles) {
    for (const opts of windowOptions(read(f))) {
      windows++;
      const where = `${f}: ${opts.slice(0, 80)}…`;
      const prefs = opts.match(/webPreferences:\s*\{[^}]*\}/)?.[0];
      assert.ok(prefs, `a window without webPreferences in ${where}`);
      assert.match(prefs, /contextIsolation:\s*true/, `contextIsolation isn't on in ${where}`);
      assert.match(prefs, /sandbox:\s*true/, `sandbox isn't on in ${where}`);
      assert.doesNotMatch(prefs, /nodeIntegration(InWorker|InSubFrames)?:\s*true/, `Node is turned on in a page in ${where}`);
      assert.doesNotMatch(prefs, /webSecurity:\s*false|allowRunningInsecureContent:\s*true|experimentalFeatures:\s*true|webviewTag:\s*true/, `a safety setting is off in ${where}`);
      // Nothing spread in after them could switch them back off.
      assert.doesNotMatch(opts.slice(opts.indexOf("webPreferences")), /\.\.\./, `something is spread over webPreferences in ${where}`);
    }
  }
  assert.ok(windows >= 7, `found only ${windows} windows: is the scan still finding them?`);
});

test("links only leave Praxis through the allow-list", () => {
  // Arete's engine (server/arete.ts) is handed the opener electron/main.ts gives it, electron/open.ts's, and no other.
  const handedOn: Record<string, RegExp> = { [path.join("server", "arete.ts")]: /openExternal: o\.openLink \?\? /g };
  for (const f of [...electronFiles, ...filesIn("server")]) {
    if (f === path.join("electron", "open.ts")) continue;
    const text = handedOn[f] ? read(f).replace(handedOn[f], "") : read(f);
    assert.doesNotMatch(text, /shell\s*\.\s*openExternal|\bopenExternal\s*:|shell\s*\.\s*openPath/, `${f} opens links itself: use openExternal from electron/open.ts`);
  }
  assert.match(read(path.join("electron", "main.ts")), /openLink: \(url\) => openExternal\(url, log\)/, "Arete's engine opens links through electron/open.ts");
  assert.match(read(path.join("electron", "open.ts")), /safeExternalUrl\(/);
});

test("every page is served with a strict Content Security Policy", () => {
  const rules = Object.fromEntries(CSP.split(/;\s*/).map((r) => { const [k, ...v] = r.split(/\s+/); return [k, v]; }));
  assert.deepEqual(rules["script-src"], ["'self'"]);
  assert.deepEqual(rules["object-src"], ["'none'"]);
  assert.deepEqual(rules["frame-ancestors"], ["'none'"]);
  assert.ok(rules["default-src"]?.includes("'self'"));
  for (const [k, v] of Object.entries(rules)) {
    assert.ok(!v.includes("'unsafe-eval'"), `${k} allows eval`);
    assert.ok(!v.some((s) => s === "*" || s === "http:" || s === "https:"), `${k} allows any site`);
    if (k !== "style-src") assert.ok(!v.includes("'unsafe-inline'"), `${k} allows inline code`);
  }
  assert.match(read(path.join("server", "app.ts")), /"Content-Security-Policy":\s*CSP/);
});

test("the installed app's Electron fuses stay locked down", () => {
  const fuses = JSON.parse(read("package.json")).build.electronFuses;
  assert.deepEqual(fuses, {
    runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true, grantFileProtocolExtraPrivileges: false,
  });
  assert.notEqual(JSON.parse(read("package.json")).build.asar, false, "the fuses need the app packed in app.asar");
});

test("the Mac app (5.19) gets the same fuses and a signature it can start with", () => {
  const build = JSON.parse(read("package.json")).build;
  // The fuses are set once, at the top of the build, so the Mac and Windows apps share them.
  assert.equal(build.mac?.electronFuses, undefined);
  // Apple Silicon only runs signed code: unsigned (null) would not open at all. Ad hoc ("-") until there is a Developer ID.
  assert.equal(build.mac?.identity, "-");
  assert.deepEqual(build.mac?.target, [{ target: "dmg", arch: ["arm64"] }]);
});
