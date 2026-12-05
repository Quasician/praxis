// Who writes to the outside world (Todoist, Hevy, your vault) for Arete's data: Arete itself, or Praxis once Arete has
// moved into it (the combined app). One owner at a time, so the two never both close a task or change a routine.
//
// Two small files, one writer each, like the bridge:
//   <Arete data>/bridge/arete-owner.json    written by Arete (0.34 and later) while it runs: its version, a heartbeat,
//                                           whether it has gone quiet for Praxis, and when you took it back.
//   <Praxis data>/bridge/praxis-claim.json  written by Praxis when you move Arete in: when it asked to be the owner.
//
// Praxis is the owner once it has asked and Arete has either said so (gone quiet) or isn't running (it reads the claim
// before its first sync when it starts). "Use Arete again" in Arete takes it back: a take-back newer than the claim
// makes Arete the owner again, and Praxis stops its outside writes until you move in again. Pure, no imports.

export const ARETE_OWNER_FILE = 'arete-owner.json'
export const PRAXIS_CLAIM_FILE = 'praxis-claim.json'
/** Arete writes its heartbeat this often while it runs; one older than STALE_MS means it isn't running. */
export const HEARTBEAT_MS = 30_000
export const STALE_MS = 3 * 60_000
/** The first Arete that hands over: older ones don't know the files, so Praxis won't move in beside them. */
export const FIRST_HANDOVER_VERSION = '0.34.0'

export interface AreteOwner {
  /** Arete's version. */
  version: string
  /** When Arete last said it is running (ISO). */
  heartbeat: string
  /** When Arete went quiet for Praxis's claim (ISO), or null while it is the owner. */
  quietAt: string | null
  /** When you last chose "Use Arete again" (ISO), or null. */
  takenBackAt: string | null
}
export interface PraxisClaim {
  /** When Praxis asked to be the owner (ISO). */
  claimedAt: string
  /** Praxis's version. */
  version: string
}

const iso = (x: unknown): string | null => (typeof x === 'string' && x.length <= 40 && Number.isFinite(Date.parse(x)) ? x : null)
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const ver = (x: unknown): string | null => (typeof x === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(x) ? x : null)

/** Arete's file as read: null when it's missing, unreadable or not Arete's. */
export function parseAreteOwner(raw: unknown): AreteOwner | null {
  if (!isObj(raw)) return null
  const version = ver(raw.version), heartbeat = iso(raw.heartbeat)
  if (!version || !heartbeat) return null
  return { version, heartbeat, quietAt: iso(raw.quietAt), takenBackAt: iso(raw.takenBackAt) }
}

/** Praxis's claim as read: null when there is none. */
export function parsePraxisClaim(raw: unknown): PraxisClaim | null {
  if (!isObj(raw)) return null
  const claimedAt = iso(raw.claimedAt), version = ver(raw.version)
  return claimedAt && version ? { claimedAt, version } : null
}

/** Whether version a is at least b ("0.34.0" style). */
export function versionAtLeast(a: string, b: string): boolean {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0
    if (x !== y) return x > y
  }
  return true
}

const ms = (s: string | null): number => (s ? Date.parse(s) : -Infinity)

/** A take-back newer than the claim: you chose Arete again after moving in. */
export const takenBack = (arete: AreteOwner | null, claim: PraxisClaim | null): boolean =>
  !!arete?.takenBackAt && !!claim && ms(arete.takenBackAt) > ms(claim.claimedAt)

/** Arete's side: whether it should stay quiet (no syncs, no outside writes, no changes in its window). */
export function areteQuiet(own: Pick<AreteOwner, 'takenBackAt'> | null, claim: PraxisClaim | null): boolean {
  if (!claim) return false
  return !(own?.takenBackAt && ms(own.takenBackAt) > ms(claim.claimedAt))
}

export type Ownership =
  /** Arete owns its outside writes: no claim, or you took it back. */
  | { owner: 'arete'; why: 'no-claim' | 'taken-back' }
  /** Praxis asked; Arete is running and hasn't gone quiet yet. */
  | { owner: 'handing-over' }
  /** Praxis owns them: Arete went quiet, or isn't running and will be quiet when it starts. */
  | { owner: 'praxis' }

/** Praxis's side: who owns Arete's outside writes now. */
export function ownership(arete: AreteOwner | null, claim: PraxisClaim | null, now: number): Ownership {
  if (!claim) return { owner: 'arete', why: 'no-claim' }
  if (takenBack(arete, claim)) return { owner: 'arete', why: 'taken-back' }
  if (!arete) return { owner: 'praxis' }
  if (arete.quietAt && ms(arete.quietAt) >= ms(claim.claimedAt)) return { owner: 'praxis' }
  return now - ms(arete.heartbeat) > STALE_MS ? { owner: 'praxis' } : { owner: 'handing-over' }
}

/**
 * Whether Praxis may move Arete in now, before it writes its claim: only beside an Arete that knows to hand over
 * (0.34 or later has written its file). Null if it may, else why not, in plain words.
 */
export function moveInProblem(arete: AreteOwner | null): string | null {
  if (!arete) return 'Open Arete once after it updates to 0.34 (it updates itself), then try again.'
  if (!versionAtLeast(arete.version, FIRST_HANDOVER_VERSION)) return `Arete is updating itself to ${FIRST_HANDOVER_VERSION}. Try again in a little while.`
  return null
}

// 0.35: Arete's keys, handed to Praxis after the move-in so you don't paste them again. Praxis's server writes
// <Praxis data>/bridge/praxis-keys.json (its port, a one-time token, and which keys it lacks) while it owns Arete's
// writes; a quiet Arete reads it, opens its own keys and sends them once to Praxis on this computer
// (POST http://127.0.0.1:<port>/api/arete/keys), which keeps them in its own key vault and deletes the file.
export const PRAXIS_KEYS_FILE = 'praxis-keys.json'
/** The keys Arete hands over: all but Todoist's, since Praxis lends the engine its own Todoist connection. */
export const HANDOVER_SECRETS = ['hevy', 'concept2', 'anthropic', 'withingsClientId', 'withingsSecret', 'withingsToken', 'garmin'] as const
export type HandoverSecret = (typeof HANDOVER_SECRETS)[number]
export interface KeysRequest {
  port: number
  token: string
  want: HandoverSecret[]
}

const isHandover = (x: unknown): x is HandoverSecret => typeof x === 'string' && (HANDOVER_SECRETS as readonly string[]).includes(x)

/** Praxis's ask for the keys as read: null when there is none or it isn't well formed. */
export function parseKeysRequest(raw: unknown): KeysRequest | null {
  if (!isObj(raw)) return null
  const { port, token, want } = raw
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(token)) return null
  if (!Array.isArray(want)) return null
  return { port, token, want: [...new Set(want.filter(isHandover))] }
}
