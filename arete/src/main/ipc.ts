// The window's calls into the main process. Most are the engine's operations (ops.ts), served here over IPC; the rest
// need the desktop itself: the updater, a file picker for a Withings export, the clipboard for diagnostics.
import fs from 'node:fs'
import path from 'node:path'
import { clipboard, dialog, ipcMain, type BrowserWindow } from 'electron'
import { log } from './log.ts'
import { assertAppSender } from './ipcGuard.ts'
import { OP_KINDS, type IpcChannel, type OpName } from '../shared/ipcArgs.ts'
import type { Engine } from './host.ts'
import type { OwnerWatch } from './owner.ts'
import { argsFor, buildOps } from './ops.ts'
import { diagnostics } from './diagnostics.ts'
import { readWithingsExport } from './importers/withings.ts'
import { checkForUpdates, getUpdateStatus, installUpdate } from './updater.ts'
import { scheduleBridgeWrite } from './bridge.ts'
import type { ImportResult } from '../shared/types.ts'

/** 0.34: what a change asked of a quiet Arete (moved into Praxis) answers. */
export const MOVED_IN = 'Arete has moved into Praxis, so nothing was changed here. Change it in Praxis, or choose Use Arete again.'

export function registerIpc(e: Engine, getWindow: () => BrowserWindow | null, owner?: OwnerWatch): void {
  const { repo } = e
  // Every failure the window sees also goes in the log, with which action it was.
  // Every call's arguments are checked against its schema (src/shared/ipcArgs.ts) before the handler runs.
  const handle = <A extends unknown[], R>(channel: IpcChannel, fn: (...args: A) => R) =>
    ipcMain.handle(`arete:${channel}`, async (event, ...args) => {
      assertAppSender(event, channel)
      try {
        return await fn(...(argsFor(channel, args) as A))
      } catch (err) {
        log('action', channel, 'FAILED', err)
        throw err
      } finally {
        // Anything the window changed (a check-in, a meal, a habit) reaches Praxis within seconds.
        scheduleBridgeWrite()
      }
    })

  // The engine's operations, one channel each.
  // 0.34: once Arete has moved into Praxis, only the operations that read run here.
  for (const [name, fn] of Object.entries(buildOps(e))) {
    const run = fn as (...args: unknown[]) => unknown
    handle(name as IpcChannel, (...args: unknown[]) => {
      if (e.host.quiet?.() && OP_KINDS[name as OpName] !== 'read') throw new Error(MOVED_IN)
      return run(...args)
    })
  }
  handle('ownerState', () => owner?.state() ?? { quiet: false, since: null })
  handle('useAreteAgain', () => owner?.useAreteAgain() ?? { quiet: false, since: null })

  handle('getUpdateStatus', () => getUpdateStatus())
  handle('checkForUpdates', () => checkForUpdates())
  handle('installUpdate', () => installUpdate())
  handle('importWithings', async (): Promise<ImportResult | null> => {
    const win = getWindow()
    const options = {
      title: 'Import a Withings export',
      buttonLabel: 'Import',
      properties: ['openFile' as const],
      filters: [
        { name: 'Withings export (ZIP or CSV)', extensions: ['zip', 'csv'] },
        { name: 'All files', extensions: ['*'] }
      ]
    }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) return null
    const file = picked.filePaths[0]
    const stat = fs.statSync(file)
    if (stat.size > 200 * 1024 * 1024) throw new Error('That file is too large to be a Withings export.')
    const fileName = path.basename(file)
    const rows = readWithingsExport(fileName, new Uint8Array(fs.readFileSync(file)))
    const { added, updated } = repo.importWithingsWeights(rows)
    log('withings import', `${rows.length} readings`, `${added} added`, `${updated} updated`)
    const dates = rows.map((r) => r.date).sort()
    return { fileName, total: rows.length, added, updated, from: dates[0] ?? null, to: dates.at(-1) ?? null }
  })
  handle('copyDiagnostics', async () => {
    // Electron's clipboard.writeText is async: say it was copied only once it was.
    await clipboard.writeText(diagnostics(e))
    log('diagnostics copied')
    return true
  })
}
