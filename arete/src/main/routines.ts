// Hevy routines as of the last good sync, kept in memory: the start card's next targets and what you did last time.
// Read again after each sync that reached Hevy (engine.ts), since the progression may have moved the targets on.
import type { Routine } from '../shared/progression.ts'
import { listRoutines } from './sync/hevyRoutines.ts'
import type { Settings } from './settings.ts'
import { log } from './log.ts'

let routines: Routine[] = []

/** The routines as last read; empty until a sync has reached Hevy. */
export function currentRoutines(): Routine[] {
  return routines
}

/** Reads the routines again; true when they were read (false with no Hevy key, or when Hevy didn't answer). */
export async function refreshRoutines(settings: Settings): Promise<boolean> {
  const key = settings.getSecret('hevy')
  if (!key) return false
  try {
    routines = (await listRoutines(key)).routines
    return true
  } catch (err) {
    log('bridge routines FAILED', err)
    return false
  }
}
