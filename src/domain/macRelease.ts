// 5.19 Mac copies of Praxis are unsigned, so Apple's updater (Squirrel.Mac, which checks the new copy is signed by the
// same developer) can't update them. Praxis reads the latest release from GitHub instead. 6.5: when the release carries
// the app as a zip (with GitHub's sha256 of it), Praxis downloads, checks and swaps it in itself (electron/macUpdate.ts);
// otherwise it says a new version is out, with a link to the Mac download. These are the pure parts: reading GitHub's
// answer (checked with Valibot, as all outside data is) and comparing versions.
import * as v from "valibot";
import { check, type Checked } from "./validate";

/** Where Praxis asks for the latest release. Drafts and prereleases are never returned here. */
export const LATEST_RELEASE_URL = "https://api.github.com/repos/Quasician/praxis/releases/latest";

/** The release checks' stand-in for GitHub (PRAXIS_UPDATE_FEED) serves on this machine only. */
export const LOCAL_FEED = /^http:\/\/127\.0\.0\.1:\d+\//;

function schema(local: boolean) {
  const url = v.pipe(v.string(), v.url(), v.check((u) => u.startsWith("https://github.com/") || (local && LOCAL_FEED.test(u)), "a GitHub link"));
  const Asset = v.object({
    name: v.string(),
    browser_download_url: url,
    // GitHub's own checksum of the file, "sha256:<hex>" (assets uploaded before mid-2025 have none).
    digest: v.fallback(v.nullish(v.string()), null),
    size: v.fallback(v.nullish(v.number()), null),
  });
  return v.object({
    tag_name: v.pipe(v.string(), v.regex(/^v?\d+\.\d+\.\d+$/)),
    html_url: url,
    assets: v.fallback(v.array(v.fallback(v.nullable(Asset), null)), []),
  });
}
const Release = schema(false), LocalRelease = schema(true);

/** The app itself, zipped, for Praxis to swap in (6.5). */
export interface MacZip {
  url: string;
  /** GitHub's sha256 of the zip, lowercase hex: the download must match it. */
  sha256: string;
  /** Bytes, when GitHub says. */
  size?: number | undefined;
}

export interface MacRelease {
  version: string;
  /** The Apple Silicon disk image when the release has one, otherwise the release's page. */
  url: string;
  /** Present only when the release carries the Apple Silicon zip with a checksum: then Praxis can update itself. */
  zip?: MacZip;
}

/** The latest release as GitHub describes it, or why it couldn't be read. `local` also accepts the release checks' stand-in. */
export function readLatestRelease(data: unknown, local = false): Checked<MacRelease> {
  const r = check(local ? LocalRelease : Release, data);
  if (!r.ok) return r;
  const version = r.value.tag_name.replace(/^v/, "");
  const dmg = r.value.assets.find((a) => a !== null && /-arm64\.dmg$/.test(a.name));
  // The zip must be this version's, so a stray file from another release is never installed as this one.
  const zipAsset = r.value.assets.find((a) => a !== null && a.name.endsWith(`-${version}-arm64.zip`));
  const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(zipAsset?.digest ?? "")?.[1]?.toLowerCase();
  const zip: MacZip | undefined = zipAsset && sha256
    ? { url: zipAsset.browser_download_url, sha256, ...(zipAsset.size != null && zipAsset.size > 0 ? { size: zipAsset.size } : {}) }
    : undefined;
  return { ok: true, value: { version, url: dmg?.browser_download_url ?? r.value.html_url, ...(zip ? { zip } : {}) } };
}

function parts(version: string): [number, number, number] {
  const [a = 0, b = 0, c = 0] = version.split(".").map((x) => Number.parseInt(x, 10) || 0);
  return [a, b, c];
}

/** Whether `latest` is a later version than `current` (both like 5.19.0). */
export function isNewer(latest: string, current: string): boolean {
  const l = parts(latest), c = parts(current);
  for (let i = 0; i < 3; i++) {
    const a = l[i] ?? 0, b = c[i] ?? 0;
    if (a !== b) return a > b;
  }
  return false;
}
