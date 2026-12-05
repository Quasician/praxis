// Connecting Arete to your Withings account, and pulling new weigh-ins.
// Sign-in: Arete opens Withings' sign-in page in your browser. Withings sends you to the callback page on GitHub Pages,
// which hands the one-time code to Arete on 127.0.0.1 (this PC only). Arete swaps it for tokens and keeps them encrypted.
import http from 'node:http'
import crypto from 'node:crypto'
import { log } from './log.ts'
import type { Repo } from './repo.ts'
import type { Settings } from './settings.ts'
import {
  CALLBACK_PATH,
  CALLBACK_PORT,
  WithingsError,
  authorizeUrl,
  exchangeCode,
  fetchWeights,
  needsRefresh,
  refreshToken,
  type WithingsToken
} from './importers/withingsApi.ts'

const SIGN_IN_TIMEOUT_MS = 5 * 60_000

function readToken(settings: Settings): WithingsToken | null {
  const raw = settings.getSecret('withingsToken')
  if (!raw) return null
  try {
    const t = JSON.parse(raw) as WithingsToken
    return t.access && t.refresh ? t : null
  } catch {
    return null
  }
}
const saveToken = (settings: Settings, t: WithingsToken) => settings.setSecret('withingsToken', JSON.stringify(t))

function credentials(settings: Settings): { clientId: string; secret: string } {
  const clientId = settings.getSecret('withingsClientId'), secret = settings.getSecret('withingsSecret')
  if (!clientId || !secret) throw new Error('Save your Withings Client ID and secret in Settings first.')
  return { clientId, secret }
}

const page = (title: string, text: string) =>
  `<!doctype html><meta charset="utf-8"><title>Arete</title><body style="font:16px/1.5 'Segoe UI',system-ui,sans-serif;background:#0f1626;color:#e8ecf4;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:32rem;text-align:center;padding:2rem"><h1 style="font-size:1.4rem">${title}</h1><p style="color:#b8c0d2">${text}</p></main>`

let pending: Promise<void> | null = null

/** Opens Withings' sign-in in your browser and waits (up to 5 minutes) for it to come back. */
export function connectWithings(settings: Settings, openExternal: (url: string) => Promise<void>): Promise<void> {
  if (pending) return pending
  const { clientId, secret } = credentials(settings)
  const state = crypto.randomBytes(16).toString('hex')
  pending = new Promise<void>((resolve, reject) => {
    let settled = false
    const finish = (err?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      server.close()
      if (err) reject(err)
      else resolve()
    }
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${CALLBACK_PORT}`)
      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404).end()
        return
      }
      const reply = (status: number, title: string, text: string) => {
        res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page(title, text))
      }
      if (url.searchParams.get('state') !== state) {
        reply(400, 'That sign-in is out of date', 'Go back to Arete and press Connect Withings again.')
        return
      }
      const code = url.searchParams.get('code')
      if (!code) {
        reply(400, "Withings didn't connect", 'Go back to Arete and try again.')
        finish(new Error("Withings didn't send a sign-in code."))
        return
      }
      exchangeCode(fetch, clientId, secret, code)
        .then((token) => {
          saveToken(settings, token)
          settings.setWithingsLastUpdate(0)   // a new connection reads your whole history once
          log('withings', 'connected')
          reply(200, 'Withings is connected', 'You can close this tab. Arete is pulling in your weigh-ins.')
          finish()
        })
        .catch((err: Error) => {
          log('withings', 'sign-in FAILED', err)
          reply(500, "Withings didn't connect", err.message)
          finish(err)
        })
    })
    server.on('error', (err: NodeJS.ErrnoException) =>
      finish(new Error(err.code === 'EADDRINUSE' ? `Something else on this PC is using port ${CALLBACK_PORT}, so the sign-in can't come back. Close it and try again.` : err.message))
    )
    const timer = setTimeout(() => finish(new Error('The Withings sign-in timed out. Press Connect Withings to try again.')), SIGN_IN_TIMEOUT_MS)
    server.listen(CALLBACK_PORT, '127.0.0.1', () => {
      void openExternal(authorizeUrl(clientId, state))
    })
  }).finally(() => {
    pending = null
  })
  return pending
}

export function disconnectWithings(settings: Settings): void {
  settings.setSecret('withingsToken', null)
  settings.setWithingsLastUpdate(0)
}

export const withingsConnected = (settings: Settings) => readToken(settings) !== null

/** Pull weigh-ins added or changed since the last sync. Refreshes the sign-in when it's about to run out. */
export async function syncWithings(settings: Settings, repo: Repo): Promise<string> {
  const { clientId, secret } = credentials(settings)
  let token = readToken(settings)
  if (!token) throw new Error('Withings isn’t connected.')
  if (needsRefresh(token)) {
    token = await refreshToken(fetch, clientId, secret, token)
    saveToken(settings, token)
  }
  let result
  try {
    result = await fetchWeights(fetch, token.access, settings.withingsLastUpdate)
  } catch (err) {
    // A token Withings no longer accepts: refresh once and try again.
    if (!(err instanceof WithingsError) || (err.code !== 401 && err.code !== 343)) throw err
    token = await refreshToken(fetch, clientId, secret, token)
    saveToken(settings, token)
    result = await fetchWeights(fetch, token.access, settings.withingsLastUpdate)
  }
  const { added, updated } = repo.importWithingsWeights(result.rows)
  settings.setWithingsLastUpdate(result.updateTime)
  if (!added && !updated) return 'Up to date'
  return `${added} new weigh-in${added === 1 ? '' : 's'}${updated ? `, ${updated} updated` : ''}`
}
