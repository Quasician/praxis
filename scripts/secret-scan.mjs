// `npm run secrets`: no key, token or private data file may reach GitHub (both repos are public).
//   node scripts/secret-scan.mjs              the tracked files now, plus every commit not yet on GitHub
//   node scripts/secret-scan.mjs --history    every commit on every branch (CI, with the full history fetched)
//   node scripts/secret-scan.mjs --pre-push   what `git push` is about to send (the hook in .githooks/pre-push)
// A hit prints where it is and a fingerprint, never the value. A made-up value in a test that looks real goes in
// .secret-scan-allow as its fingerprint and why; never allow a real key, remove it and replace the key instead.
// GitHub's own push protection is on for both repos too; this adds the shapes it doesn't know (Todoist, Withings…).
import { spawnSync } from "child_process";
import { createHash } from "crypto";
import fs from "fs";

const RULES = [
  ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{16,}/g],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g],
  ["OpenAI-style key", /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/g],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["Google key", /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  // Todoist tokens are 40 hex characters; Withings and others use 32 to 64. Hashes in lock files, CI pins and
  // commit ids look the same, so lines that say what they are (sha, integrity, uses:, commit…) are left alone.
  ["Hex token", /(?<![0-9a-fA-F])[0-9a-f]{32,64}(?![0-9a-fA-F])/g, /sha|integrity|uses:|commit|hash|digest|\brev\b|checksum|blockmap|fingerprint|[0-9a-f]{65}/i],
  ["Key in code", /(?:token|secret|api[_-]?key|apikey|password|passwd|client[_-]?secret|access[_-]?token|refresh[_-]?token|bearer)["']?\s*[:=]\s*["'`]([A-Za-z0-9_\-.+/=]{20,})["'`]/gi],
  ["Bearer header", /\bBearer\s+([A-Za-z0-9_\-.=]{24,})/g],
];
// Files that are personal data or secrets by their name alone.
const BAD_FILE = /(^|\/)(\.env(\.(?!example$)[^/]*)?|[^/]*\.sqlite(-wal|-shm|-journal)?|praxis\.config(\.[^/]*)?\.json|praxis-keys\.json|praxis-claim\.json|arete-owner\.json|habit-ticks\.json|[^/]*\.(pem|p12|pfx|key)|id_(rsa|ed25519|ecdsa)[^/]*)$/i;
// Generated or vendored files full of hashes.
const SKIP_FILE = /(^|\/)(package-lock\.json|lake-manifest\.json|lean-vectors\.json|\.secret-scan-allow)$|\.(png|jpe?g|gif|ico|icns|woff2?|wasm|zip|gz)$/i;

const allow = new Set();
const allowFile = fs.existsSync(".secret-scan-allow") ? fs.readFileSync(".secret-scan-allow", "utf8") : "";
for (const line of allowFile.split("\n")) { const f = line.trim().split(/\s+/)[0]; if (f && !f.startsWith("#")) allow.add(f); }

const fingerprint = (v) => createHash("sha256").update(v).digest("hex").slice(0, 16);
const hits = new Map();

function scanLine(text, where) {
  if (text.length > 4000) text = text.slice(0, 4000);
  for (const [name, re, skip] of RULES) {
    if (skip && skip.test(text)) continue;
    for (const m of text.matchAll(re)) {
      const value = m[1] ?? m[0];
      const fp = fingerprint(value);
      if (allow.has(fp) || hits.has(fp)) continue;
      hits.set(fp, `${where}: ${name} (fingerprint ${fp})`);
    }
  }
}

function git(args) {
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
}

const badFiles = new Set();
function scanPatch(args) {
  let commit = "", file = "", n = 0;
  for (const line of git(["log", "-p", "--no-color", "--no-ext-diff", "--format=@@COMMIT %h", ...args]).split("\n")) {
    if (line.startsWith("@@COMMIT ")) { commit = line.slice(9); continue; }
    if (line.startsWith("+++ ")) { file = line.slice(6); if (BAD_FILE.test(file)) badFiles.add(`${file} (in ${commit})`); continue; }
    if (line.startsWith("@@ ")) { n = Number(/\+(\d+)/.exec(line)?.[1] ?? 0) - 1; continue; }
    if (line.startsWith("-")) continue;
    n++;
    if (!line.startsWith("+") || SKIP_FILE.test(file)) continue;
    scanLine(line, `${file}:${n} (commit ${commit})`);
  }
}

function scanTree() {
  for (const file of git(["ls-files", "-z"]).split("\0").filter(Boolean)) {
    if (BAD_FILE.test(file)) badFiles.add(file);
    if (SKIP_FILE.test(file) || !fs.existsSync(file) || fs.statSync(file).size > 2_000_000) continue;
    const text = fs.readFileSync(file, "utf8");
    if (text.includes("\0")) continue;
    text.split("\n").forEach((line, i) => scanLine(line, `${file}:${i + 1}`));
  }
}

const mode = process.argv[2];
if (mode === "--history") scanPatch(["--all"]);
else if (mode === "--pre-push") {
  // git hands the hook "<local ref> <local sha> <remote ref> <remote sha>" lines on stdin.
  const zero = /^0+$/;
  for (const line of fs.readFileSync(0, "utf8").split("\n")) {
    const [, local, , remote] = line.trim().split(/\s+/);
    if (!local || zero.test(local)) continue;
    scanPatch(remote && !zero.test(remote) ? [`${remote}..${local}`] : [local, "--not", "--remotes"]);
  }
} else {
  scanTree();
  scanPatch(["HEAD", "--not", "--remotes"]);
}

if (hits.size || badFiles.size) {
  console.error("✗ Something that looks like a key or private data would reach GitHub:");
  for (const f of badFiles) console.error(`  ${f}: a file that holds secrets or personal data must never be committed`);
  for (const h of hits.values()) console.error(`  ${h}`);
  console.error("Remove it from the commit (and rotate the key if it is real). A made-up test value: add its fingerprint to .secret-scan-allow with why.");
  process.exit(1);
}
console.log("✓ No keys, tokens or private data files found.");
