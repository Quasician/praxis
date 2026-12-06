import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// A stand-in for `claude`: answers --version, auth status, and -p with a structured answer. It records what it was given.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-fake-claude-'))
const bin = path.join(dir, 'claude')
const log = path.join(dir, 'calls.json')
fs.writeFileSync(
  bin,
  `#!/usr/bin/env node
const fs = require('fs'); const args = process.argv.slice(2); let input = '';
process.stdin.on('data', (d) => (input += d)); process.stdin.on('end', () => {
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, input, key: process.env.ANTHROPIC_API_KEY || null, cwd: process.cwd() }) + '\\n');
  if (args[0] === '--version') return console.log('2.5.1 (Claude Code)');
  if (args[0] === 'auth') { console.log(JSON.stringify({ authMethod: process.env.FAKE_SIGNED_OUT ? 'none' : 'claude.ai' })); process.exit(process.env.FAKE_SIGNED_OUT ? 1 : 0); }
  console.log(JSON.stringify({ structured_output: { kcal: 640, kcal_low: 520, kcal_high: 780, protein_g: 41, note: 'assumes 5 oz salmon' } }));
});`
)
fs.chmodSync(bin, 0o755)
process.env['ARETE_CLAUDE_BIN'] = bin
process.env['ANTHROPIC_API_KEY'] = 'should-not-reach-claude-code'

test('meal estimates go through Claude Code when it is signed in, with no key and no tools', async () => {
  const { estimateMeal, estimateWith } = await import('../src/main/estimate.ts')
  assert.equal(await estimateWith(null), 'claude-code')
  const e = await estimateMeal({ description: 'salmon bowl with rice', portion: 'normal', slot: 'lunch' }, null)
  assert.deepEqual(e, { kcal: 640, kcalLow: 520, kcalHigh: 780, proteinG: 41, note: 'assumes 5 oz salmon' })
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const ask = calls.find((c) => c.args[0] === '-p')
  assert.ok(ask.input.includes('salmon bowl with rice'))
  assert.equal(ask.key, null, 'an API key in the environment would bill the API instead of the subscription')
  assert.equal(ask.args[ask.args.indexOf('--tools') + 1], '', 'no tools')
  assert.ok(ask.args.includes('--json-schema'))
  await new Promise((r) => setTimeout(r, 200)) // the folder is removed just after the answer comes back
  assert.ok(!fs.existsSync(ask.cwd), 'its empty working folder is cleaned up')
})

test('signed out: the key is the fallback; with neither, it says what to do', async () => {
  process.env['FAKE_SIGNED_OUT'] = '1'
  const { claudeCodeStatus } = await import('../src/main/claudeCode.ts')
  const s = await claudeCodeStatus(true)
  assert.deepEqual(s, { installed: true, loggedIn: false, version: '2.5.1' })
  const { estimateMeal, estimateWith } = await import('../src/main/estimate.ts')
  assert.equal(await estimateWith('sk-test'), 'api')
  assert.equal(await estimateWith(null), null)
  await assert.rejects(estimateMeal({ description: 'x', portion: 'normal', slot: 'lunch' }, null), /Connect Claude in Connections/)
  delete process.env['FAKE_SIGNED_OUT']
  await claudeCodeStatus(true)
})
