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

// 6.4: the Mac copy updates itself from the release's zip, checked against GitHub's sha256 of it.
const SHA = 'ab'.repeat(32)
const zipAsset = (over: Record<string, unknown> = {}) => ({
  name: 'Praxis-0.34.0-arm64.zip',
  browser_download_url: 'https://github.com/Quasician/praxis/releases/download/v0.34.0/Praxis-0.34.0-arm64.zip',
  digest: `sha256:${SHA}`,
  size: 1234,
  ...over
})

test('a release with the Mac zip and its checksum can be installed by Praxis itself', () => {
  const r = readLatestRelease(release({ assets: [...release().assets, zipAsset()] }))
  assert.ok(r.ok)
  assert.deepEqual(r.value.zip, { url: zipAsset().browser_download_url, sha256: SHA, size: 1234 })
  assert.ok(r.value.url.endsWith('-arm64.dmg'), 'the disk image is still the fallback')
  // GitHub may write the checksum in capitals; it is compared in lowercase.
  const upper = readLatestRelease(release({ assets: [zipAsset({ digest: `SHA256:${SHA.toUpperCase()}`, size: null })] }))
  assert.ok(upper.ok)
  assert.deepEqual(upper.value.zip, { url: zipAsset().browser_download_url, sha256: SHA })
})

test('no checksum, a wrong one, another version or another host: no self-update, only the notice', () => {
  const zipOf = (a: Record<string, unknown>) => { const r = readLatestRelease(release({ assets: [...release().assets, a] })); return r.ok ? r.value.zip : 'error' }
  assert.equal(zipOf(zipAsset({ digest: undefined })), undefined)
  assert.equal(zipOf(zipAsset({ digest: null })), undefined)
  assert.equal(zipOf(zipAsset({ digest: 'sha512:' + SHA })), undefined)
  assert.equal(zipOf(zipAsset({ digest: 'sha256:' + SHA.slice(2) })), undefined)
  assert.equal(zipOf(zipAsset({ name: 'Praxis-0.33.0-arm64.zip' })), undefined)
  assert.equal(zipOf(zipAsset({ name: 'Praxis-0.34.0-x64.zip' })), undefined)
  // A link off GitHub makes the asset unreadable, so it is dropped, never followed.
  assert.equal(zipOf(zipAsset({ browser_download_url: 'https://example.com/Praxis-0.34.0-arm64.zip' })), undefined)
})

test('only the release checks\' stand-in on 127.0.0.1 is accepted, and only when asked for', () => {
  const local = { tag_name: 'v0.34.0', html_url: 'http://127.0.0.1:4800/release', assets: [zipAsset({ browser_download_url: 'http://127.0.0.1:4800/Praxis-0.34.0-arm64.zip' })] }
  assert.equal(readLatestRelease(local).ok, false)
  const r = readLatestRelease(local, true)
  assert.ok(r.ok && r.value.zip?.url === 'http://127.0.0.1:4800/Praxis-0.34.0-arm64.zip')
  assert.equal(readLatestRelease({ ...local, html_url: 'http://localhost:4800/release' }, true).ok, false)
  assert.equal(readLatestRelease({ ...local, html_url: 'http://127.0.0.1.evil.test:4800/release' }, true).ok, false)
})
