// 0.21 the Sleep page's numbers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { afterTraining, byBedtimeDay, sleepSummary } from '../src/shared/sleepStats.ts'
import type { Night } from '../src/shared/readiness.ts'
import type { Activity } from '../src/shared/types.ts'

const n = (date: string, minutes: number | null, extra: Partial<Night> = {}): Night =>
  ({ date, minutes, score: 80, hrvAvg: 50, hrvWeekly: 52, hrvStatus: 'BALANCED', start: '22:40', end: '06:10', ...extra })

test('summary: averages, nights at goal, a week of shortfall, and how much bedtime moves', () => {
  const nights = [n('2026-11-24', 480), n('2026-11-25', 400, { start: '23:40' }), n('2026-11-26', 420, { start: '22:10' }), n('2026-11-27', null, { score: null, hrvAvg: null }),
    n('2026-11-28', 380, { hrvStatus: 'LOW', hrvAvg: 38 })]
  const s = sleepSummary(nights, 450, '2026-11-28')
  assert.equal(s.nights, 4)
  assert.equal(s.avgMinutes, 420)
  assert.equal(s.atGoal, 1)
  assert.equal(s.debt7, 50 + 30 + 70)
  assert.equal(s.lowHrv, 1)
  assert.equal(s.avgHrv, 47)
  assert.ok(s.bedtimeSpread! > 20 && s.bedtimeSpread! < 40, `spread ${s.bedtimeSpread}`)
})

test('by bedtime day: a night dated Monday is Sunday night', () => {
  const rows = byBedtimeDay([n('2026-11-30', 400), n('2026-12-07', 420), n('2026-11-28', 500)])   // Mon, Mon, Sat
  assert.equal(rows.find((r) => r.day === 'Sunday')!.avgMinutes, 410)
  assert.equal(rows.find((r) => r.day === 'Friday')!.avgMinutes, 500)
  assert.equal(rows.find((r) => r.day === 'Tuesday')!.nights, 0)
})

test('after training: nights after a hard day against the rest', () => {
  const lower = { id: 1, kind: 'lift', source: 'hevy', externalId: null, date: '2026-11-26', startedAt: null, title: 'Lower A', durationSec: 3600, distanceM: null, detail: {} } as unknown as Activity
  const r = afterTraining([n('2026-11-27', 460, { hrvAvg: 44 }), n('2026-11-28', 400)], [lower])
  assert.deepEqual(r.hard, { nights: 1, avgMinutes: 460, avgHrv: 44 })
  assert.deepEqual(r.other, { nights: 1, avgMinutes: 400, avgHrv: 50 })
})

test('0.22 sleep goals: nights at goal, on time to bed and up, the streak, and the month before', async () => {
  const { sleepGoalProgress } = await import('../src/shared/sleepStats.ts')
  const nights = [
    n('2026-10-20', 470), n('2026-10-21', 400),                                   // the 30 before
    n('2026-11-24', 460, { start: '22:50', end: '06:20' }),                        // goal, on time, on time
    n('2026-11-25', 400, { start: '23:20', end: '06:50' }),                        // short, late, late
    n('2026-11-26', 455, { start: '22:10', end: '05:50' }),
    n('2026-11-27', 470, { start: '00:05', end: '07:55' }),                        // goal, late to bed, late up
  ]
  const p = sleepGoalProgress(nights, { minutes: 450, bedtime: '22:30', wake: '06:15' }, '2026-11-28')
  assert.equal(p.nights, 4)
  assert.equal(p.atGoal, 3)
  assert.equal(p.bedOnTime, 2)
  assert.equal(p.wakeOnTime, 2)
  assert.equal(p.streak, 2, "Nov 28 isn't in yet, so the streak runs from Nov 27 back")
  assert.equal(p.previousAtGoal, 1)
})
