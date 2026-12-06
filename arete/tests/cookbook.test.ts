import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cookbookFrom, formatRecipe, parseRecipe, recipeFor, recipeSlug, searchRecipes, type Recipe } from '../src/shared/cookbook.ts'

// Made-up recipes.
const trout: Omit<Recipe, 'id'> = {
  name: 'Lemon Trout & Green Beans',
  meal: 'dinner',
  cuisine: 'Classic',
  kcal: 540,
  proteinG: 44,
  time: '20 min, oven',
  lean: true,
  note: 'Cook it the day it arrives',
  ingredients: ['6 oz trout', '2 cups green beans', '1 lemon'],
  steps: ['Heat the oven to 400°F.', '**Pat the fish dry**, then roast 12 min.']
}
const oats: Omit<Recipe, 'id'> = {
  name: 'Cinnamon Oats',
  meal: 'breakfast',
  cuisine: null,
  kcal: null,
  proteinG: null,
  time: null,
  lean: false,
  note: null,
  ingredients: ['1/2 cup oats'],
  steps: ['Simmer 5 min.']
}

test('recipeSlug matches the cookbook link names', () => {
  assert.equal(recipeSlug('Lemon Trout & Green Beans'), 'lemon-trout-and-green-beans')
  assert.equal(recipeSlug('  Roasted Tray v6 (Caponata-style) '), 'roasted-tray-v6-caponata-style')
})

test('a formatted recipe reads back the same', () => {
  for (const r of [trout, oats]) {
    assert.deepEqual(parseRecipe(formatRecipe(r)), { id: recipeSlug(r.name), ...r })
  }
})

test('formatRecipe keeps each field on one line', () => {
  const text = formatRecipe({ ...oats, steps: ['Stir\nwell.'] })
  assert.match(text, /^1\. Stir well\.$/m)
})

test('parseRecipe tolerates a hand-written comment', () => {
  const r = parseRecipe('\n**Recipe: Quick Salad**\nlunch thing\nIngredients\n* lettuce\n• cucumber\nMethod:\n1) Chop.\n- Toss.')
  assert.equal(r?.name, 'Quick Salad')
  assert.deepEqual(r?.ingredients, ['lettuce', 'cucumber'])
  assert.deepEqual(r?.steps, ['Chop.', 'Toss.'])
  assert.equal(r?.time, 'lunch thing')
})

test('steps keep bold that starts a line', () => {
  const r = parseRecipe('Recipe: X\nSteps:\n1. **Prep first.** Then cook.\n**Rest** 5 min.')
  assert.deepEqual(r?.steps, ['**Prep first.** Then cook.', '**Rest** 5 min.'])
})

test('a comment that is not a recipe is left alone', () => {
  assert.equal(parseRecipe('Remember to restock the spices'), null)
  assert.equal(parseRecipe(''), null)
  assert.equal(parseRecipe('Recipe: ***'), null)
})

test('the latest comment for a name wins, sorted by name', () => {
  const book = cookbookFrom([formatRecipe(trout), 'a note', formatRecipe(oats), formatRecipe({ ...trout, kcal: 500 })])
  assert.deepEqual(book.map((r) => r.name), ['Cinnamon Oats', 'Lemon Trout & Green Beans'])
  assert.equal(book[1]?.kcal, 500)
})

test('search needs every word, in the name, cuisine or an ingredient, and can keep to one meal', () => {
  const book = cookbookFrom([formatRecipe(trout), formatRecipe(oats)])
  assert.deepEqual(searchRecipes(book, '').length, 2)
  assert.deepEqual(searchRecipes(book, 'lemon BEANS').map((r) => r.name), ['Lemon Trout & Green Beans'])
  assert.deepEqual(searchRecipes(book, 'classic').map((r) => r.name), ['Lemon Trout & Green Beans'])
  assert.deepEqual(searchRecipes(book, 'oats lemon'), [])
  assert.deepEqual(searchRecipes(book, '', 'breakfast').map((r) => r.name), ['Cinnamon Oats'])
})

test('recipeFor finds a planned dish by its name', () => {
  const book = cookbookFrom([formatRecipe(trout)])
  assert.equal(recipeFor(book, 'lemon trout and green beans')?.name, 'Lemon Trout & Green Beans')
  assert.equal(recipeFor(book, 'Something else'), undefined)
})
