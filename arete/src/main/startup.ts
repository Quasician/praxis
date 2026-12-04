// Starts Arete when Windows starts, or when you log in on a Mac, if the setting is on (it is by default).
import { app } from 'electron'

export function applyOpenAtLogin(enabled: boolean): void {
  // Running from source would register the development Electron binary instead.
  if (!app.isPackaged) return
  try {
    if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath })
    // A Mac adds Arete to System Settings → General → Login Items.
    else if (process.platform === 'darwin') app.setLoginItemSettings({ openAtLogin: enabled })
  } catch {
    // Not worth interrupting the user over; the setting can be toggled again.
  }
}
