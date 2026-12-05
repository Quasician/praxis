// Habit ticks told to the engine directly (the combined app: Praxis's tickHabitTask), kept until the habit sync has
// closed their tasks in Todoist. Today's only, in a small file in the data folder, so a tick told while Todoist can't
// be reached survives a restart and is applied on the next pass. Task ids and times only, nothing personal.
import fs from 'node:fs'
import path from 'node:path'
import type { EngineTick } from '../shared/bridge.ts'

/** A tick as kept: with the check-in it logged, so taking it back removes that check-in. */
export interface KeptTick extends EngineTick {
  checkInId?: number
}

const HOW = new Set(['done', 'tiny', 'skip'])

function valid(x: unknown): x is KeptTick {
  const t = x as Record<string, unknown> | null
  return (
    !!t &&
    typeof t['taskId'] === 'string' &&
    t['taskId'].length > 0 &&
    t['taskId'].length <= 100 &&
    HOW.has(String(t['how'])) &&
    typeof t['at'] === 'string' &&
    (t['checkInId'] === undefined || Number.isInteger(t['checkInId']))
  )
}

export class TickStore {
  constructor(private readonly file: string) {}

  /** Today's ticks, oldest first; none when the file is from another day, missing or not readable. */
  list(today: string): KeptTick[] {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8')) as { date?: unknown; ticks?: unknown }
      if (data.date !== today || !Array.isArray(data.ticks)) return []
      return data.ticks.filter(valid).slice(0, 100)
    } catch {
      return []
    }
  }

  save(today: string, ticks: KeptTick[]): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ date: today, ticks }))
    fs.renameSync(tmp, this.file)
  }
}

export const tickStore = (dataDir: string): TickStore => new TickStore(path.join(dataDir, 'habit-ticks.json'))
