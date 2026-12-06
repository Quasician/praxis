// Praxis desktop app (Electron).
//   • Runs the local Praxis server inside the app (data in %APPDATA%/Praxis, or ~/Library/Application Support/Praxis on a Mac)
//   • One window, no browser bars; closing it keeps Praxis in the system tray (the menu bar on a Mac)
//   • Ctrl+Shift+Space (⇧⌘Space on a Mac) from anywhere → quick add
//   • Opens at login (toggle in the tray menu)
//   • Updates itself from GitHub Releases in the background (on a Mac, with its own updater: it's unsigned)
import { app, BrowserWindow, clipboard, dialog, globalShortcut, Menu, nativeImage, nativeTheme, net, Notification, powerMonitor, safeStorage, screen, Tray } from "electron";
import { autoUpdater } from "electron-updater";
import fs from "fs";
import path from "path";
import { createPraxisServer } from "../server/app";
import { dueNudges, reminderCfg, testNudge, type Nudge, type Slot } from "../src/domain/nudges";
import { sickOn } from "../src/domain/sick";
import { pickNudge } from "../src/domain/asks";
import { createWallpaper } from "./wallpaper";
import { createFocusGuard } from "./focus";
import { openExternal } from "./open";
import { inAppPage, inAppPageMayGo } from "../src/domain/links";
import { createErrorLog } from "../server/errorlog";
import { pageOf } from "../src/domain/errorlog";
import { desktopKeys, desktopOs } from "../src/domain/desktopKeys";
import { isNewer, LATEST_RELEASE_URL, LOCAL_FEED, readLatestRelease, type MacRelease } from "../src/domain/macRelease";
import { prepare, replaceable, startSwap, type Prepared } from "./macUpdate";

const isMac = process.platform === "darwin";
const KEYS = desktopKeys(desktopOs(process.platform));
const QUICK_ADD = KEYS.quickAdd.accelerator;
const UPDATE_EVERY = 30 * 60 * 1000; // plus a check whenever the window is brought up
const rendererDir = path.join(__dirname, "..", "renderer");
const asset = (name: string) => path.join(rendererDir, name);

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let baseUrl = "";
let restoreState: (() => void) | null = null;

// ---------- small persisted desktop settings ----------
const prefsFile = () => path.join(app.getPath("userData"), "desktop.json");
type Bounds = { x: number; y: number; width: number; height: number };
type Prefs = { openAtLogin?: boolean; toldAboutTray?: boolean; bounds?: Bounds; maximized?: boolean; fullscreen?: boolean; zoom?: number; miniBounds?: Bounds; pageBounds?: Bounds; edgeStrip?: boolean };
const readPrefs = (): Prefs => { try { return JSON.parse(fs.readFileSync(prefsFile(), "utf8")); } catch { return {}; } };
const writePrefs = (p: Prefs) => { try { fs.writeFileSync(prefsFile(), JSON.stringify({ ...readPrefs(), ...p }, null, 2)); } catch { /* ignore */ } };
const log = (...a: unknown[]) => { try { fs.appendFileSync(path.join(app.getPath("userData"), "praxis.log"), `${new Date().toISOString()} ${a.map(String).join(" ")}\n`); } catch { /* ignore */ } };

// Tests can point Praxis at a throwaway data folder.
if (process.env.PRAXIS_USER_DATA) app.setPath("userData", process.env.PRAXIS_USER_DATA);

// ---------- errors nobody caught ----------
// They land in errors.log (scrubbed, kept on this computer, counted in Copy diagnostics) and Praxis keeps running.
// praxis.log only notes that one happened: its tail goes into diagnostics, so the details stay in the scrubbed file.
let errorLog: ReturnType<typeof createErrorLog> | null = null;
const errorsTo = () => (errorLog ??= createErrorLog(app.getPath("userData")));
process.on("uncaughtException", (e) => { log("uncaught error (see errors.log)"); errorsTo().recordError("main", e); });
process.on("unhandledRejection", (e) => { log("unhandled rejection (see errors.log)"); errorsTo().recordError("rejection", e); });
app.on("render-process-gone", (_e, wc, d) => {
  log("a window's page stopped:", d.reason);
  errorsTo().record({ kind: "renderer-gone", message: `${d.reason} (exit code ${d.exitCode})`, source: pageOf(wc.getURL()) });
});
app.on("child-process-gone", (_e, d) => {
  if (d.reason === "clean-exit") return;
  log("a helper process stopped:", d.type, d.reason);
  errorsTo().record({ kind: "process-gone", message: `${d.type} ${d.reason} (exit code ${d.exitCode})`, ...(d.name ? { source: d.name } : {}) });
});

// ---------- single instance ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId("com.quasician.praxis");
  // Launching Praxis again (taskbar jump list, Start menu) reuses this window.
  app.on("second-instance", (_e, argv) => { if (!runArgs(argv)) showWindow(); });
  app.whenReady().then(start).catch((e) => { log("startup failed", e?.stack || e); dialog.showErrorBox("Praxis couldn't start", String(e)); app.quit(); });
  // The gate and the lock card refuse to close, which used to cancel a quit (from the tray, or to install an update) while one was up.
  app.on("before-quit", () => { quitting = true; guard?.stop(); });
  app.on("will-quit", () => { globalShortcut.unregisterAll(); wallpaper?.stop(); guard?.stop(); });
  app.on("window-all-closed", () => { /* stay in the tray */ });
  // A Mac: clicking Praxis in the Dock (or opening it from Applications again) brings the window back.
  app.on("activate", () => { if (baseUrl) showWindow(); });
}

async function start() {
  const { listen, store, close } = createPraxisServer({
    dataDir: app.getPath("userData"), staticDir: rendererDir, appVersion: app.getVersion(),
    mottosDir: path.join(app.getPath("pictures"), "Mottos"),
    desktop: { nudge: (action, key) => onNudgeAction(action, key),
      gate: (action, body) => guard?.gateAction(action, body), lock: (action) => guard?.lockAction(action), test: () => showNudge(testNudge(), true), miniFit, trayDial, taskbarDark: () => nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ?? nativeTheme.shouldUseDarkColors,
      wallpaper: (action, arg) => wallpaperAction(action, arg),
      // Backups. A restore restarts Praxis so every window opens on the restored data.
      pickFolder: async (title, current) => {
        const r = await dialog.showOpenDialog(win!, { title, defaultPath: current, properties: ["openDirectory", "createDirectory"] });
        return r.canceled ? null : r.filePaths[0] || null;
      },
      relaunch: () => { log("restarting after a restore"); app.relaunch({ args: process.argv.slice(1).filter((a) => a !== "--hidden") }); app.quit(); } },
    log,
    // Arete, part of Praxis (docs/adr/0004): what its engine needs from the desktop. Its keys are encrypted by this app's
    // safeStorage; links open the one way Praxis opens links; sourceDir is where the Arete app kept its data.
    arete: {
      wasmFile: path.join(__dirname, "..", "server", "sql-wasm.wasm"), packaged: app.isPackaged,
      sourceDir: path.join(app.getPath("appData"), "Arete"),
      keys: { available: () => safeStorage.isEncryptionAvailable(), encrypt: (t) => safeStorage.encryptString(t), decrypt: (d) => safeStorage.decryptString(d) },
      openLink: (url) => openExternal(url, log),
    },
  });
  // Arete's database is saved a moment after each change: save it now on the way out.
  app.on("will-quit", () => { try { close(); } catch (e) { log("arete close failed", (e as Error)?.name); } });
  readConfig = store.readConfig;
  guard = createFocusGuard({ readConfig: store.readConfig, baseUrl: () => baseUrl, theme: themeNow, emit: (n, d) => { emit(n, d); }, log });
  wallpaper = createWallpaper({ readConfig: store.readConfig, writeConfig: store.writeConfig, baseUrl: () => baseUrl, log });
  startNudger();
  const port = await listen(Number(process.env.PRAXIS_PORT) || 4321);
  baseUrl = `http://localhost:${port}`;
  log("server on", baseUrl);
  createWindow();
  setupMacMenus();
  createTray();
  if (readPrefs().edgeStrip !== false) startStrip();
  wallpaper.start();
  setupJumpList();
  // Started from a jump-list entry: do it once the page is ready to listen.
  if (JUMP.some((j) => process.argv.includes(j.arg))) win?.webContents.once("did-finish-load", () => setTimeout(() => runArgs(process.argv), 1500));
  registerQuickAdd();
  setupOpenAtLogin();
  setupUpdates();
}

// ---------- window ----------
/** The saved window position, if it's still on a connected monitor. */
function savedBounds(): Partial<Bounds> {
  const b = readPrefs().bounds;
  if (!b) return {};
  const visible = screen.getAllDisplays().some(({ workArea: w }) => b.x < w.x + w.width - 100 && b.x + b.width > w.x + 100 && b.y >= w.y - 10 && b.y < w.y + w.height - 100);
  return visible ? b : { width: b.width, height: b.height };
}

const ZOOM_STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
function zoom(dir: -1 | 0 | 1) {
  if (!win) return;
  const cur = win.webContents.getZoomFactor();
  const next = dir === 0 ? 1 : dir > 0 ? ZOOM_STEPS.find((z) => z > cur + 0.01) ?? cur : [...ZOOM_STEPS].reverse().find((z) => z < cur - 0.01) ?? cur;
  win.webContents.setZoomFactor(next);
  writePrefs({ zoom: next });
}

function createWindow() {
  const prefs = readPrefs();
  win = new BrowserWindow({
    width: 1400, height: 920, minWidth: 900, minHeight: 600,
    ...savedBounds(),
    title: "Praxis",
    icon: asset("icon-256.png"),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#171513" : "#f6f3ee",
    autoHideMenuBar: true,
    show: false,
    // Keep running at full speed while tucked in the tray, so today's plan stays fresh for reminders.
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.removeMenu();
  win.loadURL(baseUrl);
  win.webContents.on("did-finish-load", () => win?.webContents.setZoomFactor(readPrefs().zoom ?? 1));
  // Maximizing shows a window, so when Praxis starts hidden (at login) that waits until it's opened.
  restoreState = () => { if (prefs.maximized) win?.maximize(); if (prefs.fullscreen) win?.setFullScreen(true); restoreState = null; };
  win.once("ready-to-show", () => { if (!process.argv.includes("--hidden")) { win?.show(); restoreState?.(); } });

  // Keys the removed menu used to provide: F11 fullscreen, Ctrl +/−/0 zoom.
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    const mod = input.control || input.meta;
    if (input.key === "F11") { e.preventDefault(); toggleFullScreen(); }
    else if (mod && (input.key === "=" || input.key === "+")) { e.preventDefault(); zoom(1); }
    else if (mod && input.key === "-") { e.preventDefault(); zoom(-1); }
    else if (mod && input.key === "0") { e.preventDefault(); zoom(0); }
  });

  // Remember size, position, maximized and fullscreen for next time.
  const save = () => {
    if (!win || win.isMinimized()) return;
    const full = win.isFullScreen(), max = win.isMaximized();
    writePrefs({ fullscreen: full, maximized: max, ...(full || max ? {} : { bounds: win.getBounds() }) });
  };
  let t: NodeJS.Timeout | undefined;
  const saveSoon = () => { clearTimeout(t); t = setTimeout(save, 400); };
  for (const ev of ["resize", "move", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"] as const) win.on(ev as "resize", saveSoon);

  // Links (Todoist, Google Calendar…) open in your normal browser, never inside Praxis.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(baseUrl) && new URL(url).searchParams.has("mini")) { openMini(); return { action: "deny" }; }
    // 6.8 Claude pages (the cookbook) open in a Praxis window of their own.
    if (inAppPage(url)) { openClaudePage(url); return { action: "deny" }; }
    openExternal(url, log);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (url.startsWith(baseUrl)) return;
    e.preventDefault();
    if (inAppPage(url)) openClaudePage(url); else void openExternal(url, log);
  });

  // Closing the window keeps Praxis running in the tray (so the hotkey and reminders keep working).
  win.on("close", (e) => {
    save();
    if (quitting) return;
    e.preventDefault();
    win?.hide();
    if (!readPrefs().toldAboutTray && Notification.isSupported()) {
      new Notification({ title: "Praxis is still running", body: `It's in the ${isMac ? "menu bar" : "system tray"}. Press ${KEYS.quickAdd.label} to quick-add from anywhere.` }).show();
      writePrefs({ toldAboutTray: true });
    }
  });
}

// ---------- 6.8 Claude pages (the cookbook) in a window of Praxis's own ----------
// Signed in to Claude once, in this window's own lasting session (separate from Praxis's page); it stays on Claude and
// its sign-in pages, and any other link (a shopping link in the cookbook) opens in your browser as usual.
let pageWin: BrowserWindow | null = null;
function openClaudePage(url: string) {
  if (pageWin && !pageWin.isDestroyed()) {
    void pageWin.loadURL(url).catch(() => undefined);
    if (pageWin.isMinimized()) pageWin.restore();
    pageWin.show(); pageWin.focus();
    return;
  }
  const saved = readPrefs().pageBounds;
  pageWin = new BrowserWindow({
    width: 1100, height: 900, minWidth: 420, minHeight: 400, ...(saved ?? {}),
    title: "Cookbook", icon: asset("icon-256.png"), autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#14170F" : "#F4F5F0",
    webPreferences: { contextIsolation: true, sandbox: true, partition: "persist:claude-pages" },
  });
  pageWin.removeMenu();
  // Claude's sign-in (Google's especially) refuses a browser that says it's Electron: say only what Chrome says.
  pageWin.webContents.setUserAgent(pageWin.webContents.getUserAgent().replace(/\s(Electron|praxis|Praxis)\/\S+/g, ""));
  const leave = (u: string) => { if (inAppPage(u) || inAppPageMayGo(u)) return false; void openExternal(u, log); return true; };
  pageWin.webContents.setWindowOpenHandler(({ url: u }) => {
    if (inAppPage(u) || inAppPageMayGo(u)) void pageWin?.loadURL(u).catch(() => undefined);
    else void openExternal(u, log);
    return { action: "deny" };
  });
  pageWin.webContents.on("will-navigate", (e, u) => { if (leave(u)) e.preventDefault(); });
  pageWin.webContents.on("will-redirect", (e, u) => { if (!inAppPage(u) && !inAppPageMayGo(u)) e.preventDefault(); });
  const keep = () => { if (pageWin && !pageWin.isDestroyed() && !pageWin.isMaximized() && !pageWin.isMinimized()) writePrefs({ pageBounds: pageWin.getBounds() }); };
  pageWin.on("moved", keep); pageWin.on("resized", keep);
  pageWin.on("closed", () => { pageWin = null; });
  void pageWin.loadURL(url).catch(() => undefined);
}

// ---------- the Now pop-out: a small always-on-top window ----------
let mini: BrowserWindow | null = null;
function openMini() {
  if (mini && !mini.isDestroyed()) { mini.show(); mini.focus(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  const saved = readPrefs().miniBounds;
  mini = new BrowserWindow({
    width: 380, height: 116, minWidth: 280, minHeight: 90, x: saved?.x ?? wa.x + wa.width - 400, y: saved?.y ?? wa.y + wa.height - 140,
    ...(saved ? { width: saved.width, height: saved.height } : {}),
    alwaysOnTop: true, frame: false, resizable: true, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, title: "Praxis · Now", icon: asset("icon-256.png"),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1f1c19" : "#fffdf9",
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  mini.setAlwaysOnTop(true, "floating");
  mini.removeMenu();
  mini.loadURL(`${baseUrl}/?mini=1`);
  mini.webContents.setWindowOpenHandler(({ url }) => { openExternal(url, log); return { action: "deny" }; });
  mini.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(baseUrl)) e.preventDefault(); });
  const keep = () => { if (mini && !mini.isDestroyed()) writePrefs({ miniBounds: mini.getBounds() }); };
  mini.on("moved", keep); mini.on("resized", keep);
  mini.on("closed", () => { mini = null; });
}

/** The pop-out keeps the width you gave it; its height follows what it shows. It grows upward when it sits low on the screen. */
function miniFit(height: number) {
  if (!mini || mini.isDestroyed()) return;
  const b = mini.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  const h = Math.max(90, Math.min(height, 420, wa.height));
  if (Math.abs(h - b.height) < 4) return;
  const lowHalf = b.y + b.height / 2 > wa.y + wa.height / 2;
  const y = Math.max(wa.y, Math.min(lowHalf ? b.y + b.height - h : b.y, wa.y + wa.height - h));
  mini.setBounds({ x: b.x, y, width: b.width, height: h });
}

function toggleFullScreen() {
  if (!win) return;
  win.setFullScreen(!win.isFullScreen());
  refreshTrayMenu();
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  restoreState?.();
  win.focus();
}

// ---------- tray ----------
function createTray() {
  const img = nativeImage.createFromPath(asset("tray-32.png")).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip("Praxis");
  tray.on("click", showWindow);
  tray.on("double-click", showWindow);
  tray.on("right-click", () => guard?.hold(3000));   // the menu is about to open: let it
  refreshTrayMenu();
}

function refreshTrayMenu() {
  const menu = Menu.buildFromTemplate([
    { label: "Open Praxis", click: showWindow },
    { label: "Quick add…", accelerator: QUICK_ADD, click: quickAdd },
    { label: "Brain dump…", click: () => trigger("brain-dump") },
    { label: "Shut down the day…", click: () => trigger("shutdown") },
    { label: "Now (always on top)", click: () => openMini() },
    { label: "Mark Now done", accelerator: NOW_DONE, click: nowDone },
    { label: "Capture clipboard to Inbox", accelerator: CAPTURE, click: () => { capture().catch(() => undefined); } },
    { label: "Capture clipboard to notes", accelerator: CAPTURE_NOTE, click: () => { captureNote().catch(() => undefined); } },
    { label: "Show a test reminder", click: () => showNudge(testNudge(), true) },
    { label: "Close the start screen", click: () => guard?.closeGate() },
    { label: "Wallpaper…", click: () => trigger("wallpaper") },
    { label: "Edge horizon (top of the screen)", type: "checkbox", checked: readPrefs().edgeStrip !== false, click: (item) => { writePrefs({ edgeStrip: item.checked }); if (item.checked) startStrip(); else stopStrip(); } },
    { label: "Full screen", accelerator: "F11", type: "checkbox", checked: !!win?.isFullScreen(), click: () => { showWindow(); toggleFullScreen(); } },
    { type: "separator" },
    { label: "Open at login", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (item) => { setOpenAtLogin(item.checked); } },
    { label: "Check for updates…", enabled: app.isPackaged, click: () => checkForUpdates(true) },
    { label: `Version ${app.getVersion()}`, enabled: false },
    { type: "separator" },
    { label: "Quit Praxis", click: () => { quitting = true; app.quit(); } },
  ]);
  // The block gate takes the screen back from anything else, but not from this menu (it's the way out of a stuck gate).
  menu.on("menu-will-show", () => guard?.hold(60_000));
  menu.on("menu-will-close", () => guard?.hold(0));
  tray?.setContextMenu(menu);
}

// ---------- the wallpaper: your mottos on the living sky ----------
let wallpaper: ReturnType<typeof createWallpaper>;
async function wallpaperAction(action: string, arg?: string) {
  switch (action) {
    case "enable": return wallpaper.enable(arg);
    case "disable": return wallpaper.disable();
    case "refresh": return wallpaper.refresh();
    case "live-on": return wallpaper.setLive(true);
    case "live-off": return wallpaper.setLive(false);
    case "weather-on": return wallpaper.setWeather(true);
    case "weather-off": return wallpaper.setWeather(false);
    case "folder": return arg ? wallpaper.setFolder(arg) : wallpaper.state();
    case "pick-folder": {
      const st = wallpaper.state();
      const r = await dialog.showOpenDialog(win!, { title: "Your mottos folder", defaultPath: st.folder || st.defaultFolder, properties: ["openDirectory"] });
      return r.canceled || !r.filePaths[0] ? st : wallpaper.setFolder(r.filePaths[0]);
    }
    default: return wallpaper.state();
  }
}

// ---------- the tray sundial ----------
// The main window draws the icon (the sun on its arc, the commitments still open) and sends it here.
let lastDial = "";
function trayDial(img16: string, img32: string, tip: string) {
  if (!tray || !img16.startsWith("data:image/png") || !img32.startsWith("data:image/png")) return;
  if (img16 + tip === lastDial) return;
  if (!lastDial) log("tray dial", tip);
  lastDial = img16 + tip;
  const img = nativeImage.createEmpty();
  img.addRepresentation({ scaleFactor: 1, dataURL: img16 });
  img.addRepresentation({ scaleFactor: 2, dataURL: img32 });
  if (!img.isEmpty()) tray.setImage(img);
  tray.setToolTip(tip.slice(0, 127)); // Windows cuts tray tooltips at 127 characters
}

// ---------- the edge horizon ----------
// A strip a few pixels tall along the top of the main screen: the day's sky, your blocks and the sun.
// Clicks always go through it. Rest the mouse on the very top edge and it opens a small card with the next block;
// move away and it closes.
const STRIP_H = 5, STRIP_OPEN_H = 168, DWELL_MS = 450;   // open: room for the card's three lines (it lets clicks through)
let stripWin: BrowserWindow | null = null;
let stripPoll: NodeJS.Timeout | null = null;
function stripArea() { return screen.getPrimaryDisplay().bounds; } // bounds, not workArea: it sits above full-screen apps too
function startStrip() {
  if (stripWin && !stripWin.isDestroyed()) return;
  const a = stripArea();
  stripWin = new BrowserWindow({
    x: a.x, y: a.y, width: a.width, height: STRIP_H, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, focusable: false, show: false,
    hasShadow: false, alwaysOnTop: true, title: "Edge horizon", backgroundColor: "#00000000",
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  stripWin.setAlwaysOnTop(true, "screen-saver");
  stripWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  stripWin.setIgnoreMouseEvents(true);
  stripWin.on("page-title-updated", (e) => e.preventDefault()); // keep its own name, so it's never mistaken for the main window
  stripWin.removeMenu();
  stripWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  stripWin.webContents.on("will-navigate", (e) => e.preventDefault());
  stripWin.loadURL(`${baseUrl}/?strip=1`);
  stripWin.once("ready-to-show", () => stripWin?.showInactive());
  stripWin.on("closed", () => { stripWin = null; });
  let dwell = 0, open = false, lastX = -1;
  const send = (detail: { open: boolean; x: number }) =>
    stripWin?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent("praxis:strip", { detail: ${JSON.stringify(detail)} }))`).catch(() => undefined);
  const fit = (h: number) => { const b = stripArea(); stripWin?.setBounds({ x: b.x, y: b.y, width: b.width, height: h }); };
  stripPoll = setInterval(() => {
    if (!stripWin || stripWin.isDestroyed()) return;
    const p = screen.getCursorScreenPoint(), b = stripArea();
    const onEdge = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y <= b.y + STRIP_H + 1;
    if (onEdge) {
      if (!dwell) dwell = Date.now();
      if (!open && Date.now() - dwell >= DWELL_MS) { open = true; fit(STRIP_OPEN_H); stripWin.moveTop(); }
      if (open && Math.abs(p.x - lastX) > 2) { lastX = p.x; send({ open: true, x: p.x - b.x }); }
    } else {
      dwell = 0;
      if (open) { open = false; lastX = -1; send({ open: false, x: 0 }); setTimeout(() => { if (!open) fit(STRIP_H); }, 120); }
    }
  }, 100);
  // Screens change (a monitor plugged in, resolution changed): follow the main screen.
  const refit = () => fit(open ? STRIP_OPEN_H : STRIP_H);
  screen.on("display-metrics-changed", refit);
  screen.on("display-added", refit);
  screen.on("display-removed", refit);
  stripWin.on("closed", () => { screen.off("display-metrics-changed", refit); screen.off("display-added", refit); screen.off("display-removed", refit); });
}
function stopStrip() {
  if (stripPoll) clearInterval(stripPoll);
  stripPoll = null;
  if (stripWin && !stripWin.isDestroyed()) stripWin.destroy();
  stripWin = null;
}

// ---------- quick add from anywhere ----------
/** Opens the window and fires a "praxis:<name>" event in it (quick-add, brain-dump, shutdown). */
function trigger(name: string) {
  showWindow();
  win?.webContents.executeJavaScript(`window.dispatchEvent(new Event("praxis:${name}"))`).catch(() => undefined);
}
const quickAdd = () => trigger("quick-add");
/** Ctrl+Alt+D anywhere (⌥⇧⌘D on a Mac, whose ⌥⌘D is the Dock's): mark the Now task done without bringing Praxis forward. */
const NOW_DONE = KEYS.nowDone.accelerator;
const nowDone = () => win?.webContents.executeJavaScript('window.dispatchEvent(new Event("praxis:now-done"))').catch(() => undefined);
/** Ctrl+Alt+Q anywhere: whatever text is on the clipboard becomes a task in your Todoist Inbox, without switching windows. */
const CAPTURE = KEYS.capture.accelerator;
/** Ctrl+Alt+N anywhere: the clipboard (a video link, a thought) becomes a note in your Obsidian vault's Inbox, not a task. */
const CAPTURE_NOTE = KEYS.captureNote.accelerator;
async function captureNote() {
  const text = String(await clipboard.readText() || "").trim();
  const say = (title: string, body: string) => { if (Notification.isSupported()) new Notification({ title, body, silent: true }).show(); };
  if (!text) return say("Nothing to capture", `Copy a link or some text first, then press ${KEYS.captureNote.label}.`);
  try {
    const r = await win?.webContents.executeJavaScript(`window.__praxisNote ? window.__praxisNote(${JSON.stringify(text.slice(0, 20000))}) : { ok: false, error: "Praxis is still starting." }`) as { ok: boolean; title?: string; error?: string } | undefined;
    if (!r?.ok) return say("Couldn't save that note", r?.error || "Open Praxis and try again.");
    say("Saved to your notes", `“${r.title}” is in your vault's Inbox.`);
    log("note captured", (r.title || "").length);
  } catch (e) { say("Couldn't save that note", (e as Error).message); }
}
async function capture() {
  const text = String(await clipboard.readText() || "").trim();
  const say = (title: string, body: string) => { if (Notification.isSupported()) new Notification({ title, body, silent: true }).show(); };
  if (!text) return say("Nothing to capture", `Copy some text first, then press ${KEYS.capture.label}.`);
  try {
    const r = await win?.webContents.executeJavaScript(`window.__praxisCapture ? window.__praxisCapture(${JSON.stringify(text.slice(0, 20000))}) : { ok: false, error: "Praxis is still starting." }`) as { ok: boolean; queued?: boolean; title?: string; error?: string } | undefined;
    if (!r?.ok) return say("Couldn't capture that", r?.error || "Open Praxis and try again.");
    say(r.queued ? "Saved for your Inbox" : "Added to your Inbox", r.queued ? `“${r.title}” (Todoist is down; it goes in as soon as it's back)` : `“${r.title}”`);
    log("captured", r.queued ? "(queued)" : "", (r.title || "").length);
  } catch (e) { say("Couldn't capture that", (e as Error).message); }
}

// ---------- reminders that reach you in full-screen apps ----------
// Windows turns on Do Not Disturb automatically while an app is full screen, which hides ordinary
// notifications. So Praxis shows its own small card instead: always on top (above full-screen windows),
// never taking keyboard focus, on the monitor your mouse is on.
let readConfig: () => Record<string, unknown> = () => ({});
let guard: ReturnType<typeof createFocusGuard> | null = null;
let nudgeWin: BrowserWindow | null = null;
let current: Nudge | null = null;
const sent = new Set<string>();
const snoozed: { at: number; nudge: Nudge }[] = [];
let lastNudgeAt = Date.now();
let lastShownAt = 0;
let activeSince = Date.now();
const CARD = { width: 560, height: 176 };
const PILL = { width: 340, height: 60 };
const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

async function todaySlots(): Promise<Slot[]> {
  if (!win || win.isDestroyed()) return [];
  try {
    const list = await win.webContents.executeJavaScript("window.__praxisSchedule ? window.__praxisSchedule() : []");
    return Array.isArray(list) ? list.filter((x) => x && typeof x.id === "string" && Number.isFinite(x.start) && Number.isFinite(x.end)) : [];
  } catch { return []; }
}

function startNudger() {
  const tick = async () => {
    try {
      const now = new Date();
      // Away from the computer for 5+ minutes resets "how long you've been going".
      if (powerMonitor.getSystemIdleTime() > 300) activeSince = Date.now();
      const cfg = readConfig();
      const r = reminderCfg(cfg.reminders as never);
      const planner = (cfg.planner || {}) as { shutdownAt?: string; dayEnd?: string; lastShutdown?: string | null };
      // A sick day: no reminders, no block gate.
      if (sickOn(cfg as never, ymdOf(now))) return;
      const slots = await todaySlots();
      const list = dueNudges({
        now, slots, r,
        shutdownAt: planner.shutdownAt || "21:00", windDownAt: planner.dayEnd || "21:30",
        shutdownDone: planner.lastShutdown === ymdOf(now),
        focus: (cfg.focus as never) || null, lastNudgeAt, activeSince,
      }, sent);
      // Reminders you pushed back ("In 10 min") come back first.
      const due = snoozed.findIndex((x) => x.at <= now.getTime());
      const snz = due >= 0 ? snoozed.splice(due, 1)[0].nudge : null;
      if (snz) list.unshift(snz);
      // One reminder at a time. Looking at Praxis already: the gentle ones are answered in the app. While the block
      // gate is up, the rest wait; gentle ones are spaced out (a reminder that waits too long simply lapses).
      if (quitting) return;
      const looking = !!win?.isVisible() && win.isFocused();
      const { show, settle } = pickNudge(list, { looking, gateOpen: !!guard?.gateOpen(), sinceLast: Date.now() - lastShownAt });
      for (const n of settle) for (const k of n.key.split("|")) sent.add(k);
      if (snz && show !== snz && !settle.includes(snz)) snoozed.push({ at: Date.now() + 60_000, nudge: snz });   // its turn comes later
      if (!show) return;
      for (const k of show.key.split("|")) sent.add(k);   // a reminder can cover several blocks that start together
      lastShownAt = Date.now();
      // A block starting opens the full-screen gate instead (unless it's off for this block).
      if (show.kind === "start" && guard?.maybeGate(show, slots.find((x) => x.id === show.taskId))) closeNudge();
      else showNudge(show, false);
    } catch (e) { log("nudge tick failed", (e as Error)?.message || e); }
  };
  setTimeout(tick, 5000);
  setInterval(tick, 20_000);
  // Coming back from sleep: check straight away.
  // Coming back from sleep: catch up with Todoist before checking, so a block you ticked on your phone isn't nudged.
  powerMonitor.on("resume", () => { activeSince = Date.now(); emit("resume"); setTimeout(tick, 5000); });
  powerMonitor.on("unlock-screen", () => { activeSince = Date.now(); emit("resume"); setTimeout(tick, 5000); });
}

function showNudge(n: Nudge, test: boolean) {
  // Quitting (to update, say): a reminder window opened now would keep Praxis from quitting.
  if (quitting) return;
  const cfg = readConfig();
  const r = reminderCfg(cfg.reminders as never);
  lastNudgeAt = Date.now();
  if (r.style === "windows" && !test) return showToast(n);
  current = n;
  const ui = (cfg.ui || {}) as { theme?: string; warmEvenings?: boolean };
  const theme = themeNow();
  const h = new Date().getHours();
  const q = new URLSearchParams({ nudge: JSON.stringify(n), theme });
  if (ui.warmEvenings !== false && (h >= 20 || h < 5)) q.set("evening", "1");
  if (r.sound) q.set("sound", "1");
  const url = `${baseUrl}/?${q.toString()}`;

  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds; // bounds, not workArea: full-screen apps cover the taskbar
  const bounds = { ...CARD, x: Math.round(area.x + (area.width - CARD.width) / 2), y: area.y + 28 };
  if (nudgeWin && !nudgeWin.isDestroyed()) {
    nudgeWin.setBounds(bounds);
    nudgeWin.loadURL(url);
    nudgeWin.showInactive();
  } else {
    nudgeWin = new BrowserWindow({
      ...bounds, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, focusable: false, show: false, hasShadow: false, alwaysOnTop: true,
      title: "Praxis reminder", backgroundColor: "#00000000",
      webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
    });
    nudgeWin.setAlwaysOnTop(true, "screen-saver"); // above full-screen windows
    nudgeWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    nudgeWin.removeMenu();
    nudgeWin.webContents.setWindowOpenHandler(({ url: u }) => { openExternal(u, log); return { action: "deny" }; });
    nudgeWin.webContents.on("will-navigate", (e, u) => { if (!u.startsWith(baseUrl)) e.preventDefault(); });
    nudgeWin.on("closed", () => { nudgeWin = null; current = null; });
    nudgeWin.loadURL(url);
    nudgeWin.once("ready-to-show", () => nudgeWin?.showInactive());
  }
  // No glow on the taskbar button. A button asking for attention keeps an auto-hidden taskbar on screen
  // until it is answered, and the card already sits above everything.
  log("nudge", n.kind, n.key);
}

function themeNow(): "light" | "dark" {
  const ui = (readConfig().ui || {}) as { theme?: string };
  return ui.theme === "light" || ui.theme === "dark" ? ui.theme : nativeTheme.shouldUseDarkColors ? "dark" : "light";
}

function showToast(n: Nudge) {
  if (!Notification.isSupported()) return;
  const toast = new Notification({ title: n.title, body: n.body, silent: !reminderCfg(readConfig().reminders as never).sound, timeoutType: n.sticky ? "never" : "default" });
  toast.on("click", () => (n.kind === "shutdown" ? trigger("shutdown") : n.kind === "start" ? openMini() : showWindow()));
  toast.show();
}

function closeNudge() {
  if (nudgeWin && !nudgeWin.isDestroyed()) nudgeWin.close();
  nudgeWin = null; current = null;
}

const emit = (name: string, detail?: string) =>
  win?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent(${JSON.stringify(`praxis:${name}`)}, { detail: ${JSON.stringify(detail ?? null)} }))`).catch(() => undefined);

function onNudgeAction(action: string, key: string) {
  const n = current;
  if (action !== "collapse" && action !== "expand") log("nudge action", action, key, n && n.key === key ? "" : "(no matching reminder)");
  if (!n || n.key !== key) { if (action !== "collapse" && action !== "expand") closeNudge(); return; }
  if (action === "collapse" || action === "expand") {
    if (!nudgeWin || nudgeWin.isDestroyed()) return;
    const area = screen.getDisplayMatching(nudgeWin.getBounds()).bounds;
    nudgeWin.setBounds(action === "collapse"
      ? { ...PILL, x: area.x + area.width - PILL.width - 24, y: area.y + 20 }
      : { ...CARD, x: Math.round(area.x + (area.width - CARD.width) / 2), y: area.y + 28 });
    return;
  }
  closeNudge();
  const later = (min: number) => snoozed.push({ at: Date.now() + min * 60_000, nudge: { ...n, key: `${n.key}:later${Date.now()}`, body: n.kind === "start" ? `You pushed this back ${min} minutes. Ready now?` : n.body } });
  switch (action) {
    case "start": if (n.taskId) { emit("start-focus", n.taskId); openMini(); } break;
    case "done": if (n.taskId) emit("complete", n.taskId); break;
    case "block-done": if (n.taskId) emit("block-done", n.taskId); break;
    case "block-skip": if (n.taskId) emit("block-skip", n.taskId); break;
    case "block-partly": showWindow(); emit("check-in", n.taskId); break;   // how long you put in is asked in Praxis
    case "more": emit("focus-more"); break;
    case "stop": emit("focus-stop"); break;
    case "later": later(n.kind === "start" ? 10 : 15); break;
    case "shutdown": trigger("shutdown"); break;
    case "open": showWindow(); break;
    default: break; // dismiss
  }
}

// ---------- taskbar jump list (right-click the taskbar button) ----------
const JUMP = [
  { arg: "--quick-add", title: "Quick add", description: "Add a task", run: () => quickAdd() },
  { arg: "--brain-dump", title: "Brain dump", description: "Turn a messy list into tasks with Claude", run: () => trigger("brain-dump") },
  { arg: "--shutdown", title: "Shut down the day", description: "Close out today", run: () => trigger("shutdown") },
  { arg: "--check-updates", title: "Check for updates", description: "Look for a new version of Praxis", run: () => { showWindow(); checkForUpdates(true); } },
];
function runArgs(argv: string[]) {
  const hit = JUMP.find((j) => argv.includes(j.arg));
  hit?.run();
  return !!hit;
}
function setupJumpList() {
  // On a Mac the same entries are in the Dock icon's menu (right-click Praxis in the Dock).
  if (isMac) { app.dock?.setMenu(Menu.buildFromTemplate(JUMP.map((j) => ({ label: j.title, click: j.run })))); return; }
  if (process.platform !== "win32") return;
  try {
    app.setUserTasks(JUMP.map((j) => ({ program: process.execPath, arguments: j.arg, title: j.title, description: j.description, iconPath: process.execPath, iconIndex: 0 })));
  } catch (e) { log("jump list failed", e); }
}
function registerQuickAdd() {
  if (!globalShortcut.register(QUICK_ADD, quickAdd)) log("couldn't register", QUICK_ADD, "(another app may be using it)");
  if (!globalShortcut.register(NOW_DONE, nowDone)) log("couldn't register", NOW_DONE, "(another app may be using it)");
  if (!globalShortcut.register(CAPTURE, () => { capture().catch(() => undefined); })) log("couldn't register", CAPTURE, "(another app may be using it)");
  if (!globalShortcut.register(CAPTURE_NOTE, () => { captureNote().catch(() => undefined); })) log("couldn't register", CAPTURE_NOTE, "(another app may be using it)");
}

// ---------- the Mac's menu bar ----------
// Windows has no menu (the window is the whole app). A Mac always shows one at the top of the screen, and it is what makes
// Cmd+C, Cmd+V, Cmd+Z, Cmd+A, Cmd+W and Cmd+Q work, so Praxis gets the standard one, plus its own few entries.
function setupMacMenus() {
  if (!isMac) return;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [
      { role: "about" },
      { label: "Check for Updates…", click: () => checkForUpdates(true) },
      { type: "separator" }, { role: "services" }, { type: "separator" },
      { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" },
      { label: "Quit Praxis", accelerator: "Command+Q", click: () => { quitting = true; app.quit(); } },
    ] },
    { label: "File", submenu: [
      { label: "Quick Add…", accelerator: QUICK_ADD, click: quickAdd },
      { label: "Brain Dump…", click: () => trigger("brain-dump") },
      { label: "Shut Down the Day…", click: () => trigger("shutdown") },
      { type: "separator" }, { role: "close" },
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [
      { label: "Actual Size", accelerator: "Command+0", click: () => zoom(0) },
      { label: "Zoom In", accelerator: "Command+=", click: () => zoom(1) },
      { label: "Zoom Out", accelerator: "Command+-", click: () => zoom(-1) },
      { type: "separator" }, { label: "Toggle Full Screen", accelerator: "Control+Command+F", click: () => { showWindow(); toggleFullScreen(); } },
    ] },
    { role: "windowMenu" },
  ]));
}

// ---------- open at login (on by default) ----------
function setOpenAtLogin(on: boolean) {
  if (!app.isPackaged) return; // don't register a dev build
  app.setLoginItemSettings({ openAtLogin: on });
  writePrefs({ openAtLogin: on });
  refreshTrayMenu();
}
function setupOpenAtLogin() {
  const prefs = readPrefs();
  setOpenAtLogin(prefs.openAtLogin ?? true);
}

// ---------- updates (GitHub Releases) ----------
let manualCheck = false;
function setupUpdates() {
  if (!app.isPackaged || process.env.PRAXIS_NO_UPDATES) return; // the release checks run the installed app without updating it
  if (isMac) {
    // Praxis's own updater (unsigned, so not electron-updater's), on the same schedule. Chosen "Later", the new
    // copy goes in when you quit.
    app.on("will-quit", () => { if (macReady && !macSwapping) { macSwapping = true; startSwap(macReady, false, path.join(app.getPath("userData"), "praxis.log")); } });
    checkForUpdates(false);
    setInterval(() => checkForUpdates(false), UPDATE_EVERY);
    app.on("browser-window-focus", () => { if (Date.now() - lastCheck > 5 * 60_000) checkForUpdates(false); });
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("error", (e) => {
    log("update error", e?.message || e);
    if (manualCheck) { manualCheck = false; dialog.showMessageBox({ type: "warning", message: "Couldn't check for updates", detail: String(e?.message || e) }); }
  });
  autoUpdater.on("update-not-available", () => {
    if (manualCheck) { manualCheck = false; dialog.showMessageBox({ type: "info", message: "Praxis is up to date", detail: `You have the latest version (${app.getVersion()}).` }); }
  });
  let offered = "";
  autoUpdater.on("update-downloaded", async (info) => {
    manualCheck = false;
    if (offered === info.version) return; // already asked about this one
    offered = info.version;
    log("update downloaded", info.version);
    // Sitting in the tray: nobody is using it, so update right away and reopen.
    if (!win || !win.isVisible()) { quitting = true; autoUpdater.quitAndInstall(true, true); return; }
    const { response } = await dialog.showMessageBox({
      type: "info", buttons: ["Restart now", "Later"], defaultId: 0, cancelId: 1,
      message: `Praxis ${info.version} is ready`,
      detail: "Restart to update now, or it will update the next time you quit Praxis.",
    });
    if (response === 0) { quitting = true; autoUpdater.quitAndInstall(); }
  });
  checkForUpdates(false);
  setInterval(() => checkForUpdates(false), UPDATE_EVERY);
  app.on("browser-window-focus", () => { if (Date.now() - lastCheck > 5 * 60_000) checkForUpdates(false); });
}
let lastCheck = 0;
function checkForUpdates(manual: boolean) {
  if (isMac) { macCheck(manual).catch((e) => log("update check failed", (e as Error)?.message || e)); return; }
  manualCheck = manual;
  lastCheck = Date.now();
  autoUpdater.checkForUpdates().catch((e) => log("update check failed", e?.message || e));
}

// ---------- the Mac's updates (self-updating) ----------
// Praxis reads the latest release on GitHub. When it's newer and carries the Mac zip, Praxis downloads and checks it in
// the background (electron/macUpdate.ts), then, like Windows: sitting in the menu bar it updates and reopens right away;
// in use, it asks "Restart now" or "Later" (and updates when you quit). When it can't (opened straight from the disk
// image, an account that can't change Applications, a release without the zip, a failed check), it says a new version
// is out once per version: Download opens the disk image and you drag Praxis into Applications over this one. Your
// data stays in ~/Library/Application Support/Praxis either way.
// PRAXIS_UPDATE_FEED (the release checks only, and only on 127.0.0.1) stands in for GitHub and updates without asking.
const updateFeed = LOCAL_FEED.test(process.env.PRAXIS_UPDATE_FEED ?? "") ? process.env.PRAXIS_UPDATE_FEED ?? "" : "";
let macOffered = "";
let macReady: Prepared | null = null;
let macPreparing = "";
let macSwapping = false;
async function macCheck(manual: boolean) {
  if (!app.isPackaged) return;
  lastCheck = Date.now();
  const tell = (type: "info" | "warning", message: string, detail: string) => { if (manual) void dialog.showMessageBox({ type, message, detail }); };
  let latest: ReturnType<typeof readLatestRelease>;
  try {
    const res = await net.fetch(updateFeed || LATEST_RELEASE_URL, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    latest = readLatestRelease(await res.json(), !!updateFeed);
  } catch (e) {
    log("update check failed", (e as Error)?.message || e);
    return tell("warning", "Couldn't check for updates", String((e as Error)?.message || e));
  }
  if (!latest.ok) { log("update check: unexpected answer", latest.error); return tell("warning", "Couldn't check for updates", "GitHub's answer wasn't as expected."); }
  const release = latest.value;
  if (!isNewer(release.version, app.getVersion())) return tell("info", "Praxis is up to date", `You have the latest version (${app.getVersion()}).`);
  if (macReady?.version === release.version) { if (manual) void offerRestart(macReady); return; }
  if (macPreparing === release.version) return tell("info", `Downloading Praxis ${release.version}`, "It will be ready in a minute or two.");
  const where = replaceable();
  const why = !release.zip ? "this release has no Mac zip" : "why" in where ? where.why : "";
  if (!why && "app" in where) {
    macPreparing = release.version;
    tell("info", `Downloading Praxis ${release.version}`, "Praxis will ask to restart when it's ready.");
    try {
      macReady = await prepare(release, where.app, log);
    } catch (e) {
      log("update failed", release.version, (e as Error)?.message || e);
      return macNotice(release, manual, `Praxis couldn't update itself (${(e as Error)?.message || e}).`);
    } finally {
      macPreparing = "";
    }
    return offerRestart(macReady);
  }
  log("update: can't update itself:", why);
  return macNotice(release, manual, why ? `Praxis can't update itself here: ${why}.` : "");
}

async function offerRestart(p: Prepared) {
  // Sitting in the menu bar (or under the release checks): nobody is using it, so update right away and reopen.
  if (updateFeed || !win || !win.isVisible()) return macInstall(p, true);
  if (macOffered === p.version) return;
  macOffered = p.version;
  const { response } = await dialog.showMessageBox({
    type: "info", buttons: ["Restart now", "Later"], defaultId: 0, cancelId: 1,
    message: `Praxis ${p.version} is ready`,
    detail: "Restart to update now, or it will update the next time you quit Praxis.",
  });
  if (response === 0) macInstall(p, true);
}

function macInstall(p: Prepared, relaunch: boolean) {
  if (macSwapping) return;
  macSwapping = true;
  log("update: installing", p.version);
  startSwap(p, relaunch, path.join(app.getPath("userData"), "praxis.log"));
  quitting = true;
  app.quit();
}

async function macNotice(release: MacRelease, manual: boolean, why: string) {
  if (!manual && macOffered === release.version) return;
  macOffered = release.version;
  log("update available", release.version);
  const { response } = await dialog.showMessageBox({
    type: "info", buttons: ["Download", "Later"], defaultId: 0, cancelId: 1,
    message: `Praxis ${release.version} is out`,
    detail: `You have ${app.getVersion()}. ${why ? why + " " : ""}Download it, open the file, and drag Praxis into Applications to replace this one.`,
  });
  if (response === 0) void openExternal(release.url, log);
}
