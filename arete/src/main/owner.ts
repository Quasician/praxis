// 0.34: Arete's side of the handover to Praxis (the rules are in ../shared/owner.ts). While Arete runs it says so in
// <data>/bridge/arete-owner.json every half minute, and reads Praxis's claim. Once Praxis has moved Arete in, Arete goes
// quiet: no syncs, no habit pass, no changes from its window, so Todoist, Hevy and your vault have one writer. "Use Arete
// again" takes the writes back (Praxis sees it and stops its own).
import fs from 'fs'
import path from 'path'
import { log } from './log.ts'
import {
  ARETE_OWNER_FILE,
  HEARTBEAT_MS,
  PRAXIS_CLAIM_FILE,
  areteQuiet,
  parseAreteOwner,
  parsePraxisClaim,
  type AreteOwner,
  type PraxisClaim
} from '../shared/owner.ts'

export const claimFilePath = (appDataDir: string): string =>
  process.env['ARETE_PRAXIS_CLAIM'] || path.join(appDataDir, 'Praxis', 'bridge', PRAXIS_CLAIM_FILE)
export const ownerFilePath = (dataDir: string): string => path.join(dataDir, 'bridge', ARETE_OWNER_FILE)

/** What Arete's window shows: quiet (moved into Praxis) and since when. */
export interface OwnerState {
  quiet: boolean
  since: string | null
}

export interface OwnerWatch {
  quiet(): boolean
  state(): OwnerState
  /** "Use Arete again": Arete owns its writes again until Praxis claims them anew. */
  useAreteAgain(): OwnerState
  stop(): void
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
  } catch {
    return null
  }
}

export function startOwner(o: {
  dataDir: string
  appDataDir: string
  version: string
  /** Called when Arete goes quiet or takes its writes back. */
  onChange: (quiet: boolean) => void
  now?: () => Date
}): OwnerWatch {
  const now = o.now ?? (() => new Date())
  const file = ownerFilePath(o.dataDir)
  const claimFile = claimFilePath(o.appDataDir)
  const before = parseAreteOwner(readJson(file))
  let own: Pick<AreteOwner, 'quietAt' | 'takenBackAt'> = { quietAt: before?.quietAt ?? null, takenBackAt: before?.takenBackAt ?? null }
  let claim: PraxisClaim | null = null
  let quiet = false

  const write = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const out: AreteOwner = { version: o.version, heartbeat: now().toISOString(), ...own }
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(out, null, 2))
      fs.renameSync(`${file}.tmp`, file)
    } catch (err) {
      log('owner file FAILED', err)
    }
  }
  const look = () => {
    claim = parsePraxisClaim(readJson(claimFile))
    const next = areteQuiet(own, claim)
    if (next && (!own.quietAt || !claim || Date.parse(own.quietAt) < Date.parse(claim.claimedAt))) own = { ...own, quietAt: now().toISOString() }
    write()
    if (next !== quiet) {
      quiet = next
      log('owner', quiet ? 'quiet: Praxis looks after the outside writes' : 'Arete owns its outside writes')
      o.onChange(quiet)
    }
  }
  // Before the first sync: an Arete started after the move-in is quiet from its first moment.
  quiet = areteQuiet(own, parsePraxisClaim(readJson(claimFile)))
  look()
  const timer = setInterval(look, HEARTBEAT_MS)
  timer.unref?.()

  const state = (): OwnerState => ({ quiet, since: quiet ? own.quietAt : null })
  return {
    quiet: () => quiet,
    state,
    useAreteAgain: () => {
      own = { quietAt: null, takenBackAt: now().toISOString() }
      look()
      return state()
    },
    stop: () => clearInterval(timer)
  }
}
