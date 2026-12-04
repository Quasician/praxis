// The packaged-app check: Arete exactly as the installer ships it (dist/win-unpacked on Windows, made with
// `electron-builder --dir`), with its Electron fuses set. Checks the fuses are what electron-builder.yml asks for, that
// it can't be run as plain Node, and that it still starts with them: the database opens, the window loads its page
// from app.asar (checked for integrity on Windows), and the page's IPC calls are answered (none refused).
// Playwright can't drive this build (the fuses turn off the debugger it uses), so it reads Arete's log instead.
//
//   npm run build && npx electron-builder --win --dir --publish never && npm run check:packaged
//   (on Linux: --linux --dir, under xvfb-run; on a Mac: --mac --dir, which checks dist/mac-arm64/Arete.app)
import fuses from '@electron/fuses'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { getCurrentFuseWire, FuseV1Options } = fuses
const FUSE = { DISABLE: 48, ENABLE: 49 } // the bytes in the fuse wire: "0" and "1"
const PKG = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'
const macApp = path.join('dist', `mac-${process.arch}`, 'Arete.app')
const exe = process.argv[2] || (isWin ? path.join('dist', 'win-unpacked', 'Arete.exe')
  : isMac ? path.join(macApp, 'Contents', 'MacOS', 'Arete')
  : path.join('dist', 'linux-unpacked', PKG.name))
// On a Mac the fuses live in the Electron framework inside the .app, which @electron/fuses finds from the .app's path.
const fuseTarget = isMac && !process.argv[2] ? macApp : exe

let fail = false
const check = async (name, fn) => {
  try {
    await fn()
    console.log(`  ✓ ${name}`)
  } catch (e) {
    fail = true
    console.log(`  ✗ ${name}\n      ${e.message}`)
  }
}
const kill = (pid) => {
  if (!pid) return
  if (isWin) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'])
  else try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
}

console.log(`Arete ${PKG.version}: packaged app checks (${exe})`)
if (!fs.existsSync(exe)) {
  console.log(`  ✗ no packaged app at ${exe}`)
  process.exit(1)
}

// The fuses electron-builder.yml asks for (the block of `name: true|false` lines under electronFuses:).
const yml = fs.readFileSync('electron-builder.yml', 'utf8').replace(/\r\n/g, '\n') // a Windows checkout has CRLF line ends
const wanted = Object.fromEntries(
  (yml.match(/^electronFuses:\n((?: {2}.+\n)+)/m)?.[1] ?? '').trim().split('\n').map((l) => { const [k, v] = l.trim().split(/:\s*/); return [k, v === 'true'] })
)
const NAMES = { runAsNode: 'RunAsNode', enableCookieEncryption: 'EnableCookieEncryption', enableNodeOptionsEnvironmentVariable: 'EnableNodeOptionsEnvironmentVariable',
  enableNodeCliInspectArguments: 'EnableNodeCliInspectArguments', enableEmbeddedAsarIntegrityValidation: 'EnableEmbeddedAsarIntegrityValidation',
  onlyLoadAppFromAsar: 'OnlyLoadAppFromAsar', grantFileProtocolExtraPrivileges: 'GrantFileProtocolExtraPrivileges' }

await check('the fuses are set as electron-builder.yml asks', async () => {
  if (!Object.keys(wanted).length) throw new Error('no electronFuses in electron-builder.yml')
  const unknown = Object.keys(wanted).filter((k) => !NAMES[k])
  if (unknown.length) throw new Error(`fuses this check doesn't know: ${unknown.join(', ')}`)
  const wire = await getCurrentFuseWire(fuseTarget)
  const wrong = Object.entries(wanted).filter(([k, want]) => wire[FuseV1Options[NAMES[k]]] !== (want ? FUSE.ENABLE : FUSE.DISABLE)).map(([k]) => k)
  if (wrong.length) throw new Error(`not as asked: ${wrong.join(', ')}`)
})

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-packaged-'))
const env = { ...process.env, ARETE_USER_DATA: path.join(root, 'data'), ARETE_BRIDGE_FILE: path.join(root, 'bridge', 'arete-today.json'),
  ARETE_PRAXIS_BRIDGE: path.join(root, 'praxis', 'praxis-today.json'), ARETE_NO_UPDATES: '1' }
const args = process.platform === 'linux' ? ['--no-sandbox'] : []

// With the fuse off, the app ignores ELECTRON_RUN_AS_NODE and starts as itself (and is stopped after a few seconds).
// On a Mac the app must carry a valid signature (ad hoc, '-') or Apple Silicon refuses to start it at all.
if (isMac && !process.argv[2]) {
  await check('the Mac app is signed (ad hoc) and its signature holds', async () => {
    const r = spawnSync('codesign', ['--verify', '--deep', '--strict', macApp], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'codesign failed').trim().split('\n').slice(0, 2).join(' | '))
  })
}

await check("it can't be run as plain Node", async () => {
  const r = spawnSync(exe, ['-e', "process.stdout.write('ran-as-node'); process.exit(0)"], { env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 8000 })
  kill(r.pid)
  if ((r.stdout || '').includes('ran-as-node')) throw new Error('ELECTRON_RUN_AS_NODE still turns the app into Node')
})
fs.rmSync(path.join(root, 'data'), { recursive: true, force: true })

const app = spawn(exe, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
let out = ''
app.stdout.on('data', (b) => (out += b))
app.stderr.on('data', (b) => (out += b))
const logFile = path.join(root, 'data', 'arete.log')
const readLog = () => { try { return fs.readFileSync(logFile, 'utf8') } catch { return '' } }

await check('the packaged app starts, opens its database and loads its page', async () => {
  const t0 = Date.now()
  for (;;) {
    const l = readLog()
    if (/ window loaded/.test(l)) break
    if (/startup FAILED|database open FAILED|window failed to load|window process gone/.test(l)) throw new Error(l.trim().split('\n').slice(-3).join(' | '))
    if (app.exitCode !== null) throw new Error(`the app quit (exit code ${app.exitCode})`)
    if (Date.now() - t0 > 90_000) throw new Error(`the window didn't load within 90 s; log: ${l.trim().split('\n').slice(-3).join(' | ') || '(empty)'}`)
    await new Promise((r) => setTimeout(r, 500))
  }
})

await check('its page talks to Arete (no IPC call refused or failed) and it keeps running', async () => {
  await new Promise((r) => setTimeout(r, 8000))
  if (app.exitCode !== null) throw new Error(`the app quit (exit code ${app.exitCode})`)
  const bad = readLog().split('\n').filter((l) => /REFUSED|FAILED|uncaught|unhandled|window process gone|window unresponsive/.test(l))
  if (bad.length) throw new Error(bad.slice(0, 3).join(' | '))
  if (!fs.existsSync(env.ARETE_BRIDGE_FILE)) throw new Error('no bridge file was written')
})

kill(app.pid)
await new Promise((r) => setTimeout(r, 1500))
if (fail) console.log('\n--- arete.log ---\n' + readLog().split('\n').slice(-30).join('\n') + (out ? '\n--- output ---\n' + out.slice(-2000) : ''))
try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may still hold a file */ }
console.log(fail ? '\nPackaged app checks failed.' : '\nAll packaged app checks passed.')
process.exit(fail ? 1 : 0)
