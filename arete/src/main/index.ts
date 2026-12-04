import path from 'node:path'
import { app, BrowserWindow, Menu, shell } from 'electron'
import { Store } from './db.ts'
import { Repo } from './repo.ts'
import { Settings } from './settings.ts'
import { registerIpc, runHabitSync, runSync, SYNCED_EVENT } from './ipc.ts'
import { loadWindowState, trackWindowState } from './windowState.ts'
import { checkForUpdatesAndAnnounce, startUpdater } from './updater.ts'
import { applyOpenAtLogin } from './startup.ts'
import { guessLocation, phaseAt, type Phase } from '../shared/sun.ts'
import { initLog, log } from './log.ts'
import { startBridge } from './bridge.ts'
import { createBackups } from './backup.ts'
import { registerBackupIpc, startBackups } from './backupIpc.ts'

const SYNC_EVERY_MS = 60 * 60 * 1000

let mainWindow: BrowserWindow | null = null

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
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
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
  win.on('closed', () => {
    mainWindow = null
  })
  return win
}

async function start(): Promise<void> {
  app.setAppUserModelId('com.quasician.arete')
  Menu.setApplicationMenu(null)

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
  const settings = new Settings(path.join(dataDir, 'settings.json'))

  registerIpc(repo, settings, () => mainWindow)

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
    log
  })
  registerBackupIpc(backups, () => mainWindow)
  startBackups(backups)
  mainWindow = createWindow(settings)

  // Sync shortly after opening, then hourly while Arete is running.
  const sync = () => void runSync(repo, settings, () => mainWindow).catch(() => undefined)
  setTimeout(sync, 5_000)
  setInterval(sync, SYNC_EVERY_MS)

  // The bridge to Praxis: today's habits and sessions for Praxis, and Praxis's plan for Arete.
  startBridge({
    repo,
    settings,
    appVersion: app.getVersion(),
    dataDir,
    appDataDir: app.getPath('appData'),
    sync: () => runSync(repo, settings, () => mainWindow),
    habitSync: () => runHabitSync(repo, settings, () => mainWindow),
    onSettingsChanged: () => mainWindow?.webContents.send(SYNCED_EVENT, { results: {} })
  })

  startUpdater(() => mainWindow)
  applyOpenAtLogin(settings.openAtLogin)
  addTaskbarMenu()
  if (process.argv.includes(CHECK_FOR_UPDATES_ARG)) void checkForUpdatesAndAnnounce()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow(settings)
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
  log('quit')
  try {
    store?.close()
  } catch {
    // Nothing more to do while quitting.
  }
  store = null
})
