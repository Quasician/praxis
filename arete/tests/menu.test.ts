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
