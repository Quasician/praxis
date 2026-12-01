// Updates from GitHub releases, the same way Praxis does: checks every half hour and whenever you come back to the
// window, downloads in the background, then installs right away if Arete is out of sight (minimized) or asks
// "Restart now / Later" if you're using it. "Later" installs it the next time you quit. The window's sidebar shows the
// download and a restart button too.
import { log } from './log.ts'
import { app, dialog, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateStatus } from '../shared/types.ts'

const { autoUpdater } = electronUpdater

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
  set({ state: 'checking' })
  lastCheck = Date.now()
  try {
    const result = await autoUpdater.checkForUpdates()
    // When an update is found, the download events below take over the status.
    if (!result?.isUpdateAvailable) set({ state: 'latest', checkedAt: new Date().toISOString() })
  } catch (err) {
    set({ state: 'error', message: err instanceof Error ? err.message : String(err) })
  }
  return status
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
  if (status.state !== 'ready') return
  // Quit, install with the installer's progress window showing (like Praxis), then start Arete again.
  setImmediate(() => autoUpdater.quitAndInstall(false, true))
}

export function startUpdater(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter
  // The packaged-app check (scripts/app-check/packaged.mjs) runs the installed build without updating it.
  if (!app.isPackaged || process.env['ARETE_NO_UPDATES']) return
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
