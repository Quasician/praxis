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
  /** 0.19: the menu task it came from, and what you've said about it so far (from that task's comments). */
  taskId?: string
  feedback?: MealFeedback
}

/** 0.19: what you said about a planned meal. The grocery autopilot reads these to pick next week. */
export interface MealFeedback {
  ate?: boolean
  skipped?: boolean
  /** 1: more of this; -1: not again. */
  score?: 1 | -1
  /** 0.20: why, in a tap (the same words as the cookbook's). */
  reasons?: string[]
}

/** 0.20: the one-tap reasons, the same in Arete and the cookbook so the autopilot reads them as one. */
export const REASONS = ['Too bland', 'Too much work', 'Great leftovers', 'Loved the sauce', 'Too heavy', 'Not filling'] as const
export type Reason = (typeof REASONS)[number]

/** "Arete: 2026-12-04 | dinner | <meal> | reason: Too bland", or reason-off when it's taken back. */
export function reasonLine(p: Pick<PlannedMeal, 'date' | 'slot' | 'description'>, reason: Reason, on: boolean): string {
  return `Arete: ${p.date} | ${p.slot} | ${p.description.replace(/\|/g, '/').slice(0, 200)} | ${on ? 'reason' : 'reason-off'}: ${reason}`
}
export type Verdict = 'ate' | 'skipped' | 'up' | 'down'
export const VERDICTS: Verdict[] = ['ate', 'skipped', 'up', 'down']

/** One comment on the menu task: "Arete: 2026-12-04 | dinner | Miso-glazed salmon | up". */
export function feedbackLine(p: Pick<PlannedMeal, 'date' | 'slot' | 'description'>, verdict: Verdict): string {
  return `Arete: ${p.date} | ${p.slot} | ${p.description.replace(/\|/g, '/').slice(0, 200)} | ${verdict}`
}

/** Every Arete line in the menu task's comments, latest last: date|slot → what was said. */
export function parseFeedback(comments: string[]): Map<string, MealFeedback> {
  const out = new Map<string, MealFeedback>()
  for (const c of comments) {
    for (const line of c.split(/\r?\n/)) {
      const r = line.match(/^Arete:\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(\w+)\s*\|.*\|\s*(reason|reason-off):\s*(.+?)\s*$/)
      const [, date, slot, kind, reason = ''] = r ?? []
      if (r && (REASONS as readonly string[]).includes(reason)) {
        const key = `${date}|${slot}`
        const f = { ...(out.get(key) ?? {}) }
        const set = new Set(f.reasons ?? [])
        if (kind === 'reason') set.add(reason)
        else set.delete(reason)
        f.reasons = [...set]
        out.set(key, f)
        continue
      }
      const m = line.match(/^Arete:\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(\w+)\s*\|.*\|\s*(ate|skipped|up|down)\s*$/)
      if (!m) continue
      const key = `${m[1]}|${m[2]}`
      const f = { ...(out.get(key) ?? {}) }
      if (m[3] === 'ate') { f.ate = true; f.skipped = false }
      else if (m[3] === 'skipped') { f.skipped = true; f.ate = false }
      else f.score = m[3] === 'up' ? 1 : -1
      out.set(key, f)
    }
  }
  return out
}

const num = (s: string | undefined, max: number): number | null => {
  const n = Number((s ?? '').replace(/[^\d.]/g, ''))
  return (s ?? '').trim() && Number.isFinite(n) && n > 0 && n <= max ? Math.round(n) : null
}

export function parseMenu(text: string): PlannedMeal[] {
  const out: PlannedMeal[] = []
  for (const line of text.split(/\r?\n/)) {
    const parts = line.replace(/^[\s*•-]+/, '').split('|').map((p) => p.trim())
    const [date = '', slotName = '', description = '', kcal, protein] = parts
    if (parts.length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const slot = slotName.toLowerCase().replace(/s$/, '') as MealSlot
    if (!MEAL_SLOTS.includes(slot) || !description) continue
    out.push({ date, slot, description: description.slice(0, 500), kcal: num(kcal, 10_000), proteinG: num(protein, 1_000) })
  }
  return out
}

/** Today's planned meals that aren't logged or skipped yet: a slot with something already in it is left alone. */
export function plannedToOffer(planned: PlannedMeal[], logged: Meal[], date: string): PlannedMeal[] {
  const filled = new Set(logged.map((m) => m.slot))
  return planned.filter((p) => p.date === date && !filled.has(p.slot) && !p.feedback?.skipped)
}

/** 0.19: today's planned meals you ate (logged from the plan, or marked ate), to rate. */
export function plannedEaten(planned: PlannedMeal[], logged: Meal[], date: string): PlannedMeal[] {
  return planned.filter((p) => p.date === date && (p.feedback?.ate || logged.some((m) => m.slot === p.slot && m.source === 'plan' && m.description === p.description)))
}
