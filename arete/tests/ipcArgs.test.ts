// Every call from the window has an argument schema, and a call whose arguments don't fit is refused, naming the field.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fc from 'fast-check'
import { checkArgs, IPC_ARGS } from '../src/shared/ipcArgs.ts'

const channelsIn = (file: string, re: RegExp) => [...fs.readFileSync(file, 'utf8').matchAll(re)].map((m) => m[1]).sort()

test('every channel the main process handles and the preload exposes has a schema, and no schema is left over', () => {
  // The engine's operations (ops.ts) are registered as channels by ipc.ts; the rest are handled in ipc.ts and backupIpc.ts.
  const handled = [...channelsIn('src/main/ops.ts', /\bop\('(\w+)'/g), ...channelsIn('src/main/ipc.ts', /handle\('(\w+)'/g), ...channelsIn('src/main/backupIpc.ts', /handle\('(\w+)'/g)].sort()
  const exposed = channelsIn('src/preload/index.ts', /call\('(\w+)'\)/g)
  const schemas = Object.keys(IPC_ARGS).sort()
  assert.deepEqual(handled, schemas)
  assert.deepEqual([...new Set(exposed)].sort(), schemas)
})

const ok = (channel: string, ...args: unknown[]) => {
  const r = checkArgs(channel, args)
  assert.ok(r.ok, `${channel}: ${r.ok ? '' : r.error}`)
}
const no = (channel: string, ...args: unknown[]) => {
  const r = checkArgs(channel, args)
  assert.equal(r.ok, false, `${channel} should refuse ${JSON.stringify(args)}`)
  return r.ok ? '' : r.error
}

test('the calls the window makes are accepted', () => {
  ok('appInfo')
  ok('praxisSeen')
  ok('getWeek', '2026-11-30')
  ok('listActivities', '2026-11-01', '2026-11-30')
  ok('addActivity', { kind: 'row', date: '2026-11-30', title: null, durationSec: 1800, distanceM: 6000 })
  ok('addWeight', { date: '2026-11-30', kg: 81.2, fatPct: null })
  ok('addMeal', { date: '2026-11-30', slot: 'lunch', description: 'salmon bowl', portion: 'normal', kcal: null, proteinG: null })
  ok('deleteMeal', 12)
  ok('claudeStatus')
  ok('claudeStatus', true)
  ok('setSecret', 'hevy', 'abc')
  ok('setSecret', 'hevy', null)
  ok('updateSettings', { themeMode: 'dark', weightGoal: { targetKg: 78, by: '2027-03-01' }, sunLocation: null, habits: [{ id: 'h' }] })
  ok('mealFeedback', { taskId: '123', date: '2026-11-30', slot: 'dinner', description: 'tacos', verdict: 'up' })
  ok('mealReason', { taskId: '123', date: '2026-11-30', slot: 'dinner', reason: 'Too bland', on: true })
  ok('editReading', { op: 'add', book: { title: 'Dune', type: 'fiction', note: null }, place: { kind: 'round', n: 2 } })
  ok('editReading', { op: 'moveRound', n: 3, dir: -1 }, { chain: false })
  ok('editReading', { op: 'tidy' })
  ok('keepHabit', 'h1', 'restart', '2026-12-07')
  ok('keepHabit', 'h1', 'retire')
  ok('startHabit', 'h1', { days: [1, 3, 5], time: '07:30', startDate: '2026-12-01', fullMinutes: 30 })
  ok('setBackupFolder', null)
  ok('restoreBackup', 'arete-2026-11-30.zip', 'restore')
  ok('logWindowError', 'TypeError: x is undefined')
  // A form field left odd gives NaN: let through, so the repo can say "Invalid weight" in plain words.
  ok('addWeight', { date: '2026-11-30', kg: NaN, fatPct: null })
})

test('arguments that do not fit are refused, naming the field and not the value', () => {
  no('getWeek', 'last monday')
  no('deleteActivity', '12')
  no('deleteActivity', -1)
  no('addActivity', { kind: 'skydive', date: '2026-11-30' })
  no('addWeight', { date: '2026-11-30', kg: '81' })
  no('addMeal', { date: '2026-11-30', slot: 'brunch', description: 'x', portion: 'normal' })
  no('setSecret', 'withingsToken'.replace('Token', 'Tokn'), 'x')
  no('updateSettings', { themeMode: 'neon' })
  no('updateSettings', { habits: 'all' })
  no('updateSettings', [])
  no('editReading', { op: 'deleteEverything' })
  no('editReading', { op: 'moveRound', n: 1, dir: 2 })
  no('logHabit', 'h1', 'half')
  no('startHabit', 'h1', { days: [9], time: null, startDate: '2026-12-01', fullMinutes: 30 })
  no('nonexistent')
  const why = no('mealFeedback', { taskId: '1', date: '2026-11-30', slot: 'x', description: 'my secret meal', verdict: 'meh' })
  assert.match(why, /verdict/)
  assert.doesNotMatch(why, /secret meal/)
})

test('property: any arguments to any channel are accepted or refused with a reason, never a crash', () => {
  const channels = Object.keys(IPC_ARGS)
  fc.assert(
    fc.property(fc.constantFrom(...channels), fc.array(fc.jsonValue(), { maxLength: 4 }), (channel, args) => {
      const r = checkArgs(channel, args)
      if (!r.ok) assert.ok(r.error.length > 0 && r.error.length < 400)
    }),
    { numRuns: 2000 }
  )
})
