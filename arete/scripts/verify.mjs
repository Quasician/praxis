// `npm run verify`: every check CI runs, in CI's order, so a change is checked the same way before it is pushed.
// `npm run verify -- --quick` stops after the tests, the type check and the audit (no build, no proofs).
// Stops at the first failure. Its Lean proofs are in the repo's one Lean project and checked by the root's verify.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'

const quick = process.argv.includes('--quick')
const win = process.platform === 'win32'
const has = (cmd) => spawnSync(win ? 'where' : 'which', [cmd], { stdio: 'ignore' }).status === 0
const skipped = []

function run(label, cmd, args, opts = {}) {
  console.log(`\n▶ ${label}`)
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: win, ...opts })
  if (r.status !== 0) {
    console.error(`\n✗ ${label} failed.`)
    process.exit(r.status ?? 1)
  }
}

// Lint runs once the repo has a `lint` script (it is being added separately).
if (JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts?.lint) run('Lint', 'npm', ['run', 'lint'])
run('Tests', 'npm', ['test'])
// What ships must have no high or critical advisory; build tooling is listed but does not fail (as in CI).
run('Audit: what ships', 'npm', ['audit', '--omit=dev', '--audit-level=high'])
if (spawnSync('npm', ['audit'], { stdio: 'inherit', shell: win }).status !== 0)
  console.warn('⚠ npm audit lists advisories in build tooling (above). CI reports these as a warning.')

if (quick) run('Type check', 'npm', ['run', 'typecheck'])
else {
  // Arete has no window of its own any more: its screens are checked inside Praxis's app checks.
  run('Type check', 'npm', ['run', 'typecheck'])
  // Its Lean proofs live in the repo's one Lean project (../lean); the root's `npm run verify` checks them.
}

console.log(`\n✓ verify passed${quick ? ' (quick)' : ''}.`)
if (skipped.length) console.log(`  Skipped: ${skipped.join('; ')}. CI runs these.`)
