import test from 'node:test'
import assert from 'node:assert/strict'
import { isNewer, readLatestRelease } from '../src/domain/macRelease'

const release = (over: Record<string, unknown> = {}) => ({
  tag_name: 'v0.34.0',
  html_url: 'https://github.com/Quasician/praxis/releases/tag/v0.34.0',
  assets: [
    { name: 'Praxis-Setup-0.34.0.exe', browser_download_url: 'https://github.com/Quasician/praxis/releases/download/v0.34.0/Praxis-Setup-0.34.0.exe' },
    { name: 'Praxis-0.34.0-arm64.dmg', browser_download_url: 'https://github.com/Quasician/praxis/releases/download/v0.34.0/Praxis-0.34.0-arm64.dmg' },
    { name: 'latest.yml', browser_download_url: 'https://github.com/Quasician/praxis/releases/download/v0.34.0/latest.yml' }
  ],
  ...over
})

test('the latest release links straight to the Mac disk image', () => {
  assert.deepEqual(readLatestRelease(release()), {
    ok: true,
    value: { version: '0.34.0', url: 'https://github.com/Quasician/praxis/releases/download/v0.34.0/Praxis-0.34.0-arm64.dmg' }
  })
})

test('a release without a Mac file links to its page', () => {
  const r = readLatestRelease(release({ assets: [{ name: 'Praxis-Setup-0.34.0.exe', browser_download_url: 'https://github.com/x.exe' }] }))
  assert.deepEqual(r, { ok: true, value: { version: '0.34.0', url: 'https://github.com/Quasician/praxis/releases/tag/v0.34.0' } })
  assert.equal(readLatestRelease(release({ assets: undefined })).ok, true)
  // One odd asset doesn't hide the rest.
  const odd = readLatestRelease(release({ assets: [{ name: 3 }, ...release().assets] }))
  assert.ok(odd.ok && odd.value.url.endsWith('-arm64.dmg'))
})

test('only links to GitHub are followed, and a bad answer is an error that names no value', () => {
  assert.equal(readLatestRelease(release({ html_url: 'https://example.com/arete' })).ok, false)
  const elsewhere = readLatestRelease(release({ assets: [{ name: 'Praxis-0.34.0-arm64.dmg', browser_download_url: 'https://example.com/a.dmg' }] }))
  assert.ok(elsewhere.ok && elsewhere.value.url.startsWith('https://github.com/Quasician/praxis/'))
  const bad = readLatestRelease({ tag_name: 'nightly', html_url: 'https://github.com/Quasician/praxis' })
  assert.equal(bad.ok, false)
  assert.ok(!bad.ok && !bad.error.includes('nightly'))
  assert.equal(readLatestRelease(null).ok, false)
  assert.equal(readLatestRelease('v1.0.0').ok, false)
})

test('only a plain version is a release; the Mac file is the Apple Silicon disk image itself', () => {
  assert.deepEqual(readLatestRelease(release({ tag_name: '1.2.3' })), { ok: true, value: { version: '1.2.3', url: release().assets[1]?.browser_download_url } })
  for (const tag of ['v1.2', 'v1.2.3-beta', 'xv1.2.3', 'v1.2.3.4', 'v.1.2']) assert.equal(readLatestRelease(release({ tag_name: tag })).ok, false, tag)
  const page = 'https://github.com/Quasician/praxis/releases/tag/v0.34.0'
  const only = (name: string) => readLatestRelease(release({ assets: [{ name, browser_download_url: `https://github.com/Quasician/praxis/${name}` }] }))
  assert.deepEqual(only('Praxis-0.34.0-arm64.dmg.blockmap'), { ok: true, value: { version: '0.34.0', url: page } })
  assert.deepEqual(only('Praxis-0.34.0-x64.dmg'), { ok: true, value: { version: '0.34.0', url: page } })
  assert.deepEqual(only('Praxis-0.34.0arm64.dmg'), { ok: true, value: { version: '0.34.0', url: page } })
  assert.deepEqual(only('Praxis-0.34.0-arm64Xdmg'), { ok: true, value: { version: '0.34.0', url: page } })
  assert.deepEqual(readLatestRelease(release({ assets: 'none' })), { ok: true, value: { version: '0.34.0', url: page } })
})

test('versions compare part by part, as numbers', () => {
  assert.equal(isNewer('0.34.0', '0.33.0'), true)
  assert.equal(isNewer('0.33.1', '0.33.0'), true)
  assert.equal(isNewer('1.0.0', '0.99.9'), true)
  assert.equal(isNewer('0.10.0', '0.9.0'), true)
  assert.equal(isNewer('0.33.0', '0.33.0'), false)
  assert.equal(isNewer('0.32.9', '0.33.0'), false)
  assert.equal(isNewer('0.33.0', '0.33.10'), false)
})
