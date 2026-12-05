// The check every IPC handler runs first (see src/shared/ipcSender.ts): the call must come from Arete's own page.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, type IpcMainInvokeEvent } from 'electron'
import { isAppSender, type AppPage } from '../shared/ipcSender.ts'
import { log } from './log.ts'

/** Arete's page: the file the window loads, and the dev server while developing. */
export function appPage(): AppPage {
  return {
    file: pathToFileURL(path.join(__dirname, '../renderer/index.html')).href,
    dev: !app.isPackaged ? (process.env['ELECTRON_RENDERER_URL'] ?? null) : null
  }
}

/** Throws (and logs, without the address) when a call didn't come from Arete's own page. */
export function assertAppSender(event: IpcMainInvokeEvent, channel: string): void {
  const frame = event.senderFrame
  if (isAppSender(frame?.url, !!frame && frame.parent === null, appPage())) return
  let scheme = '?'
  try {
    scheme = new URL(frame?.url ?? '').protocol
  } catch {
    /* no frame or no address */
  }
  log('action', channel, 'REFUSED: not from Arete’s page', scheme)
  throw new Error('Refused: this call did not come from Arete.')
}
