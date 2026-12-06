// What to eat a day to stay on your weight goal: a calorie target and a protein target, worked out fresh each day from
// where your trend weight is now, how far it still has to go by the goal's date, and what you burn. What you burn is
// measured from your own logged meals against your weight trend (energy.ts) once there are enough logged days; until then
// it is a rough guess from your weight, and says so. Pure functions.
import { daysBetween, KG_PER_LB } from './logic.ts'
import type { Units } from './types.ts'
import { KCAL_PER_KG, type Balance } from './energy.ts'
import type { WeightGoal } from './targets.ts'

/** A rough day's burn before your own logs can measure it: kcal per kg of body weight, for an active adult. */
export const ROUGH_KCAL_PER_KG = 31
/** Never aim to lose more than this share of your weight a week (1%), or gain more than half of it. */
export const MAX_LOSS_SHARE = 0.01
export const MAX_GAIN_SHARE = 0.005
/** Never aim to eat less than this, or more than 1,000 kcal under what you burn. */
export const MIN_KCAL = 1500
export const MAX_DEFICIT = 1000
/** Protein a day per kg: of your goal weight while losing (so a heavier start doesn't inflate it), else of your weight now. */
export const PROTEIN_G_PER_KG = 1.8
/** Within this of the target, the goal is to hold steady. */
export const HOLD_WITHIN_KG = 0.5

export interface DailyTargets {
  kcal: number
  proteinG: number
  /** What you burn a day, as used: measured from your logs, or the rough guess. */
  burn: number
  basis: 'measured' | 'rough'
  /** The weekly change the calories aim for, kg (negative: losing). */
  paceKg: number
  /** The goal's own pace was faster than is sensible, so the target aims slower than the date needs. */
  capped: boolean
  /** The calories hit the floor (MIN_KCAL or MAX_DEFICIT under burn). */
  floored: boolean
  aim: 'lose' | 'gain' | 'hold'
}

export interface TargetsInput {
  goal: WeightGoal | null
  /** Your trend weight now, kg. */
  trendKg: number | null
  /** The measured burn over the last weeks, if there is one (energy.ts `balanceAt`). */
  balance: Balance | null
  today: string
}

const round = (x: number, to: number) => Math.round(x / to) * to

/**
 * Today's targets, or null without a weight goal or a trend weight. The pace is re-planned every day from where you
 * are, so a slow week asks a little more of the weeks left rather than drawing a line you already fell off; it is capped
 * at a sensible rate (MAX_LOSS_SHARE, MAX_GAIN_SHARE), and past the goal's date the aim is to hold the target.
 */
export function dailyTargets({ goal, trendKg, balance, today }: TargetsInput): DailyTargets | null {
  if (!goal || trendKg == null || !(trendKg > 0)) return null
  const gap = goal.targetKg - trendKg
  const daysLeft = daysBetween(today, goal.by)
  const aim: DailyTargets['aim'] = Math.abs(gap) <= HOLD_WITHIN_KG ? 'hold' : gap < 0 ? 'lose' : 'gain'
  let paceKg = aim === 'hold' ? 0 : daysLeft > 0 ? (gap / daysLeft) * 7 : 0
  let capped = false
  const maxLoss = trendKg * MAX_LOSS_SHARE, maxGain = trendKg * MAX_GAIN_SHARE
  // Past the date with a gap left: keep going at the sensible rate rather than stopping.
  if (aim !== 'hold' && daysLeft <= 0) paceKg = aim === 'lose' ? -maxLoss : maxGain
  if (paceKg < -maxLoss) { paceKg = -maxLoss; capped = true }
  if (paceKg > maxGain) { paceKg = maxGain; capped = true }

  const basis = balance ? 'measured' : 'rough'
  const burn = balance ? balance.burn : trendKg * ROUGH_KCAL_PER_KG
  const raw = burn + (paceKg * KCAL_PER_KG) / 7
  const floor = Math.max(MIN_KCAL, burn - MAX_DEFICIT)
  const floored = raw < floor
  const kcal = round(Math.max(raw, floor), 10)
  const proteinKg = aim === 'lose' ? goal.targetKg : trendKg
  return {
    kcal,
    proteinG: round(proteinKg * PROTEIN_G_PER_KG, 5),
    burn: balance ? Math.round(burn) : round(burn, 10),   // a guess shouldn't look precise
    basis,
    paceKg: Math.round(paceKg * 100) / 100,
    capped,
    floored,
    aim
  }
}

/** How today stands against the targets: what's left to eat, and whether protein is behind. */
export function intakeLeft(t: DailyTargets, eatenKcal: number, eatenProteinG: number): { kcal: number; proteinG: number; over: boolean } {
  return { kcal: Math.round(t.kcal - eatenKcal), proteinG: Math.max(0, Math.round(t.proteinG - eatenProteinG)), over: eatenKcal > t.kcal + 100 }
}

/** What the engine answers for `foodTargets`: today's targets (null without a goal or a weigh-in) and what's eaten so far. */
export interface FoodTargetsView {
  targets: DailyTargets | null
  hasGoal: boolean
  today: { kcal: number; proteinG: number; meals: number }
}

const weight = (kg: number, units: Units, digits = 1) => `${(units === 'lb' ? kg / KG_PER_LB : kg).toFixed(digits)} ${units}`
const thousands = (n: number) => Math.round(n).toLocaleString('en-US')

/** One sentence on where the targets come from, e.g. "Losing 1.1 lb a week to 185.0 lb: you burn about 2,800 kcal a day, measured from your logs." */
export function targetsWhy(t: DailyTargets, goal: WeightGoal, units: Units): string {
  const to = weight(goal.targetKg, units)
  const head = t.aim === 'hold' ? `Holding at ${to}` : `${t.aim === 'lose' ? 'Losing' : 'Gaining'} ${weight(Math.abs(t.paceKg), units)} a week to ${to}`
  const slower = t.capped ? ' (slower than the date asks, which would be too fast)' : ''
  const burn = t.basis === 'measured'
    ? `you burn about ${thousands(t.burn)} kcal a day, measured from your meals and weight`
    : `you burn roughly ${thousands(t.burn)} kcal a day, a guess from your weight until about two weeks of meals are logged`
  const floor = t.floored ? ` Calories are held at ${thousands(t.kcal)}, the least it will suggest.` : ''
  return `${head}${slower}: ${burn}.${floor}`
}
