// 0.30: the window's side of backups (Settings → Backups). The copying is in backup.ts.
import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { log } from './log.ts'
import { assertAppSender } from './ipcGuard.ts'
import { checkArgs, type IpcChannel } from '../shared/ipcArgs.ts'
import type { Backups } from './backup.ts'
import { RESTORE_WORD, type BackupState } from '../shared/backup.ts'

/** Checks for the nightly copy shortly after start and then every half hour; it runs once it's past 3 AM and there's no
 *  copy since (so a PC that was off at 3 makes it the next time Arete runs). A failure is shown in Settings, never thrown. */
export function startBackups(backups: Backups): void {
  const tick = () => {
    try {
      backups.tick()
    } catch (err) {
      log('backup check FAILED', err)
    }
  }
  setTimeout(tick, 2 * 60_000)
  setInterval(tick, 30 * 60_000)
}

export function registerBackupIpc(backups: Backups, getWindow: () => BrowserWindow | null): void {
  const handle = <A extends unknown[], R>(channel: IpcChannel, fn: (...args: A) => R) =>
    ipcMain.handle(`arete:${channel}`, async (event, ...args) => {
      assertAppSender(event, channel)
      try {
        const c = checkArgs(channel, args)
        if (!c.ok) throw new Error(`Arete couldn't read that request (${c.error}).`)
        return await fn(...(c.args as A))
      } catch (err) {
        log('action', channel, 'FAILED')
        throw err
      }
    })
  const failed = (r: ReturnType<Backups['run']>) => {
    if (!r.ok) throw new Error(r.error)
  }

  handle('getBackups', (): BackupState => backups.state())
  handle('setBackupFolder', (folder: string | null): BackupState => {
    const f = typeof folder === 'string' ? folder.trim().slice(0, 500) : ''
    backups.setFolder(f || null)
    // 0.34: a folder holding a newer copy from your other computer: offer it before copying this one's data over it.
    if (f && !backups.pending()) failed(backups.run())
    return backups.state()
  })
  handle('chooseBackupFolder', async (): Promise<BackupState> => {
    const win = getWindow()
    const opts = { title: 'Where to keep Arete’s backups', defaultPath: backups.state().folder ?? undefined, properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (!r.canceled && r.filePaths[0]) {
      backups.setFolder(r.filePaths[0])
      if (!backups.pending()) failed(backups.run())
    }
    return backups.state()
  })
  handle('backUpNow', (): BackupState => {
    failed(backups.run())
    return backups.state()
  })
  handle('keepThisData', (): BackupState => {
    backups.keepThisData()
    failed(backups.run())
    return backups.state()
  })
  // Restoring replaces your data with a copy's, so it needs the word typed, checked here as well as in the window.
  handle('restoreBackup', (name: string, confirm: string): { restarting: true } => {
    if (String(confirm ?? '').trim().toLowerCase() !== RESTORE_WORD) throw new Error(`Type ${RESTORE_WORD} to confirm.`)
    backups.restore(String(name ?? ''))
    // Saving is held from here on; restart so every part of Arete starts from the restored files.
    setTimeout(() => {
      app.relaunch()
      app.exit(0)
    }, 500)
    return { restarting: true }
  })
}
