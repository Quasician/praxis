import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { isAppSender, type AppPage } from '../src/shared/ipcSender.ts'

const installed: AppPage = { file: 'file:///C:/Users/me/AppData/Local/Programs/Arete/resources/app.asar/out/renderer/index.html' }
const dev: AppPage = { file: 'file:///home/me/arete/out/renderer/index.html', dev: 'http://localhost:5173' }

test("Arete's own page may call the main process", () => {
  assert.equal(isAppSender(installed.file, true, installed), true)
  assert.equal(isAppSender(installed.file + '#/settings', true, installed), true)
  assert.equal(isAppSender('file:///c:/Users/me/AppData/Local/Programs/Arete/resources/app.asar/out/renderer/index.html', true, installed), true)
  assert.equal(isAppSender('file:///home/me/arete/out/renderer/index.html', true, dev), true)
  assert.equal(isAppSender('http://localhost:5173/', true, dev), true)
  assert.equal(isAppSender('http://localhost:5173/src/page?x=1', true, dev), true)
  const spaced: AppPage = { file: 'file:///C:/Program%20Files/Arete/resources/app.asar/out/renderer/index.html' }
  assert.equal(isAppSender('file:///C:/Program Files/Arete/resources/app.asar/out/renderer/index.html', true, spaced), true)
})

test('anything else is refused', () => {
  for (const url of [
    'https://example.com/',
    'http://localhost:5173/',
    'file:///C:/Users/me/Downloads/evil.html',
    'file:///C:/Users/me/AppData/Local/Programs/Arete/resources/app.asar/out/renderer/other.html',
    'file://server/share/out/renderer/index.html',
    'data:text/html,<script>1</script>',
    'about:blank',
    'devtools://devtools/bundled/inspector.html',
    '',
    'not a url'
  ])
    assert.equal(isAppSender(url, true, installed), false, url)
  assert.equal(isAppSender(null, true, installed), false)
  assert.equal(isAppSender(undefined, true, installed), false)
})

test('the dev server is trusted only while developing, and only its own origin', () => {
  assert.equal(isAppSender('http://localhost:5174/', true, dev), false)
  assert.equal(isAppSender('https://localhost:5173/', true, dev), false)
  assert.equal(isAppSender('http://localhost:5173/', true, { ...dev, dev: null }), false)
  assert.equal(isAppSender('http://localhost:5173/', true, { ...dev, dev: 'not a url' }), false)
})

test("an iframe inside Arete's page is refused", () => {
  assert.equal(isAppSender(installed.file, false, installed), false)
})

test('property: a page other than the app file never passes', () => {
  fc.assert(
    fc.property(fc.oneof(fc.webUrl(), fc.string()), fc.boolean(), (url, top) => isAppSender(url, top, installed) === false)
  )
})
