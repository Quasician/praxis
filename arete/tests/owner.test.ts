// One owner of Arete's outside writes at a time: Arete, or Praxis once Arete has moved in (src/shared/owner.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { areteQuiet, HANDOVER_SECRETS, moveInProblem, ownership, parseAreteOwner, parseKeysRequest, parsePraxisClaim, STALE_MS, takenBack, versionAtLeast, type AreteOwner, type PraxisClaim } from '../src/shared/owner.ts'
import { SECRET_NAMES } from '../src/shared/types.ts'

const now = Date.parse('2026-12-11T18:00:00.000Z')
const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString()
const arete = (o: Partial<AreteOwner> = {}): AreteOwner => ({ version: '0.34.0', heartbeat: at(0), quietAt: null, takenBackAt: null, ...o })
const claim = (minutesAgo: number): PraxisClaim => ({ claimedAt: at(minutesAgo), version: '6.0.0' })

test('the files are read tolerantly: anything unreadable is no file', () => {
  assert.deepEqual(parseAreteOwner({ version: '0.34.0', heartbeat: at(1) }), { version: '0.34.0', heartbeat: at(1), quietAt: null, takenBackAt: null })
  assert.deepEqual(parseAreteOwner({ version: '0.34.0', heartbeat: at(1), quietAt: at(2), takenBackAt: 'soon', extra: 1 }), { version: '0.34.0', heartbeat: at(1), quietAt: at(2), takenBackAt: null })
  for (const bad of [null, [], 'x', {}, { version: '0.34', heartbeat: at(1) }, { version: '0.34.0', heartbeat: 'never' }]) assert.equal(parseAreteOwner(bad), null)
  assert.deepEqual(parsePraxisClaim({ claimedAt: at(3), version: '6.0.0' }), claim(3))
  for (const bad of [null, { claimedAt: at(3) }, { version: '6.0.0' }, { claimedAt: 5, version: '6.0.0' }]) assert.equal(parsePraxisClaim(bad), null)
})

test('versions compare part by part', () => {
  assert.ok(versionAtLeast('0.34.0', '0.34.0'))
  assert.ok(versionAtLeast('0.34.1', '0.34.0'))
  assert.ok(versionAtLeast('1.0.0', '0.34.0'))
  assert.ok(versionAtLeast('0.100.0', '0.34.0'))
  assert.ok(!versionAtLeast('0.33.9', '0.34.0'))
  assert.ok(!versionAtLeast('0.9.0', '0.34.0'))
})

test('Praxis moves in only beside an Arete that knows to hand over', () => {
  assert.match(moveInProblem(null) ?? '', /Open Arete once/)
  assert.match(moveInProblem(arete({ version: '0.33.0' })) ?? '', /updating itself/)
  assert.equal(moveInProblem(arete()), null)
})

test('no claim: Arete owns; a running Arete that has not gone quiet yet: handing over', () => {
  assert.deepEqual(ownership(arete(), null, now), { owner: 'arete', why: 'no-claim' })
  assert.deepEqual(ownership(arete({ heartbeat: at(1) }), claim(0), now), { owner: 'handing-over' })
  assert.deepEqual(ownership(arete({ quietAt: at(5) }), claim(1), now), { owner: 'handing-over' }, 'quiet for an older claim is not quiet for this one')
})

test('Praxis owns once Arete went quiet for its claim, or Arete is not running', () => {
  assert.deepEqual(ownership(arete({ quietAt: at(0) }), claim(1), now), { owner: 'praxis' })
  assert.deepEqual(ownership(arete({ heartbeat: new Date(now - STALE_MS - 1).toISOString() }), claim(0), now), { owner: 'praxis' })
  assert.deepEqual(ownership(arete({ heartbeat: new Date(now - STALE_MS).toISOString() }), claim(0), now), { owner: 'handing-over' })
  assert.deepEqual(ownership(null, claim(0), now), { owner: 'praxis' })
})

test('Use Arete again: a take-back newer than the claim gives Arete its writes back, and a newer claim takes them again', () => {
  const back = arete({ quietAt: at(10), takenBackAt: at(2) })
  assert.ok(takenBack(back, claim(10)))
  assert.deepEqual(ownership(back, claim(10), now), { owner: 'arete', why: 'taken-back' })
  assert.ok(!areteQuiet(back, claim(10)))
  assert.ok(!takenBack(back, claim(1)))
  assert.ok(areteQuiet(back, claim(1)))
  assert.deepEqual(ownership(back, claim(1), now), { owner: 'handing-over' })
  assert.ok(!takenBack(back, null))
})

test("Arete is quiet while there's a claim it hasn't taken back", () => {
  assert.ok(!areteQuiet(null, null))
  assert.ok(!areteQuiet(arete(), null))
  assert.ok(areteQuiet(null, claim(5)))
  assert.ok(areteQuiet(arete({ takenBackAt: at(10) }), claim(5)))
  assert.ok(!areteQuiet(arete({ takenBackAt: at(1) }), claim(5)))
})

test("0.35: Praxis's ask for the keys is read strictly, and asks only for keys Arete hands over", () => {
  const ok = { port: 4321, token: 'abcdefghijklmnop-_0123', want: ['hevy', 'garmin', 'todoist', 'hevy', 'nope'] }
  assert.deepEqual(parseKeysRequest(ok), { port: 4321, token: ok.token, want: ['hevy', 'garmin'] })
  for (const bad of [null, [], { ...ok, port: 0 }, { ...ok, port: 70000 }, { ...ok, port: 1.5 }, { ...ok, token: 'short' },
    { ...ok, token: 'has spaces in it, not allowed' }, { ...ok, want: 'hevy' }]) {
    assert.equal(parseKeysRequest(bad), null, JSON.stringify(bad))
  }
  assert.deepEqual([...HANDOVER_SECRETS].sort(), SECRET_NAMES.filter((n) => n !== 'todoist').sort(), 'every key but Todoist goes over')
})
