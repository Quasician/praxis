import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bridgeQuiet, PRAXIS_QUIET_MS, QUIET_GRACE_MS, quietFor, writtenAtOf } from '../src/shared/bridgeQuiet.ts'

const now = Date.parse('2026-12-01T12:00:00Z')
const openedLongAgo = now - 3600_000
const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString()

test('no file means Praxis was never installed here: nothing to say', () => {
  assert.deepEqual(bridgeQuiet(null, now, openedLongAgo), { state: 'never' })
  assert.deepEqual(bridgeQuiet(undefined, now, openedLongAgo), { state: 'never' })
})

test('a file from yesterday is normal for Praxis; two days without a write is quiet', () => {
  assert.equal(bridgeQuiet(hoursAgo(1), now, openedLongAgo).state, 'live')
  assert.equal(bridgeQuiet(hoursAgo(30), now, openedLongAgo).state, 'live')
  assert.equal(bridgeQuiet(new Date(now - PRAXIS_QUIET_MS).toISOString(), now, openedLongAgo).state, 'live')
  const q = bridgeQuiet(hoursAgo(72), now, openedLongAgo)
  assert.equal(q.state, 'quiet')
  assert.equal(q.state === 'quiet' && q.at, now - 72 * 3600_000)
})

test('just after the window opens, an old file is given time before it counts as quiet', () => {
  assert.equal(bridgeQuiet(hoursAgo(72), now, now - 60_000).state, 'live')
  assert.equal(bridgeQuiet(hoursAgo(72), now, now - QUIET_GRACE_MS - 1).state, 'quiet')
})

test('a file with no readable date is quiet (after the grace), never mistaken for missing', () => {
  assert.equal(bridgeQuiet('', now, openedLongAgo).state, 'quiet')
  assert.equal(bridgeQuiet('not a date', now, now).state, 'live')
})

test('the threshold can be given', () => {
  assert.equal(bridgeQuiet(hoursAgo(3), now, openedLongAgo, 2 * 3600_000).state, 'quiet')
})

test('quietFor says hours under two days, then days', () => {
  assert.equal(quietFor(now - 30 * 3600_000, now), '30 hours')
  assert.equal(quietFor(now - 50 * 3600_000, now), '2 days')
  assert.equal(quietFor(now - 9 * 24 * 3600_000, now), '9 days')
  assert.equal(quietFor(NaN, now), 'a while')
})

test("writtenAtOf reads the other app's writtenAt whatever day the file is from", () => {
  assert.equal(writtenAtOf(JSON.stringify({ app: 'praxis', version: 1, date: '2026-11-20', writtenAt: '2026-11-20T08:00:00.000Z' }), 'praxis'), '2026-11-20T08:00:00.000Z')
  assert.equal(writtenAtOf(JSON.stringify({ app: 'praxis', version: 1 }), 'praxis'), '')
  assert.equal(writtenAtOf(JSON.stringify({ app: 'arete', writtenAt: 'x' }), 'praxis'), null)
  assert.equal(writtenAtOf('{half a fi', 'praxis'), null)
  assert.equal(writtenAtOf(null, 'praxis'), null)
})
