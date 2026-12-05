// 0.32: taking a sick day (or taking it back), from Arete's window or from Praxis through the bridge.
import { setSickDay } from '../shared/sickDay.ts'
import type { Settings } from './settings.ts'
import { log } from './log.ts'

/** Saves the change with the habits' pauses that go with it. `at` is when it was made (Praxis's time when it came from there). */
export function applySickDay(settings: Settings, on: boolean, today: string, at: string, from: 'arete' | 'praxis'): void {
  const next = setSickDay(settings.habits, settings.sick, today, on, at)
  settings.setSick(next.sick, next.habits)
  log('sick day', on ? 'taken' : 'taken back', today, `in ${from}`)
}
