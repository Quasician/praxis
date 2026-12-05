// 0.34: Arete's side of the handover (src/main/owner.ts): its heartbeat file, going quiet for Praxis's claim, and back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { claimFilePath, ownerFilePath, startOwner } from '../src/main/owner.ts'
import { initLog } from '../src/main/log.ts'

function setup() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-owner-'))
  const appDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'appdata-'))
  initLog(dataDir)
  let t = Date.parse('2026-12-11T18:00:00.000Z')
  const changes: boolean[] = []
  const start = (extra: Partial<Parameters<typeof startOwner>[0]> = {}) =>
    startOwner({ dataDir, appDataDir, version: '0.34.0', onChange: (q) => changes.push(q), now: () => new Date(t), ...extra })
  const claim = (at: number) => {
    fs.mkdirSync(path.dirname(claimFilePath(appDataDir)), { recursive: true })
    fs.writeFileSync(claimFilePath(appDataDir), JSON.stringify({ claimedAt: new Date(at).toISOString(), version: '6.0.0' }))
  }
  const file = () => JSON.parse(fs.readFileSync(ownerFilePath(dataDir), 'utf8')) as Record<string, unknown>
  return { start, claim, file, changes, appDataDir, later: (ms: number) => (t += ms), now: () => t }
}

test('without a claim Arete owns its writes and says it is running', () => {
  const s = setup()
  const w = s.start()
  try {
    assert.equal(w.quiet(), false)
    assert.deepEqual(s.file(), { version: '0.34.0', heartbeat: '2026-12-11T18:00:00.000Z', quietAt: null, takenBackAt: null })
    assert.deepEqual(s.changes, [])
  } finally { w.stop() }
})

test('an Arete started after the move-in is quiet from its first moment', () => {
  const s = setup()
  s.claim(s.now() - 60_000)
  const w = s.start()
  try {
    assert.equal(w.quiet(), true)
    assert.equal(s.file().quietAt, '2026-12-11T18:00:00.000Z')
    assert.deepEqual(w.state(), { quiet: true, since: '2026-12-11T18:00:00.000Z' })
  } finally { w.stop() }
})

test('Use Arete again takes the writes back, until Praxis claims them anew', () => {
  const s = setup()
  s.claim(s.now() - 60_000)
  const w = s.start()
  try {
    s.later(5_000)
    assert.deepEqual(w.useAreteAgain(), { quiet: false, since: null })
    assert.equal(s.file().takenBackAt, '2026-12-11T18:00:05.000Z')
    assert.deepEqual(s.changes, [false])
    // Started again later, the take-back still stands.
    w.stop()
    const again = s.start()
    assert.equal(again.quiet(), false)
    again.stop()
  } finally { w.stop() }
})

test("0.35: a quiet Arete hands Praxis the keys it asks for, over this computer's own connection", async () => {
  const http = await import('node:http')
  const got: { headers: Record<string, unknown>; body: unknown }[] = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c: Buffer) => (body += c.toString()))
    req.on('end', () => {
      got.push({ headers: req.headers, body: JSON.parse(body) as unknown })
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"saved":2}')
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const port = (server.address() as { port: number }).port
  const s = setup()
  s.claim(s.now() - 60_000)
  const askFile = path.join(path.dirname(claimFilePath(s.appDataDir)), 'praxis-keys.json')
  fs.writeFileSync(askFile, JSON.stringify({ port, token: 'one-time-token-0123456789', want: ['hevy', 'garmin', 'todoist'] }))
  const stored: Record<string, string> = { hevy: 'made-up-hevy', todoist: 'made-up-todoist' }
  const w = s.start({ keys: (want) => Object.fromEntries(want.flatMap((n) => (stored[n] ? [[n, stored[n]]] : []))) })
  try {
    for (let i = 0; i < 100 && !got.length; i++) await new Promise((ok) => setTimeout(ok, 20))
    assert.equal(got.length, 1)
    assert.equal(got[0]?.headers['x-planner'], '1')
    assert.deepEqual(got[0]?.body, { token: 'one-time-token-0123456789', keys: { hevy: 'made-up-hevy' } }, "never Todoist's, only what was asked")
    // Taken back, Arete hands nothing more over.
    s.later(30_000)
    w.useAreteAgain()
    await new Promise((ok) => setTimeout(ok, 100))
    assert.equal(got.length, 1)
  } finally {
    w.stop()
    server.close()
  }
})
