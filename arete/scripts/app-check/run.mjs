// Release checks: starts the built Arete (Electron, out/) in a real window on a data folder of its own, against
// stand-ins for Hevy and Garmin, and clicks through the main screens the way you would: keys saved and synced, habits,
// food, weight, training, sleep, the recovery card on the strength goals, the bridge file for Praxis, and Settings →
// Backups (a copy made, then restored). Every release waits for these to pass (.github/workflows/release.yml).
//
//   npm run build && npm run check:app          (on Linux without a desktop: xvfb-run -a npm run check:app)
//
// Set ARETE_CHECK_SHOTS=folder to keep a screenshot after each step.
import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkAreteToday, examplePraxisToday } from '../../src/shared/bridgeContract.ts'
import { RESTORE_WORD } from '../../src/shared/backup.ts'
import { BENCH, RAISE, startFakeServices } from './fake-services.mjs'

const PKG = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const FAKE_PORT = Number(process.env.ARETE_CHECK_FAKE_PORT) || 4881
const SHOTS = process.env.ARETE_CHECK_SHOTS || ''
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// Arete's main process runs on the real clock, so the checks need the whole run inside one day.
for (;;) {
  const n = new Date()
  if (n.getHours() < 23 || n.getMinutes() < 50) break
  console.log('Waiting for midnight to pass, so the checks run inside one day.')
  await new Promise((r) => setTimeout(r, 60_000))
}
const now = new Date()
const today = ymd(now)

// ---------- a data folder, a backup folder and the bridge files, all thrown away afterwards ----------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-check-'))
const dataDir = path.join(root, 'data')
const backupParent = path.join(root, 'OneDrive')
const bridgeFile = path.join(root, 'bridge', 'arete-today.json')
const praxisFile = path.join(root, 'praxis', 'praxis-today.json')
// 0.34: where Praxis says it has moved Arete in (absent until the handover check writes it).
const claimFile = path.join(root, 'praxis', 'praxis-claim.json')
for (const d of [dataDir, backupParent, path.dirname(bridgeFile), path.dirname(praxisFile)]) fs.mkdirSync(d, { recursive: true })
// Praxis's side of the bridge, as Praxis writes it today (the contract's own example).
fs.writeFileSync(praxisFile, JSON.stringify(examplePraxisToday(today)))

const fake = startFakeServices(FAKE_PORT, now)
const base = `http://127.0.0.1:${FAKE_PORT}`
const env = { ...process.env, ARETE_USER_DATA: dataDir, ARETE_HEVY_BASE: base, ARETE_GARMIN_BASE: base, ARETE_TODOIST_BASE: base,
  ARETE_BRIDGE_FILE: bridgeFile, ARETE_PRAXIS_BRIDGE: praxisFile, ARETE_CLAUDE_BIN: path.join(root, 'no-claude'),
  ARETE_PRAXIS_CLAIM: claimFile }
delete env.NODE_OPTIONS   // Electron refuses some Node options; the app doesn't need any
delete env.ELECTRON_RUN_AS_NODE

const results = []
const pageErrors = []
let app = null
let win = null

async function launch() {
  app = await electron.launch({ args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '.'], env, timeout: 60_000 })
  // Linux without a keyring has no OS encryption; let keys be saved there as Windows would with DPAPI.
  await app.evaluate(({ safeStorage }) => {
    if (process.platform === 'linux' && !safeStorage.isEncryptionAvailable()) safeStorage.setUsePlainTextEncryption(true)
  })
  win = await app.firstWindow()
  win.on('pageerror', (e) => pageErrors.push(e.message))
  win.setDefaultTimeout(15_000)
  await win.waitForSelector('nav')
}

async function check(name, fn) {
  try {
    await fn()
    results.push([true, name])
    console.log(`  ✓ ${name}`)
  } catch (e) {
    results.push([false, name, e.message])
    console.log(`  ✗ ${name}\n      ${String(e.message).split('\n')[0]}`)
  }
  if (SHOTS && win && !win.isClosed()) {
    fs.mkdirSync(SHOTS, { recursive: true })
    await win.screenshot({ path: path.join(SHOTS, `${results.length}-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 60)}.png`) }).catch(() => undefined)
  }
}

async function waitFor(fn, what, ms = 15_000) {
  const t0 = Date.now()
  for (;;) {
    try {
      const v = await fn()
      if (v) return v
    } catch {
      // not yet
    }
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 250))
  }
}

const open = async (tab) => {
  await win.locator('nav button', { hasText: new RegExp(`^${tab}$`) }).click()
  await win.locator('main h1, main .page-header').first().waitFor()
}
const see = (text, within = win.locator('main')) => within.getByText(text).first().waitFor()
const card = (heading) => win.locator('section.card', { has: win.locator('h2', { hasText: heading }) }).first()
const mainText = () => win.locator('main').innerText()

try {
  console.log(`Arete ${PKG.version}: release checks`)
  await launch()

  await check('Arete opens on the week in a real window, with its version in the sidebar', async () => {
    await see(/This week/)
    await see(`v${PKG.version}`, win.locator('.sidebar'))
    const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())
    if (title !== 'Arete') throw new Error(`the window is called ${title}`)
  })

  await check('Settings: saving the Hevy and Garmin keys syncs four weeks of workouts and nights', async () => {
    await open('Settings')
    const hevy = win.locator('.key-row', { hasText: 'Hevy API key' })
    await hevy.locator('input').fill('check-hevy')
    await hevy.getByRole('button', { name: 'Save' }).click()
    await hevy.locator('.pill.ok', { hasText: 'Saved' }).waitFor()
    const garmin = win.locator('#garmin-connect')
    await garmin.getByLabel('Garmin Personal API key').fill('check-garmin')
    await garmin.getByRole('button', { name: 'Save' }).click()
    await garmin.locator('.pill.ok', { hasText: 'Saved' }).waitFor()
    await see(/Last sync .*new workouts/, hevy)
    await see('Last night: 4 h 50 m of sleep, HRV low', garmin)
    const lines = await win.locator('.sidebar .sync-line').allInnerTexts()
    if (lines.some((l) => /needs attention/.test(l))) throw new Error(`a sync failed: ${lines.join(' | ')}`)
    if (!lines.some((l) => l.startsWith('Hevy')) || !lines.some((l) => l.startsWith('Garmin'))) throw new Error(`the sidebar shows ${lines.join(' | ')}`)
  })

  await check('Habits: the three starter habits go in, and "Did it" ticks today’s walk off', async () => {
    await open('Habits')
    await win.getByRole('button', { name: 'Add these three' }).click()
    const walk = win.locator('.today-card', { has: win.locator('h2', { hasText: 'Daily walk' }) })
    await walk.getByRole('button', { name: /^Did it/ }).click()
    await walk.locator('.done-line', { hasText: 'Done today' }).waitFor()
    for (const h of ['Morning row', 'Lifting', 'Daily walk']) await see(h)
  })

  await check('Food: a meal typed with its calories is kept under lunch', async () => {
    await open('Food')
    const lunch = card(/^Lunch$/)
    await lunch.getByPlaceholder('e.g. chicken').fill('Release check bowl')
    await lunch.getByPlaceholder('kcal').fill('640')
    await lunch.getByPlaceholder('protein g').fill('42')
    await lunch.getByRole('button', { name: 'Add' }).click()
    await see('Release check bowl', lunch)
    await see('640 kcal · 42 g protein', lunch)
  })

  await check('Body: a weigh-in by hand shows in recent weigh-ins', async () => {
    await open('Body')
    await addWeighIn('181.4')
    await see('181.4 lb', card('Recent weigh-ins'))
  })

  await check('Training: the synced sessions are in the log, and the week counts what you did', async () => {
    await open('Training')
    await see('History, last 90 days')
    await waitFor(async () => (await card('History').innerText()).match(/Upper A/g)?.length >= 8, 'eight Hevy sessions in the history')
    await open('Week')
    await see(/This week/)
    // The week's numbers load after the page does: wait for today's walk to be counted.
    await waitFor(async () => Number((await mainText()).match(/(\d+)\s*\n\s*sessions/)?.[1] ?? 0) >= 1, 'the week to count today’s walk as a session')
  })

  await check('Sleep: last night’s short sleep comes from Garmin', async () => {
    await open('Sleep')
    await see(/4 h 50 m/)
  })

  await check('Reading opens (without Todoist it says how to connect)', async () => {
    await open('Reading')
    await see(/Todoist/)
  })

  await check('Goals: after a poor night the recovery card holds the bench press step up, and the rest still moves on', async () => {
    // A strength block with the bench press as its goal lift (set the way the goal editor saves it).
    await win.evaluate(
      ([goal]) => window.arete.updateSettings({ liftGoals: [goal] }),
      [{ id: 'check-bench-goal', label: 'DB bench press', exercise: BENCH.title, metric: 'e1rm', regions: ['chest', 'triceps'],
        startDate: ymd(new Date(+now - 21 * 864e5)), deadline: ymd(new Date(+now + 56 * 864e5)), baseline: null, target: 35, rule: {} }]
    )
    // That write goes past the window's cached settings (kept fresh for 30 s), so the page could keep showing "Set up a
    // strength block" until something else happened to refresh it. Reload, as reopening Arete would, so it reads the goal.
    await win.reload()
    await win.waitForSelector('nav')
    await open('Training')
    await win.getByRole('tab', { name: 'Strength' }).click()
    const prog = card('Weekly progression in Hevy')
    await prog.waitFor()
    await see('Where you\'re getting stronger')
    await prog.locator('.pill', { hasText: 'holding' }).waitFor()
    await see('Last night: 4 h 50 m of sleep, HRV low', prog)
    await prog.getByRole('button', { name: 'Preview next targets' }).click()
    await prog.locator('h3', { hasText: 'Held for recovery' }).waitFor()
    const tables = prog.locator('table.change-table')
    const changes = await tables.nth(0).innerText()
    const held = await tables.nth(1).innerText()
    if (!changes.includes(RAISE.title)) throw new Error(`the lateral raise isn't moving on: ${changes}`)
    if (changes.includes(BENCH.title)) throw new Error('the bench press steps up after a poor night')
    if (!held.includes(BENCH.title) || !/recovery/.test(held)) throw new Error(`the bench press isn't held for recovery: ${held}`)
    if (fake.sent.length) throw new Error('the preview wrote to Hevy')
    // Writing it: only the raise changes in the routine; the bench press keeps its weight.
    await prog.getByRole('button', { name: /Update 1 routine\(s\) now/ }).click()
    await see(/Updated 1 target in Hevy/, prog)
    const put = await waitFor(() => fake.sent.find((s) => s.type === 'routine'), 'the routine update in Hevy')
    const exercises = put.body.routine?.exercises ?? []
    const bench = exercises.find((e) => e.exercise_template_id === BENCH.id)
    const raise = exercises.find((e) => e.exercise_template_id === RAISE.id)
    if (!bench || !raise) throw new Error(`the routine sent was missing an exercise: ${JSON.stringify(put.body).slice(0, 300)}`)
    if (bench.sets.some((s) => s.weight_kg !== 22.5 || s.reps !== 10)) throw new Error(`the bench press changed: ${JSON.stringify(bench.sets)}`)
    if (!raise.sets.every((s) => s.reps === 11 && s.weight_kg === 6)) throw new Error(`the raise isn't one rep up: ${JSON.stringify(raise.sets)}`)
  })

  await check('The bridge file for Praxis follows the contract and has today’s walk and sessions', async () => {
    const file = await waitFor(() => {
      const f = JSON.parse(fs.readFileSync(bridgeFile, 'utf8'))
      return f.date === today && f.habits?.some((h) => h.name === 'Daily walk' && h.doneToday !== 'none' && h.doneToday) ? f : null
    }, 'today’s walk in the bridge file', 90_000)
    const problems = checkAreteToday(file)
    if (problems.length) throw new Error(`the file is off the contract: ${problems.slice(0, 3).join('; ')}`)
    // The week's body summary carries the morning weight trend on purpose (the contract's week.body.weight, for Praxis's
    // weekly review): on a Sunday (the week so far) before noon the check's own weigh-in is that trend. Nothing else may.
    const scanned = structuredClone(file)
    if (scanned.week?.body) delete scanned.week.body.weight
    for (const leak of ['Release check bowl', 'check-hevy', 'check-garmin', '181.4']) {
      if (JSON.stringify(scanned).includes(leak)) throw new Error(`the bridge file carries something private (${leak})`)
    }
  })

  await check('Habits: a sick day sets today’s habits aside, tells Praxis through the bridge file, and can be taken back', async () => {
    await open('Habits')
    await win.locator('#sick-day').click()
    const banner = win.locator('#sick-day-banner')
    await see('Sick day.', banner)
    if (await win.locator('.today-card').count()) throw new Error('today’s habit cards still show on a sick day')
    const file = await waitFor(() => {
      const f = JSON.parse(fs.readFileSync(bridgeFile, 'utf8'))
      return f.date === today && f.sick?.on === true ? f : null
    }, 'the sick day in the bridge file', 30_000)
    const problems = checkAreteToday(file)
    if (problems.length) throw new Error(`the file is off the contract: ${problems.slice(0, 3).join('; ')}`)
    await win.locator('#sick-day-undo').click()
    await win.locator('#sick-day').waitFor()
    await win.locator('.today-card').first().waitFor()
    await waitFor(() => JSON.parse(fs.readFileSync(bridgeFile, 'utf8')).sick?.on === false, 'the sick day taken back in the bridge file', 30_000)
  })

  await check('Settings → Backups: choosing a folder makes a copy there, and “Back up now” makes another', async () => {
    await open('Settings')
    const backups = win.locator('#backups')
    await backups.scrollIntoViewIfNeeded()
    await see('Backups are off. Choose a folder to start.', backups)
    await backups.getByLabel('Backup folder').fill(backupParent)
    await backups.getByRole('button', { name: 'Use this folder' }).click()
    await see(/Last copy .*Arete backups/, backups)
    await backups.locator('.backup-list li').first().waitFor()
    const dir = path.join(backupParent, 'Arete backups')
    const first = fs.readdirSync(dir)
    if (first.length !== 1) throw new Error(`the folder has ${first.length} copies`)
    // Another copy a second later (copies are named to the second); only the newest of a day is kept.
    await win.waitForTimeout(1100)
    await backups.getByRole('button', { name: 'Back up now' }).click()
    const copies = await waitFor(() => { const c = fs.readdirSync(dir); return c.length === 1 && c[0] !== first[0] ? c : null }, 'the newer copy in place of the first')
    if ((await backups.locator('.backup-list li').count()) !== 1) throw new Error('the list doesn’t show the one copy kept today')
    const inCopy = fs.readdirSync(path.join(dir, copies[0]))
    if (!inCopy.some((f) => f.endsWith('.sqlite'))) throw new Error(`a copy holds ${inCopy.join(', ')}`)
    const settingsCopy = inCopy.find((f) => f.startsWith('settings'))
    if (!settingsCopy) throw new Error(`a copy holds no settings (${inCopy.join(', ')})`)
    if ('secrets' in JSON.parse(fs.readFileSync(path.join(dir, copies[0], settingsCopy), 'utf8'))) throw new Error('the API keys were copied')
  })

  await check('Settings → Backups: a restore asks for the word, keeps what’s here first, and brings the copy back after a restart', async () => {
    // Something logged after the copies: the restore takes it out (and keeps it in the safety copy).
    await open('Body')
    await addWeighIn('179')
    await see('179.0 lb', card('Recent weigh-ins'))
    await open('Settings')
    const backups = win.locator('#backups')
    await backups.scrollIntoViewIfNeeded()
    await backups.locator('.backup-list li').first().getByRole('button', { name: 'Restore…' }).click()
    const go = backups.getByRole('button', { name: 'Restore this copy' })
    if (!(await go.isDisabled())) throw new Error('restore is possible without typing the word')
    const word = backups.getByLabel(`Type ${RESTORE_WORD} to confirm`)
    await word.fill('yes')
    if (!(await go.isDisabled())) throw new Error('restore is possible with the wrong word')
    await word.fill(RESTORE_WORD)
    // Arete restarts itself after a restore; here the check starts it again instead, on the same folder.
    await app.evaluate(({ app }) => {
      app.relaunch = () => undefined
    })
    const closed = app.waitForEvent('close', { timeout: 30_000 })
    await go.click()
    await closed
    if (!fs.existsSync(path.join(dataDir, 'before-restore')) || !fs.readdirSync(path.join(dataDir, 'before-restore')).length) throw new Error('no safety copy of what was here')
    await launch()
    await open('Body')
    const recent = card('Recent weigh-ins')
    await see('181.4 lb', recent)
    if ((await recent.innerText()).includes('179.0 lb')) throw new Error('the weigh-in logged after the copy is still there')
    await open('Settings')
    await see('Saved', win.locator('.key-row', { hasText: 'Hevy API key' }))
    await open('Habits')
    await see('Daily walk')
  })

  // 0.33: coming home from a trip. A copy your other computer made later is offered, and this one stops copying over it.
  await check('Settings → Backups: a newer copy from your other computer is offered, and can be set aside', async () => {
    const dir = path.join(backupParent, 'Arete backups')
    const newest = fs.readdirSync(dir).filter((n) => /^\d{4}-/.test(n)).sort().at(-1)
    if (!newest) throw new Error('no copy to start from')
    const later = new Date(Date.now() + 60_000)
    const p2 = (n) => String(n).padStart(2, '0')
    const name = `${later.getFullYear()}-${p2(later.getMonth() + 1)}-${p2(later.getDate())} ${p2(later.getHours())}.${p2(later.getMinutes())}.${p2(later.getSeconds())}`
    fs.cpSync(path.join(dir, newest), path.join(dir, name), { recursive: true })
    const mf = path.join(dir, name, 'backup.json')
    fs.writeFileSync(mf, JSON.stringify({ ...JSON.parse(fs.readFileSync(mf, 'utf8')), made: later.toISOString(), machine: 'feedfacefeedface', kind: 'windows', version: PKG.version }))
    await open('Week')
    await open('Settings')
    const box = win.locator('#backup-newer')
    await see('your Windows PC made a newer copy', box)
    await win.locator('#newer-copy-notice').waitFor()
    if (await win.locator('#backups').getByRole('button', { name: 'Back up now' }).count()) throw new Error('“Back up now” is offered over the newer copy')
    await box.getByRole('button', { name: /Keep what’s on this/ }).click()
    await box.waitFor({ state: 'detached' })
    await win.locator('#newer-copy-notice').waitFor({ state: 'detached' })
  })

  // 0.34: Praxis has moved Arete in. Arete restarts quiet (no sync reaches Hevy, Garmin or Todoist), says so, and
  // "Use Arete again" takes its writes back.
  await check('Moved into Praxis: Arete starts quiet, says so, and “Use Arete again” takes it back', async () => {
    await app.close()
    fs.writeFileSync(claimFile, JSON.stringify({ claimedAt: new Date().toISOString(), version: '6.0.0' }))
    const before = fake.seen.length
    await launch()
    await win.locator('#moved-in').waitFor()
    const owner = path.join(dataDir, 'bridge', 'arete-owner.json')
    const said = JSON.parse(fs.readFileSync(owner, 'utf8'))
    if (said.version !== PKG.version || !said.quietAt || said.takenBackAt) throw new Error(`the owner file says ${JSON.stringify(said)}`)
    await open('Habits')
    await win.locator('#moved-in').waitFor()
    await new Promise((r) => setTimeout(r, 3000))
    const reached = fake.seen.slice(before)
    if (reached.length) throw new Error(`a quiet Arete reached ${reached.slice(0, 3).join(', ')}`)
    await win.locator('#use-arete-again').click()
    await win.locator('#moved-in').waitFor({ state: 'detached' })
    const back = JSON.parse(fs.readFileSync(owner, 'utf8'))
    if (!back.takenBackAt || back.quietAt) throw new Error(`after Use Arete again the owner file says ${JSON.stringify(back)}`)
  })

  await check('No screen showed an error, and Arete’s log has no failures', async () => {
    if (pageErrors.length) throw new Error(`page errors: ${pageErrors.slice(0, 3).join(' | ')}`)
    const log = fs.readFileSync(path.join(dataDir, 'arete.log'), 'utf8')
    const failures = log.split('\n').filter((l) => /FAILED|uncaught|unhandled/i.test(l))
    if (failures.length) throw new Error(failures.slice(0, 3).join(' | '))
  })
} catch (e) {
  results.push([false, 'the app', e.message])
  console.log(`  ✗ the app: ${e.message}`)
} finally {
  const failed = results.filter((r) => !r[0])
  if (failed.length) {
    try {
      console.log('\n--- arete.log ---\n' + fs.readFileSync(path.join(dataDir, 'arete.log'), 'utf8').split('\n').slice(-40).join('\n'))
    } catch {
      // no log
    }
  }
  const quit = app?.close().then(() => true).catch(() => true)
  if (quit && !(await Promise.race([quit, new Promise((r) => setTimeout(() => r(false), 20_000))]))) {
    results.push([false, 'Arete quits'])
    console.log('  ✗ Arete didn’t quit within 20 s (stopped it)')
    try {
      app.process().kill()
    } catch {
      // gone
    }
  }
  fake.server.close()
  fs.rmSync(root, { recursive: true, force: true })
  const bad = results.filter((r) => !r[0]).length
  console.log(bad ? `${bad} of ${results.length} release checks failed.` : `All ${results.length} release checks passed.`)
  process.exit(bad ? 1 : 0)
}

async function addWeighIn(lb) {
  const form = win.locator('details', { hasText: 'Add a weigh-in by hand' })
  if (!(await form.evaluate((d) => d.open))) await form.locator('summary').click()
  await form.locator('input[type=number]').first().fill(lb)
  await form.locator('button[type=submit]').click()
}
