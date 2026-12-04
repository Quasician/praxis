// 0.33: Mac copies of Arete are unsigned, and an unsigned Mac app can't update itself. Instead Arete reads the latest
// release from GitHub, and when it is newer than this copy it says so, with a link to the Mac download. These are the
// pure parts: reading GitHub's answer (checked with Valibot, as all outside data is) and comparing versions.
import * as v from 'valibot'
import { describeIssues, type Checked } from './validate.ts'

/** Where Arete asks for the latest release. Drafts and prereleases are never returned here. */
export const LATEST_RELEASE_URL = 'https://api.github.com/repos/Quasician/arete/releases/latest'

const githubUrl = v.pipe(v.string(), v.url(), v.startsWith('https://github.com/'))

const Release = v.object({
  tag_name: v.pipe(v.string(), v.regex(/^v?\d+\.\d+\.\d+$/)),
  html_url: githubUrl,
  assets: v.fallback(
    v.array(v.fallback(v.nullable(v.object({ name: v.string(), browser_download_url: githubUrl })), null)),
    []
  )
})

export interface MacRelease {
  version: string
  /** The Apple Silicon disk image when the release has one, otherwise the release's page. */
  url: string
}

/** The latest release as GitHub describes it, or why it couldn't be read. */
export function readLatestRelease(data: unknown): Checked<MacRelease> {
  const r = v.safeParse(Release, data)
  if (!r.success) return { ok: false, error: describeIssues(r.issues) }
  const dmg = r.output.assets.find((a) => a !== null && /-arm64\.dmg$/.test(a.name))
  return { ok: true, value: { version: r.output.tag_name.replace(/^v/, ''), url: dmg?.browser_download_url ?? r.output.html_url } }
}

function parts(version: string): [number, number, number] {
  const [a = 0, b = 0, c = 0] = version.split('.').map((x) => Number.parseInt(x, 10) || 0)
  return [a, b, c]
}

/** Whether `latest` is a later version than `current` (both like 0.33.0). */
export function isNewer(latest: string, current: string): boolean {
  const l = parts(latest)
  const c = parts(current)
  for (let i = 0; i < 3; i++) {
    const a = l[i] ?? 0
    const b = c[i] ?? 0
    if (a !== b) return a > b
  }
  return false
}
