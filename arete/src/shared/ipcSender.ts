// Which pages may call Arete's main process. Every IPC handler checks the frame that sent the call: only Arete's own
// page, in its top frame, gets an answer. Anything else (a page the window was somehow navigated to, an iframe, a
// frame that has since gone) is refused, so a stray page could never read settings, keys or the database through IPC.

/** Where Arete's page is: the built file in the installed app, or the dev server's address while developing. */
export interface AppPage {
  /** file:// URL of out/renderer/index.html. */
  file: string
  /** The dev server's URL (electron-vite's ELECTRON_RENDERER_URL), only when not packaged. */
  dev?: string | null
}

/** A file URL's path, decoded, with forward slashes and (on Windows' drive letters) in one case, for comparing. */
function filePath(u: URL): string {
  let p = decodeURIComponent(u.pathname).replace(/\\/g, '/')
  if (/^\/[A-Za-z]:\//.test(p)) p = p.toLowerCase()
  return p
}

/** True when a call came from Arete's own page. `top` is whether the sending frame is the window's main frame. */
export function isAppSender(frameUrl: string | null | undefined, top: boolean, page: AppPage): boolean {
  if (!top || typeof frameUrl !== 'string' || !frameUrl) return false
  let u: URL
  try {
    u = new URL(frameUrl)
  } catch {
    return false
  }
  if (page.dev) {
    try {
      const d = new URL(page.dev)
      if ((d.protocol === 'http:' || d.protocol === 'https:') && u.origin === d.origin) return true
    } catch {
      /* a broken dev URL never matches */
    }
  }
  if (u.protocol !== 'file:' || u.host) return false
  let f: URL
  try {
    f = new URL(page.file)
  } catch {
    return false
  }
  return f.protocol === 'file:' && filePath(u) === filePath(f)
}
