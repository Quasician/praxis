// Updates from GitHub releases, the same way Praxis does: checks every half hour and whenever you come back to the
// window, downloads in the background, then installs right away if Arete is out of sight (minimized) or asks
// "Restart now / Later" if you're using it. "Later" installs it the next time you quit. The window's sidebar shows the
// download and a restart button too.
//
// On a Mac (0.33) Arete is unsigned, and macOS only lets a signed app replace itself. So the Mac copy only looks: it
// reads the latest release from GitHub on the same schedule, and when it is newer says so, with a Download button
// that opens the Mac disk image in the browser. You drag the new Arete into Applications over the old one.
import { log } from './log.ts'
import { app, dialog, net, shell, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateStatus } from '../shared/types.ts'
import { isNewer, LATEST_RELEASE_URL, readLatestRelease } from '../shared/macRelease.ts'

const { autoUpdater } = electronUpdater
const isMac = process.platform === 'darwin'

export const UPDATE_EVENT = 'arete:update'
const CHECK_EVERY_MS = 30 * 60 * 1000
/** Coming back to the window checks again, at most this often. */
const FOCUS_GAP_MS = 5 * 60 * 1000

let status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'unavailable' }
let getWindow: () => BrowserWindow | null = () => null
/** Set when you asked for a check, so the outcome is shown even when there's nothing new. */
let announce = false
let lastCheck = 0
/** The version already offered with "Restart now / Later", so it isn't asked twice. */
let offered = ''

function set(next: UpdateStatus): UpdateStatus {
  status = next
  getWindow()?.webContents.send(UPDATE_EVENT, status)
  return status
}

export function getUpdateStatus(): UpdateStatus {
  return status
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged) return set({ state: 'unavailable' })
  // A downloaded update stays ready; don't throw it away by checking again.
  if (status.state === 'ready' || status.state === 'downloading' || status.state === 'checking') return status
  if (isMac && status.state === 'available') return status
  set({ state: 'checking' })
  lastCheck = Date.now()
  if (isMac) return checkMac()
  try {
    const result = await autoUpdater.checkForUpdates()
    // When an update is found, the download events below take over the status.
    if (!result?.isUpdateAvailable) set({ state: 'latest', checkedAt: new Date().toISOString() })
  } catch (err) {
    set({ state: 'error', message: err instanceof Error ? err.message : String(err) })
  }
  return status
}

/** The Mac's check: is the latest release on GitHub newer than this copy? */
async function checkMac(): Promise<UpdateStatus> {
  try {
    const res = await net.fetch(LATEST_RELEASE_URL, { headers: { Accept: 'application/vnd.github+json' } })
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
    const latest = readLatestRelease(await res.json())
    if (!latest.ok) throw new Error(`GitHub's answer wasn't as expected (${latest.error})`)
    if (isNewer(latest.value.version, app.getVersion())) {
      if (status.state !== 'available') log('update available', latest.value.version)
      return set({ state: 'available', version: latest.value.version, url: latest.value.url })
    }
    return set({ state: 'latest', checkedAt: new Date().toISOString() })
  } catch (err) {
    return set({ state: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}

/** Mac: opens the new version's download in the browser. */
function openDownload(): void {
  if (status.state !== 'available') return
  void shell.openExternal(status.url)
}

function message(text: string, detail: string, type: 'info' | 'warning' = 'info'): void {
  const win = getWindow()
  const opts = { type, message: text, detail, buttons: ['OK'] }
  void (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts))
}

/**
 * A check you asked for (the taskbar's "Check for updates"): always says what happened, like Praxis, including when
 * Arete is already up to date.
 */
export async function checkForUpdatesAndAnnounce(): Promise<void> {
  if (!app.isPackaged) return
  if (isMac) {
    const result = await checkForUpdates()
    if (result.state === 'available') {
      const win = getWindow()
      const opts = {
        type: 'info' as const,
        buttons: ['Download', 'Later'],
        defaultId: 0,
        cancelId: 1,
        message: `Arete ${result.version} is out`,
        detail: `You have ${app.getVersion()}. Download it, open the file, and drag Arete into Applications to replace this one.`
      }
      const { response } = await (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts))
      if (response === 0) openDownload()
    } else if (result.state === 'latest') message('Arete is up to date', `You have the latest version (${app.getVersion()}).`)
    else if (result.state === 'error') message("Couldn't check for updates", result.message, 'warning')
    return
  }
  if (status.state === 'ready') {
    void offerRestart(status.version, true)
    return
  }
  announce = true
  if (status.state === 'downloading') {
    message(`Downloading Arete ${status.version}`, "It's on its way. Arete will ask to restart when it's ready.")
    return
  }
  let result = await checkForUpdates()
  // A check already running (e.g. the one at start-up) returns at once; wait for its outcome.
  for (let waited = 0; result.state === 'checking' && waited < 60_000; waited += 500) {
    await new Promise((r) => setTimeout(r, 500))
    result = status
  }
  if (result.state === 'latest') {
    announce = false
    message('Arete is up to date', `You have the latest version (${app.getVersion()}).`)
  } else if (result.state === 'error') {
    announce = false
    message("Couldn't check for updates", result.message, 'warning')
  } else if (result.state === 'downloading') {
    message(`Downloading Arete ${result.version}`, "It's on its way. Arete will ask to restart when it's ready.")
  }
}

/** A downloaded update: install now if Arete is out of sight, otherwise ask. */
async function offerRestart(version: string, asked = false): Promise<void> {
  const win = getWindow()
  if (!win || win.isMinimized() || !win.isVisible()) {
    // Nobody is looking at it: update right away (quietly) and reopen, like Praxis in the tray.
    log('update installing while out of sight', version)
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
    return
  }
  if (offered === version && !asked) return
  offered = version
  const { response } = await dialog.showMessageBox(win, {
    type: 'info',
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
    cancelId: 1,
    message: `Arete ${version} is ready`,
    detail: 'Restart to update now, or it will update the next time you quit Arete.'
  })
  if (response === 0) installUpdate()
}

export function installUpdate(): void {
  if (isMac) return openDownload()
  if (status.state !== 'ready') return
  // Quit, install with the installer's progress window showing (like Praxis), then start Arete again.
  setImmediate(() => autoUpdater.quitAndInstall(false, true))
}

export function startUpdater(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter
  // The packaged-app check (scripts/app-check/packaged.mjs) runs the installed build without updating it.
  if (!app.isPackaged || process.env['ARETE_NO_UPDATES']) return
  if (isMac) {
    // No self-updater on the Mac (it is unsigned): only the check, on the same schedule.
    void checkForUpdates()
    setInterval(() => void checkForUpdates(), CHECK_EVERY_MS)
    app.on('browser-window-focus', () => {
      if (Date.now() - lastCheck > FOCUS_GAP_MS) void checkForUpdates()
    })
    return
  }
  autoUpdater.autoDownload = true
  // If Arete is closed before the user restarts, install on quit anyway.
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available', (info) => set({ state: 'downloading', version: info.version, percent: 0 }))
  autoUpdater.on('download-progress', (p) => {
    if (status.state === 'downloading') set({ ...status, percent: Math.round(p.percent) })
  })
  autoUpdater.on('update-downloaded', (info) => {
    log('update downloaded', info.version)
    set({ state: 'ready', version: info.version })
    const asked = announce
    announce = false
    void offerRestart(info.version, asked)
  })
  autoUpdater.on('error', (err) => {
    log('update error', err.message)
    set({ state: 'error', message: err.message })
  })

  void checkForUpdates()
  setInterval(() => void checkForUpdates(), CHECK_EVERY_MS)
  app.on('browser-window-focus', () => {
    if (Date.now() - lastCheck > FOCUS_GAP_MS) void checkForUpdates()
  })
}
