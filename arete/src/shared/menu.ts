// 0.14 Meals from the grocery plan. The Wednesday grocery autopilot puts one Todoist task labelled @arete-menu in
// Groceries & Meals with the week's menu in its description, one meal per line:
//   2026-12-04 | dinner | Miso-glazed salmon, rice, roasted bok choy | 640 | 42
// (date | breakfast/lunch/dinner/snack | what | kcal | protein g; the numbers may be left blank). The Food page
// offers each of today's planned meals as one tap to log, with the plan's numbers. Pure.
import { MEAL_SLOTS, type MealSlot, type Meal } from './types.ts'

export const MENU_LABEL = 'arete-menu'

export interface PlannedMeal {
  date: string
  slot: MealSlot
  description: string
  kcal: number | null
  proteinG: number | null
}

const num = (s: string | undefined, max: number): number | null => {
  const n = Number((s ?? '').replace(/[^\d.]/g, ''))
  return (s ?? '').trim() && Number.isFinite(n) && n > 0 && n <= max ? Math.round(n) : null
}

export function parseMenu(text: string): PlannedMeal[] {
  const out: PlannedMeal[] = []
  for (const line of text.split(/\r?\n/)) {
    const parts = line.replace(/^[\s*•-]+/, '').split('|').map((p) => p.trim())
    if (parts.length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(parts[0])) continue
    const slot = parts[1].toLowerCase().replace(/s$/, '') as MealSlot
    if (!MEAL_SLOTS.includes(slot) || !parts[2]) continue
    out.push({ date: parts[0], slot, description: parts[2].slice(0, 500), kcal: num(parts[3], 10_000), proteinG: num(parts[4], 1_000) })
  }
  return out
}

/** Today's planned meals that aren't logged yet: a slot with something already in it is left alone. */
export function plannedToOffer(planned: PlannedMeal[], logged: Meal[], date: string): PlannedMeal[] {
  const filled = new Set(logged.map((m) => m.slot))
  return planned.filter((p) => p.date === date && !filled.has(p.slot))
}
