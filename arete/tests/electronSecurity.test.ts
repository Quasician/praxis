// The desktop app's safety settings, checked in the source so a new window or a new IPC handler can't quietly drop them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const read = (f: string) => fs.readFileSync(f, 'utf8')
const filesIn = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? filesIn(path.join(dir, d.name)) : /\.(ts|tsx)$/.test(d.name) ? [path.join(dir, d.name)] : []
  )
const mainFiles = filesIn(path.join('src', 'main'))

/** The text of the object literal passed to each `new BrowserWindow(`. */
function windowOptions(src: string): string[] {
  const out: string[] = []
  for (let i = src.indexOf('new BrowserWindow('); i >= 0; i = src.indexOf('new BrowserWindow(', i + 1)) {
    const start = src.indexOf('{', i)
    let depth = 0
    let j = start
    for (; j < src.length; j++) {
      if (src[j] === '{') depth++
      else if (src[j] === '}' && --depth === 0) break
    }
    out.push(src.slice(start, j + 1))
  }
  return out
}

test('every window is sandboxed and isolated, with no Node in the page', () => {
  let windows = 0
  for (const f of mainFiles) {
    for (const opts of windowOptions(read(f))) {
      windows++
      const where = `${f}: ${opts.slice(0, 80)}…`
      const prefs = opts.match(/webPreferences:\s*\{[^}]*\}/)?.[0]
      assert.ok(prefs, `a window without webPreferences in ${where}`)
      assert.match(prefs, /contextIsolation:\s*true/, `contextIsolation isn't on in ${where}`)
      assert.match(prefs, /sandbox:\s*true/, `sandbox isn't on in ${where}`)
      assert.doesNotMatch(prefs, /nodeIntegration(InWorker|InSubFrames)?:\s*true/, `Node is turned on in a page in ${where}`)
      assert.doesNotMatch(
        prefs,
        /webSecurity:\s*false|allowRunningInsecureContent:\s*true|experimentalFeatures:\s*true|webviewTag:\s*true/,
        `a safety setting is off in ${where}`
      )
      assert.doesNotMatch(opts.slice(opts.indexOf('webPreferences')), /\.\.\./, `something is spread over webPreferences in ${where}`)
    }
  }
  assert.ok(windows >= 1, 'found no windows: is the scan still finding them?')
})

test("every IPC handler checks the call came from Arete's own page", () => {
  let handlers = 0
  for (const f of mainFiles) {
    const src = read(f)
    const registered = src.match(/ipcMain\s*\.\s*(handle|handleOnce|on|once|addListener)\s*\(/g) ?? []
    if (!registered.length) continue
    handlers += registered.length
    const checks = src.match(/assertAppSender\(\s*event\s*,/g) ?? []
    assert.equal(checks.length, registered.length, `${f}: every ipcMain handler must call assertAppSender(event, …) first`)
  }
  assert.ok(handlers >= 2, 'found no IPC handlers: is the scan still finding them?')
})

test('the window only opens https links outside Arete, and never navigates away', () => {
  const src = read(path.join('src', 'main', 'index.ts'))
  assert.match(src, /setWindowOpenHandler\(\(\{ url \}\) => \{\s*if \(url\.startsWith\('https:\/\/'\)\)/)
  assert.match(src, /'will-navigate'/)
})

test('the page carries a strict Content Security Policy', () => {
  const html = read(path.join('src', 'renderer', 'index.html'))
  const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)?.[1]
  assert.ok(csp, 'no CSP in index.html')
  const rules = Object.fromEntries(csp.split(/;\s*/).map((r) => { const [k, ...v] = r.trim().split(/\s+/); return [k, v] }))
  assert.deepEqual(rules['script-src'], ["'self'"])
  for (const [k, v] of Object.entries(rules)) {
    assert.ok(!v.includes("'unsafe-eval'"), `${k} allows eval`)
    assert.ok(!v.some((s) => s === '*' || s === 'http:' || s === 'https:'), `${k} allows any site`)
  }
})

test("the installed app's Electron fuses stay locked down", () => {
  const yml = read('electron-builder.yml').replace(/\r\n/g, '\n')
  const block = yml.match(/^electronFuses:\n((?: {2}.+\n)+)/m)?.[1] ?? ''
  const fuses = Object.fromEntries(block.trim().split('\n').map((l) => { const [k, v] = l.trim().split(/:\s*/); return [k, v] }))
  assert.deepEqual(fuses, {
    runAsNode: 'false',
    enableNodeOptionsEnvironmentVariable: 'false',
    enableNodeCliInspectArguments: 'false',
    enableEmbeddedAsarIntegrityValidation: 'true',
    onlyLoadAppFromAsar: 'true'
  })
  assert.doesNotMatch(yml, /^asar:\s*false/m, 'the fuses need the app packed in app.asar')
})

test('the Mac app gets the same fuses and a signature it can start with', () => {
  const yml = read('electron-builder.yml').replace(/\r\n/g, '\n')
  // One electronFuses block, at the top level, so the Mac and Windows builds share it.
  assert.equal(yml.match(/electronFuses:/g)?.length, 1, 'the fuses are set once, for every platform')
  const mac = yml.match(/^mac:\n((?: {2}.+\n)+)/m)?.[1] ?? ''
  assert.ok(mac, 'electron-builder.yml has a mac section')
  // Apple Silicon only runs signed code: unsigned (null) would not open at all. Ad hoc ('-') until there is a Developer ID.
  assert.match(mac, /^ {2}identity: '-'$/m)
  assert.match(mac, /arch: \[arm64\]/)
})
