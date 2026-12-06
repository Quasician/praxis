// 6.4 The Mac copy updates itself (the rules and the swap script are in src/domain/macUpdate.ts). Praxis is unsigned, so
// Apple's updater won't take it; this does what that updater does, in plain steps. Every step checks before the next:
// the download must match GitHub's sha256, the unpacked app must be Praxis (same bundle id) at the version GitHub named,
// with its signature intact, and nothing in Applications is touched until Praxis has quit. If any step fails, Praxis
// says a new version is out, as before 6.4, and you download it yourself.
import { execFile, spawn } from "child_process";
import { createHash } from "crypto";
import { net } from "electron";
import fs from "fs";
import os from "os";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { promisify } from "util";
import type { MacRelease, MacZip } from "../src/domain/macRelease";
import { bundleOf, cantReplace, swapScript } from "../src/domain/macUpdate";

const run = promisify(execFile);
const MAX_BYTES = 1024 * 1024 * 1024; // a Praxis zip is ~130 MB; anything near a gigabyte is not Praxis

export interface Prepared {
  version: string;
  /** The installed bundle that will be replaced. */
  app: string;
  /** The checked new bundle. */
  fresh: string;
  /** The update folder (download, unpacked copy, the old copy during the swap). */
  dir: string;
}

/** The installed bundle when this copy can replace itself, or why not. */
export function replaceable(execPath = process.execPath): { app: string } | { why: string } {
  const app = bundleOf(execPath);
  const why = cantReplace(app);
  if (why || !app) return { why: why ?? "no app bundle" };
  try {
    fs.accessSync(path.dirname(app), fs.constants.W_OK);
    fs.accessSync(app, fs.constants.W_OK);
  } catch {
    return { why: `this account can't change ${path.dirname(app)}` };
  }
  return { app };
}

async function plist(bundle: string, key: string): Promise<string> {
  const { stdout } = await run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", path.join(bundle, "Contents", "Info.plist")]);
  return stdout.trim();
}

async function download(zip: MacZip, file: string): Promise<void> {
  if (zip.size !== undefined && zip.size > MAX_BYTES) throw new Error("the download is larger than Praxis could be");
  const res = await net.fetch(zip.url);
  if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`);
  const hash = createHash("sha256");
  let bytes = 0;
  const body = Readable.fromWeb(res.body as import("stream/web").ReadableStream<Uint8Array>);
  body.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    hash.update(chunk);
    if (bytes > MAX_BYTES) body.destroy(new Error("the download is larger than Praxis could be"));
  });
  await pipeline(body, fs.createWriteStream(file));
  if (zip.size !== undefined && bytes !== zip.size) throw new Error(`the download is ${bytes} bytes, not ${zip.size}`);
  if (hash.digest("hex") !== zip.sha256) throw new Error("the download doesn't match GitHub's checksum");
}

/**
 * Downloads and checks the new version, ready to swap in. Throws with a plain reason when any check fails; the update
 * folder is removed then, so a failed attempt leaves nothing behind.
 */
export async function prepare(release: MacRelease, app: string, log: (...a: unknown[]) => void): Promise<Prepared> {
  const zip = release.zip;
  if (!zip) throw new Error("this release has no Mac zip");
  const dir = path.join(os.tmpdir(), `praxis-update-${release.version}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  try {
    const file = path.join(dir, "Praxis.zip");
    log("update: downloading", release.version);
    await download(zip, file);
    const unpacked = path.join(dir, "new");
    await run("/usr/bin/ditto", ["-x", "-k", file, unpacked]);
    fs.rmSync(file, { force: true });
    const fresh = path.join(unpacked, path.basename(app));
    if (!fs.existsSync(fresh)) throw new Error(`the zip has no ${path.basename(app)}`);
    const [id, newId, version] = await Promise.all([plist(app, "CFBundleIdentifier"), plist(fresh, "CFBundleIdentifier"), plist(fresh, "CFBundleShortVersionString")]);
    if (id !== newId) throw new Error("the download isn't Praxis");
    if (version !== release.version) throw new Error(`the download is version ${version}, not ${release.version}`);
    // Apple Silicon refuses to start an app whose signature (ad hoc, here) doesn't hold, so check before swapping it in.
    await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", fresh]);
    await run("/usr/bin/xattr", ["-dr", "com.apple.quarantine", fresh]).catch(() => undefined);
    log("update: ready", release.version);
    return { version: release.version, app, fresh, dir };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

/** Starts the swap: a detached script that waits for Praxis to quit, then swaps the bundle (and reopens it if asked). Quit right after. */
export function startSwap(p: Prepared, relaunch: boolean, logFile: string): void {
  const script = path.join(p.dir, "swap.sh");
  fs.writeFileSync(script, swapScript({ pid: process.pid, app: p.app, fresh: p.fresh, old: path.join(p.dir, "old.app"), dir: p.dir, log: logFile, relaunch }), { mode: 0o700 });
  spawn("/bin/bash", [script], { detached: true, stdio: "ignore" }).unref();
}
