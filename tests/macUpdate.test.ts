import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bundleOf, cantReplace, shellQuote, swapScript } from '../src/domain/macUpdate'

test('the running bundle is found from the executable', () => {
  assert.equal(bundleOf('/Applications/Praxis.app/Contents/MacOS/Praxis'), '/Applications/Praxis.app')
  assert.equal(bundleOf('/Users/t/Applications/My Apps/Praxis.app/Contents/MacOS/Praxis'), '/Users/t/Applications/My Apps/Praxis.app')
  assert.equal(bundleOf('/usr/local/bin/electron'), null)
  assert.equal(bundleOf('C:\\Program Files\\Praxis\\Praxis.exe'), null)
  assert.equal(bundleOf('/Applications/Praxis.app/Contents/Frameworks/x/Praxis Helper'), null)
})

test('a copy run from the disk image or where it was downloaded is not replaced', () => {
  assert.equal(cantReplace('/Applications/Praxis.app'), null)
  assert.match(cantReplace('/private/var/folders/ab/T/AppTranslocation/1234/d/Praxis.app') ?? '', /Applications/)
  assert.match(cantReplace('/Volumes/Praxis 6.4.0/Praxis.app') ?? '', /disk image/)
  assert.notEqual(cantReplace(null), null)
})

test('quoted arguments mean nothing to the shell', () => {
  const odd = `it's $(touch /tmp/no) "x" \`y\` ; z`
  const r = spawnSync('/bin/bash', ['-c', `printf %s ${shellQuote(odd)}`], { encoding: 'utf8' })
  assert.equal(r.stdout, odd)
})

// The swap itself, run for real with bash on stand-in folders (as on a Mac, minus `open` and `xattr`).
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "praxis swap '"))
  const app = path.join(root, 'Applications', 'Praxis.app')
  const dir = path.join(root, 'update')
  const fresh = path.join(dir, 'new', 'Praxis.app')
  fs.mkdirSync(app, { recursive: true }); fs.writeFileSync(path.join(app, 'v'), 'old')
  fs.mkdirSync(fresh, { recursive: true }); fs.writeFileSync(path.join(fresh, 'v'), 'new')
  const log = path.join(root, 'praxis.log')
  return { root, app, dir, fresh, log, old: path.join(dir, 'old.app') }
}
const runSwap = (s: ReturnType<typeof setup>, pid: number) => {
  const script = path.join(s.root, 'swap.sh')
  fs.writeFileSync(script, swapScript({ pid, app: s.app, fresh: s.fresh, old: s.old, dir: s.dir, log: s.log, relaunch: false }))
  execFileSync('/bin/bash', [script], { timeout: 70_000 })
}
// A process that has already exited (process.execPath runs everywhere; /bin/true isn't on a Mac).
const deadPid = () => { const p = spawnSync(process.execPath, ['-e', '']); assert.ok(p.pid !== undefined && p.pid > 1); return p.pid }

test('once Praxis has quit, the new copy takes the old one\'s place and the update folder goes', () => {
  const s = setup()
  runSwap(s, deadPid())
  assert.equal(fs.readFileSync(path.join(s.app, 'v'), 'utf8'), 'new')
  assert.equal(fs.existsSync(s.dir), false)
  assert.match(fs.readFileSync(s.log, 'utf8'), /swapped in the new copy/)
})

test('if the new copy can\'t be moved in, the old one is put back', () => {
  const s = setup()
  fs.rmSync(path.dirname(s.fresh), { recursive: true })
  runSwap(s, deadPid())
  assert.equal(fs.readFileSync(path.join(s.app, 'v'), 'utf8'), 'old')
  assert.match(fs.readFileSync(s.log, 'utf8'), /put the old one back/)
})

test('the swapping script names no data and opens the app only when asked', () => {
  const base = { pid: 42, app: '/Applications/Praxis.app', fresh: '/tmp/u/new/Praxis.app', old: '/tmp/u/old.app', dir: '/tmp/u', log: '/x/praxis.log' }
  assert.match(swapScript({ ...base, relaunch: true }), /open "\$app"/)
  assert.doesNotMatch(swapScript({ ...base, relaunch: false }), /open "\$app"/)
  assert.match(swapScript({ ...base, relaunch: false }), /kill -0 42/)
})
