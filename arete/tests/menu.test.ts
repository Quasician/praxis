// 0.14 meals from the grocery plan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseMenu, plannedToOffer } from '../src/shared/menu.ts'
import type { Meal } from '../src/shared/types.ts'

test('the menu task: one meal per line, blanks and stray lines tolerated', () => {
  const m = parseMenu(`Week 1 menu (order 2026-12-03)
- 2026-12-04 | dinner | Miso-glazed salmon, rice, bok choy | 640 | 42
2026-12-05 | Breakfast | Greek yogurt, berries, granola | 380 kcal | 24 g
2026-12-05 | lunch | Roast veggie tray bowl + eggs |  |
2026-12-05 | brunch | not a slot | 1 | 1
not a meal line`)
  assert.equal(m.length, 3)
  assert.deepEqual(m[0], { date: '2026-12-04', slot: 'dinner', description: 'Miso-glazed salmon, rice, bok choy', kcal: 640, proteinG: 42 })
  assert.equal(m[1].kcal, 380)
  assert.equal(m[2].kcal, null)
})

test('only today, and only slots still empty', () => {
  const m = parseMenu('2026-12-05 | breakfast | Yogurt | 380 | 24\n2026-12-05 | dinner | Trout | 600 | 40\n2026-12-06 | dinner | Soup | 500 | 30')
  const logged = [{ slot: 'breakfast' } as Meal]
  assert.deepEqual(plannedToOffer(m, logged, '2026-12-05').map((p) => p.description), ['Trout'])
})

test('0.19 feedback: one comment line per verdict, read back latest-wins', async () => {
  const { feedbackLine, parseFeedback, plannedEaten } = await import('../src/shared/menu.ts')
  const p = { date: '2026-12-06', slot: 'breakfast' as const, description: 'Berry Protein Smoothie | big' }
  const lines = [feedbackLine(p, 'ate'), feedbackLine(p, 'up'), 'a note of your own', feedbackLine({ ...p, slot: 'dinner' }, 'skipped')]
  assert.equal(lines[0], 'Arete: 2026-12-06 | breakfast | Berry Protein Smoothie / big | ate')
  const f = parseFeedback(lines)
  assert.deepEqual(f.get('2026-12-06|breakfast'), { ate: true, skipped: false, score: 1 })
  assert.deepEqual(f.get('2026-12-06|dinner'), { skipped: true, ate: false })
  assert.equal(parseFeedback([feedbackLine(p, 'up'), feedbackLine(p, 'down')]).get('2026-12-06|breakfast')?.score, -1)
  const planned = [{ ...p, kcal: 555, proteinG: 55, feedback: f.get('2026-12-06|breakfast') }, { date: '2026-12-06', slot: 'lunch' as const, description: 'Bowl', kcal: null, proteinG: null }]
  const logged = [{ slot: 'lunch', source: 'plan', description: 'Bowl' } as Meal]
  assert.deepEqual(plannedEaten(planned, logged, '2026-12-06').map((x) => x.slot), ['breakfast', 'lunch'])
})

test('0.20 reasons: one tap on, one tap off, same words as the cookbook', async () => {
  const { reasonLine, parseFeedback, REASONS } = await import('../src/shared/menu.ts')
  const p = { date: '2026-12-05', slot: 'dinner' as const, description: 'Baked Cod' }
  assert.equal(reasonLine(p, 'Loved the sauce', true), 'Arete: 2026-12-05 | dinner | Baked Cod | reason: Loved the sauce')
  const f = parseFeedback([reasonLine(p, 'Too bland', true), reasonLine(p, 'Loved the sauce', true), reasonLine(p, 'Too bland', false), 'Arete: 2026-12-05 | dinner | Baked Cod | reason: Something else'])
  assert.deepEqual(f.get('2026-12-05|dinner')?.reasons, ['Loved the sauce'])
  assert.equal(REASONS.length, 6)
})
