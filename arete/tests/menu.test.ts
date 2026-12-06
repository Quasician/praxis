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

test('0.36 the week plan: days from today on, meals in eating order, each with the cook task that makes it', async () => {
  const { mealPlanDays, cookDishes, cookSteps } = await import('../src/shared/menu.ts')
  const meals = parseMenu(`2026-12-04 | dinner | Lemon Trout | 600 | 40
2026-12-05 | dinner | Bean & Squash Chili | 550 | 30
2026-12-05 | breakfast | Oat Bowl | 400 | 20
2026-12-05 | lunch | Pepper Tray Bowl | 500 | 25
2026-12-06 | dinner | Spinach, Leek & Goat Cheese Quiche | 480 | 30
2026-12-07 | dinner | Bean & Squash Chili | 550 | 30`)
  const tasks = [
    { id: 'a', content: 'Cook: Bean and Squash Chili (2 portions)', description: 'Beans, squash, cumin. Simmer 40 min. · Order 2026-12-03, Week 1', due: '2026-12-05' },
    { id: 'b', content: 'Cook: Lemon Trout + bake Spinach, Leek & Goat Cheese Quiche', description: 'Trout 12 min at 400°F. Quiche: 4 eggs, 45 min.', due: '2026-12-04' },
    { id: 'c', content: 'Groceries arrive: put away + roast a pepper tray', description: 'Peppers, onion, 425°F 25 min. · Order 2026-12-03, Week 1', due: '2026-12-05' }
  ]
  assert.deepEqual(cookDishes(tasks[1]!.content), ['lemon trout', 'spinach leek and goat cheese quiche'])
  assert.equal(cookSteps(tasks[0]!.description), 'Beans, squash, cumin. Simmer 40 min.')
  const all = mealPlanDays(meals, tasks, '2026-12-05')
  // 6.8: the week is still on, so its earlier day stays, marked past.
  assert.deepEqual(all.map((d) => [d.date, !!d.past]), [['2026-12-04', true], ['2026-12-05', false], ['2026-12-06', false], ['2026-12-07', false]])
  assert.equal(all[0]!.meals[0]!.cook?.taskId, 'b')
  const days = all.slice(1)
  const fri = days[0]!
  assert.deepEqual(fri.meals.map((m) => m.slot), ['breakfast', 'lunch', 'dinner'])
  assert.equal(fri.meals[2]!.cook?.taskId, 'a')
  assert.equal(fri.meals[2]!.cook?.title, 'Bean and Squash Chili (2 portions)')
  assert.equal(fri.meals[0]!.cook, undefined)
  // The groceries task makes no meal: it shows as prep on its day, its notes kept.
  assert.deepEqual(fri.prep.map((p) => [p.taskId, p.steps]), [['c', 'Peppers, onion, 425°F 25 min.']])
  // Matched by name though it's due another day; the quiche shares the trout's task.
  assert.equal(days[1]!.meals[0]!.cook?.taskId, 'b')
  // The second chili says which day it was made.
  assert.equal(days[2]!.meals[0]!.madeOn, '2026-12-05')
  assert.equal(days[2]!.meals[0]!.cook?.taskId, 'a')
  assert.deepEqual(mealPlanDays([], tasks, '2026-12-05'), [])
  // A grocery week that has ended drops off whole; one still on keeps all its days.
  const two = [...parseMenu('2026-11-27 | dinner | Old Soup | 1 | 1\n2026-12-03 | dinner | Old Stew | 1 | 1').map((m) => ({ ...m, taskId: 'w0' })),
    ...parseMenu('2026-12-04 | dinner | Trout | 1 | 1\n2026-12-10 | dinner | Chili | 1 | 1').map((m) => ({ ...m, taskId: 'w1' }))]
  assert.deepEqual(mealPlanDays(two, [], '2026-12-06').map((d) => d.date), ['2026-12-04', '2026-12-10'])
})

test('6.8 a recipe link names the recipe the way the cookbook does', async () => {
  const { recipeAnchor } = await import('../src/shared/menu.ts')
  assert.equal(recipeAnchor('Baked Cod, Quinoa & Avocado'), 'recipe-baked-cod-quinoa-and-avocado')
  assert.equal(recipeAnchor('Sheet-Pan Baked Salmon'), 'recipe-sheet-pan-baked-salmon')
  assert.equal(recipeAnchor('  Shrimp & Black Bean Bowl, SW-Spiced!'), 'recipe-shrimp-and-black-bean-bowl-sw-spiced')
})
