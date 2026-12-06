// 6.12: the cookbook, inside Praxis. Its recipes reach the app through Todoist, the one place both the grocery
// autopilot and Praxis can reach: one open task labelled @arete-cookbook, one comment per recipe, written like this
// (readable in Todoist too; the latest comment for a name wins, so a recipe is changed by commenting it again):
//
//   Recipe: Sheet-Pan Baked Salmon
//   Meal: dinner · Cuisine: Classic · 730 kcal · 46 g protein · 35 min · lean
//   Note: Fresh fish: cook it the day it's delivered.
//   Ingredients:
//   - 6–7 oz king salmon fillet
//   Steps:
//   1. Heat the oven to 425°F.
//
// Only the first line is required. Pure.

export const COOKBOOK_LABEL = 'arete-cookbook'

export interface Recipe {
  /** recipeSlug(name): how meals, links and the autopilot name it. */
  id: string
  name: string
  /** breakfast, lunch, dinner, snack or prep (the veggie tray). */
  meal: string | null
  cuisine: string | null
  kcal: number | null
  proteinG: number | null
  time: string | null
  lean: boolean
  note: string | null
  ingredients: string[]
  steps: string[]
}

/** "Baked Cod, Quinoa & Avocado" → "baked-cod-quinoa-and-avocado": the cookbook's own ids and link names. */
export const recipeSlug = (name: string): string =>
  name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

const clip = (s: string, n: number): string => s.trim().slice(0, n)

/** One recipe as a Todoist comment, in the format above. */
export function formatRecipe(r: Omit<Recipe, 'id'>): string {
  const meta = [
    r.meal ? `Meal: ${r.meal}` : '',
    r.cuisine ? `Cuisine: ${r.cuisine}` : '',
    r.kcal != null ? `${r.kcal} kcal` : '',
    r.proteinG != null ? `${r.proteinG} g protein` : '',
    r.time ?? '',
    r.lean ? 'lean' : ''
  ].filter(Boolean)
  const oneLine = (s: string) => s.replace(/\s*\r?\n\s*/g, ' ').trim()
  return [
    `Recipe: ${oneLine(r.name)}`,
    ...(meta.length ? [meta.map(oneLine).join(' · ')] : []),
    ...(r.note?.trim() ? [`Note: ${oneLine(r.note)}`] : []),
    ...(r.ingredients.length ? ['Ingredients:', ...r.ingredients.map((i) => `- ${oneLine(i)}`)] : []),
    ...(r.steps.length ? ['Steps:', ...r.steps.map((s, n) => `${n + 1}. ${oneLine(s)}`)] : [])
  ].join('\n')
}

const num = (s: string | undefined): number | null => {
  const n = Number(s)
  return s !== undefined && Number.isFinite(n) && n >= 0 && n < 100_000 ? Math.round(n) : null
}

/** A comment back to a recipe; null when it isn't one (any other comment on the task is left alone). */
export function parseRecipe(text: string): Recipe | null {
  const lines = text.replace(/\r/g, '').split('\n')
  const head = lines.findIndex((l) => l.trim() !== '')
  const title = (lines[head] ?? '').trim().replace(/^\*\*|\*\*$/g, '').match(/^Recipe:\s*(.+)$/i)
  const name = clip(title?.[1] ?? '', 200)
  if (!name || !recipeSlug(name)) return null
  const r: Recipe = { id: recipeSlug(name), name, meal: null, cuisine: null, kcal: null, proteinG: null, time: null, lean: false, note: null, ingredients: [], steps: [] }
  let section: 'meta' | 'ingredients' | 'steps' = 'meta'
  for (const raw of lines.slice(head + 1)) {
    const line = raw.trim()
    if (!line) continue
    if (/^\**ingredients:?\**$/i.test(line)) { section = 'ingredients'; continue }
    if (/^\**(steps|method):?\**$/i.test(line)) { section = 'steps'; continue }
    if (section === 'ingredients') {
      const item = clip(line.replace(/^[-*•]\s+/, ''), 300)
      if (item && r.ingredients.length < 60) r.ingredients.push(item)
      continue
    }
    if (section === 'steps') {
      const step = clip(line.replace(/^\d+[.)]\s*/, '').replace(/^[-*•]\s+/, ''), 1000)
      if (step && r.steps.length < 40) r.steps.push(step)
      continue
    }
    const note = line.match(/^Note:\s*(.*)$/i)
    if (note) { r.note = clip(note[1] ?? '', 500) || null; continue }
    for (const part of line.split(/\s+·\s+/)) {
      const p = part.trim()
      const [, meal] = p.match(/^Meal:\s*(.+)$/i) ?? []
      const [, cuisine] = p.match(/^Cuisine:\s*(.+)$/i) ?? []
      const [, kcal] = p.match(/^(\d+)\s*kcal$/i) ?? []
      const [, protein] = p.match(/^(\d+)\s*g protein$/i) ?? []
      if (meal) r.meal = clip(meal.toLowerCase(), 20)
      else if (cuisine) r.cuisine = clip(cuisine, 60)
      else if (kcal) r.kcal = num(kcal)
      else if (protein) r.proteinG = num(protein)
      else if (/^lean$/i.test(p)) r.lean = true
      else if (p && !r.time) r.time = clip(p, 40)
    }
  }
  return r
}

/** Every recipe in the cookbook task's comments (oldest first): one per name, the latest comment winning, by name. */
export function cookbookFrom(comments: string[]): Recipe[] {
  const byId = new Map<string, Recipe>()
  for (const c of comments) {
    const r = parseRecipe(c)
    if (r) byId.set(r.id, r)
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Recipes whose name, cuisine or an ingredient has every word of the search, optionally of one meal. */
export function searchRecipes(recipes: Recipe[], query: string, meal = ''): Recipe[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return recipes.filter((r) => {
    if (meal && r.meal !== meal) return false
    const text = `${r.name} ${r.cuisine ?? ''} ${r.ingredients.join(' ')}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

/** The recipe a planned meal is: the same name, by slug. */
export const recipeFor = (recipes: Recipe[], description: string): Recipe | undefined => {
  const id = recipeSlug(description)
  return recipes.find((r) => r.id === id)
}
