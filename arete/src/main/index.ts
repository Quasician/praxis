import path from 'node:path'
import { app, BrowserWindow, Menu, shell } from 'electron'
import { Store } from './db.ts'
import { Repo } from './repo.ts'
import { Settings } from './settings.ts'
import { registerIpc } from './ipc.ts'
import { morningLook, runHabitSync, runSync } from './engine.ts'
import { electronHost } from './hostElectron.ts'
import type { Engine } from './host.ts'
import { loadWindowState, trackWindowState } from './windowState.ts'
import { checkForUpdatesAndAnnounce, startUpdater } from './updater.ts'
import { applyOpenAtLogin } from './startup.ts'
import { guessLocation, phaseAt, type Phase } from '../shared/sun.ts'
import { initLog, log } from './log.ts'
import { startBridge } from './bridge.ts'
import { startOwner } from './owner.ts'
import { createBackups } from './backup.ts'
import { registerBackupIpc, startBackups } from './backupIpc.ts'

const SYNC_EVERY_MS = 60 * 60 * 1000
const isMac = process.platform === 'darwin'

let mainWindow: BrowserWindow | null = null
/** Set once Arete is really quitting, so closing the window on a Mac hides it only until then. */
let quitting = false

/** Passed by the "Check for updates" item in the taskbar's right-click menu. */
const CHECK_FOR_UPDATES_ARG = '--check-for-updates'
let store: Store | null = null

// The release checks (scripts/app-check) run Arete on a data folder of their own, never yours.
if (process.env['ARETE_USER_DATA']) app.setPath('userData', process.env['ARETE_USER_DATA'])

// One Arete at a time: launching it again focuses the open window.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // The taskbar menu launches Arete again with a flag; the running copy handles it.
  app.on('second-instance', (_event, argv) => {
    if (argv.includes(CHECK_FOR_UPDATES_ARG)) {
      void checkForUpdatesAndAnnounce()
      return
    }
    showWindow()
  })
  app.whenReady().then(start).catch((err) => {
    log('startup FAILED', err)
    throw err
  })
}

process.on('uncaughtException', (err) => log('uncaught exception', err))
process.on('unhandledRejection', (reason) => log('unhandled rejection', reason))

/** Window background while the page loads, matching the theme it will open in. */
const PHASE_BACKGROUND: Record<Phase, string> = {
  night: '#0b1020',
  dusk: '#1b1633',
  dawn: '#f7eef0',
  day: '#eef3fb',
  golden: '#f8eedd'
}

function startingBackground(settings: Settings): string {
  const s = settings.public()
  if (s.themeMode === 'dark') return PHASE_BACKGROUND.night
  if (s.themeMode === 'light') return PHASE_BACKGROUND.day
  return PHASE_BACKGROUND[phaseAt(new Date(), s.sunLocation ?? guessLocation())]
}

function createWindow(settings: Settings): BrowserWindow {
  const stateFile = path.join(app.getPath('userData'), 'window-state.json')
  const state = loadWindowState(stateFile)
  const win = new BrowserWindow({
    width: state.bounds?.width ?? 1600,
    height: state.bounds?.height ?? 1000,
    x: state.bounds?.x,
    y: state.bounds?.y,
    minWidth: 900,
    minHeight: 600,
    title: 'Arete',
    backgroundColor: startingBackground(settings),
    show: false,
    autoHideMenuBar: true,
    // In the installed app Windows takes the icon from Arete.exe.
    ...(app.isPackaged ? {} : { icon: path.join(__dirname, '../../build/icon.png') }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  win.once('ready-to-show', () => {
    if (state.fullScreen) win.setFullScreen(true)
    else if (state.maximized) win.maximize()
    win.show()
  })
  trackWindowState(win, stateFile)

  // F11 toggles full screen, like Praxis on the wide monitor.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen())
      event.preventDefault()
    }
  })

  // Links open in the default browser; the window never navigates away from Arete.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
  win.webContents.on('render-process-gone', (_e, details) => log('window process gone', details.reason, details.exitCode))
  win.webContents.on('did-fail-load', (_e, code, desc) => log('window failed to load', code, desc))
  win.webContents.on('did-finish-load', () => log('window loaded'))
  win.webContents.on('unresponsive', () => log('window unresponsive'))
  // On a Mac, closing the window hides it and Arete keeps running (syncs, the bridge, backups), as Mac apps do;
  // the Dock icon brings it back and Cmd+Q quits. On Windows closing the window quits, as before.
  win.on('close', (event) => {
    if (isMac && !quitting) {
      event.preventDefault()
      if (win.isFullScreen()) {
        win.once('leave-full-screen', () => win.hide())
        win.setFullScreen(false)
      } else win.hide()
    }
  })
  win.on('closed', () => {
    mainWindow = null
  })
  return win
}

/** Brings the window back: launched again, the Dock icon clicked, or the menu's "Arete" window item. */
function showWindow(): void {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

/**
 * The menu bar. Windows has none (the window is the whole app). A Mac always shows one at the top of the screen, and
 * it is what makes Cmd+C, Cmd+V, Cmd+Z, Cmd+A, Cmd+W, Cmd+M and Cmd+Q work, so Arete gets the standard one.
 */
function applicationMenu(): Menu | null {
  if (!isMac) return null
  return Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', click: () => void checkForUpdatesAndAnnounce() },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }]
    },
    { role: 'windowMenu' }
  ])
}

async function start(): Promise<void> {
  app.setAppUserModelId('com.quasician.arete')
  Menu.setApplicationMenu(applicationMenu())

  const dataDir = app.getPath('userData')
  initLog(dataDir)
  log('start', `v${app.getVersion()}`, app.isPackaged ? 'installed' : 'dev', `${process.platform} ${process.arch}`, `electron ${process.versions.electron}`)
  const wasmFile = path.join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
  try {
    store = await Store.open(path.join(dataDir, 'arete.sqlite'), wasmFile)
  } catch (err) {
    log('database open FAILED', err)
    throw err
  }
  const repo = new Repo(store)
  const host = electronHost(() => mainWindow)
  // 0.34: who writes to Todoist, Hevy and the vault: Arete, or Praxis once Arete has moved into it (owner.ts).
  const owner = startOwner({
    dataDir,
    appDataDir: app.getPath('appData'),
    version: app.getVersion(),
    onChange: () => host.changed({ results: {} }),
    // 0.35: once quiet, Arete's keys go to Praxis, which asks for the ones it lacks (never Todoist's).
    keys: (want) => Object.fromEntries(want.flatMap((n) => {
      const v = settings.getSecret(n)
      return v ? [[n, v]] : []
    }))
  })
  host.quiet = () => owner.quiet()
  const settings = new Settings(path.join(dataDir, 'settings.json'), host.keys)
  // The engine: the data, the settings and this app around them. The window reaches it through ipc.ts.
  const engine: Engine = { repo, settings, host }

  registerIpc(engine, () => mainWindow, owner)

  // 0.30: the nightly copy of your data to the folder you choose in Settings → Backups.
  const db = store
  const backups = createBackups({
    dataDir,
    dbFile: path.join(dataDir, 'arete.sqlite'),
    settingsFile: path.join(dataDir, 'settings.json'),
    flush: () => db.saveNow(),
    hold: (on) => {
      db.hold(on)
      settings.hold(on)
    },
    checkDb: (data) => db.check(data),
    appVersion: app.getVersion(),
    log
  })
  registerBackupIpc(backups, () => mainWindow)
  startBackups(backups)
  mainWindow = createWindow(settings)

  // Sync shortly after opening, then hourly while Arete is running.
  const sync = () => void runSync(engine).catch(() => undefined)
  setTimeout(sync, 5_000)
  setInterval(sync, SYNC_EVERY_MS)

  // The bridge to Praxis: today's habits and sessions for Praxis, and Praxis's plan for Arete.
  startBridge({
    repo,
    settings,
    appVersion: app.getVersion(),
    dataDir,
    appDataDir: app.getPath('appData'),
    sync: () => runSync(engine),
    habitSync: () => runHabitSync(engine),
    morning: () => morningLook(engine),
    onSettingsChanged: () => host.changed({ results: {} })
  })

  startUpdater(() => mainWindow)
  applyOpenAtLogin(settings.openAtLogin)
  addTaskbarMenu()
  if (process.argv.includes(CHECK_FOR_UPDATES_ARG)) void checkForUpdatesAndAnnounce()

  // The Dock icon clicked (Mac): show the hidden window, or open a new one if it was closed some other way.
  app.on('activate', () => {
    if (mainWindow) showWindow()
    else mainWindow = createWindow(settings)
  })
}

/** Adds "Check for updates" to the menu you get by right-clicking Arete on the taskbar. */
function addTaskbarMenu(): void {
  if (process.platform !== 'win32' || !app.isPackaged) return
  app.setUserTasks([
    {
      program: process.execPath,
      arguments: CHECK_FOR_UPDATES_ARG,
      iconPath: process.execPath,
      iconIndex: 0,
      title: 'Check for updates',
      description: 'Check for a new version of Arete'
    }
  ])
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  quitting = true
  log('quit')
  try {
    store?.close()
  } catch {
    // Nothing more to do while quitting.
  }
  store = null
})
