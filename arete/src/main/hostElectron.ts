// Arete's own window as the engine's host: keys through safeStorage, links through the shell, Windows notifications,
// and changes sent to the page.
import { app, Notification, safeStorage, shell, type BrowserWindow } from 'electron'
import type { Host } from './host.ts'
import { getUpdateStatus } from './updater.ts'
import { applyOpenAtLogin } from './startup.ts'

export const SYNCED_EVENT = 'arete:synced'

export function electronHost(getWindow: () => BrowserWindow | null): Host {
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    dataDir: app.getPath('userData'),
    keys: {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (data) => safeStorage.decryptString(data)
    },
    openExternal: (url) => shell.openExternal(url),
    canNotify: () => Notification.isSupported(),
    notify: (title, body) => new Notification({ title, body, silent: true }).show(),
    changed: (report) => getWindow()?.webContents.send(SYNCED_EVENT, report),
    updateStatus: () => getUpdateStatus(),
    openAtLogin: (on) => applyOpenAtLogin(on)
  }
}
