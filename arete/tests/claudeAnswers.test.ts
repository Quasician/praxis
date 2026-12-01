// Claude's meal estimate and Claude Code's output are read without trusting their shape: a usable answer comes
// through with sane numbers, anything else is a clear "try again", never a crash.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { parseEstimate } from '../src/main/estimate.ts'
import { outputOf } from '../src/main/claudeCode.ts'

const CLEAN = /unexpected form|sensible calories/

test('an estimate with text where a number goes keeps what it can', () => {
  assert.deepEqual(parseEstimate('{"kcal": 700, "kcal_low": "a lot", "kcal_high": 900, "protein_g": null, "note": 5}'), {
    kcal: 700, kcalLow: 700, kcalHigh: 900, proteinG: 0, note: ''
  })
  assert.equal(parseEstimate('{"kcal": 50, "kcal_low": -400}').kcalLow, 0, 'never below zero')
  assert.throws(() => parseEstimate('{"kcal": "700"}'), /sensible calories/)
})

test("Claude Code's output: null, a list, text or a list as the answer all read as nothing", () => {
  for (const s of ['null', '[1,2]', 'oops', '', '"text"', '{"structured_output": [1]}', '{"structured_output": "x", "result": 4}']) {
    assert.equal(outputOf(s).structured_output, undefined, s)
  }
  assert.deepEqual(outputOf('{"structured_output": {"kcal": 1}, "result": "ok"}').structured_output, { kcal: 1 })
  assert.equal(outputOf('{"authMethod": "claude.ai"}').authMethod, 'claude.ai')
})

test('property: any reply text gives a sane estimate or a clean "try again", never a crash', () => {
  const field = fc.oneof(fc.double(), fc.integer({ min: -20_000, max: 20_000 }), fc.string(), fc.constant(null), fc.jsonValue())
  const reply = fc.record({ kcal: field, kcal_low: field, kcal_high: field, protein_g: field, note: field }, { requiredKeys: [] })
  fc.assert(
    fc.property(fc.oneof(fc.string(), fc.jsonValue().map((j) => JSON.stringify(j)), reply.map((r) => `Sure: ${JSON.stringify(r)} hope that helps`)), (text) => {
      let e
      try {
        e = parseEstimate(text)
      } catch (err) {
        assert.ok(err instanceof Error && CLEAN.test(err.message), String(err))
        return
      }
      assert.ok(e.kcal >= 0 && e.kcal <= 10_000)
      assert.ok(e.kcalLow >= 0 && e.kcalLow <= e.kcal && e.kcal <= e.kcalHigh && e.kcalHigh <= 10_000)
      assert.ok(e.proteinG >= 0 && e.proteinG <= 500)
      assert.ok(e.note.length <= 120)
    }),
    { numRuns: 1000 }
  )
})

test('property: any Claude Code output reads without throwing', () => {
  fc.assert(fc.property(fc.oneof(fc.string(), fc.jsonValue().map((j) => JSON.stringify(j))), (s) => {
    const o = outputOf(s)
    if (o.structured_output) assert.ok(typeof o.structured_output === 'object' && !Array.isArray(o.structured_output))
  }), { numRuns: 500 })
})
