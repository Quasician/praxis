// The combined app's move-in (docs/adr/0004): Praxis's side of who writes to Todoist, Hevy and your vault for Arete's
// data. The rules are Arete's, pure, in arete/src/shared/owner.ts; this file reads and writes the two small files:
//   <installed Arete's data>/bridge/arete-owner.json   Arete's (0.34 and later): its heartbeat, quiet or taken back
//   <Praxis data>/bridge/praxis-claim.json             Praxis's: written when you move Arete in
// Small and loaded always: it imports nothing of Arete's engine.
import fs from "fs";
import path from "path";
import {
  ARETE_OWNER_FILE, PRAXIS_CLAIM_FILE, PRAXIS_KEYS_FILE, moveInProblem, ownership, parseAreteOwner, parsePraxisClaim,
  type HandoverSecret, type Ownership, type PraxisClaim,
} from "../arete/src/shared/owner";

export const claimFile = (dataDir: string): string => path.join(dataDir, "bridge", PRAXIS_CLAIM_FILE);
export const areteOwnerFile = (sourceDir: string): string => path.join(sourceDir, "bridge", ARETE_OWNER_FILE);

function readJson(file: string): unknown {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) as unknown; } catch { return null; }
}

const readClaim = (dataDir: string) => parsePraxisClaim(readJson(claimFile(dataDir)));
const readArete = (sourceDir: string | undefined) => (sourceDir ? parseAreteOwner(readJson(areteOwnerFile(sourceDir))) : null);

/** Who owns Arete's outside writes now. */
export function ownerNow(dataDir: string, sourceDir: string | undefined, now = Date.now()): Ownership {
  return ownership(readArete(sourceDir), readClaim(dataDir), now);
}

/** Praxis's claim, written whole (a temporary file, then a rename) so Arete never reads half of it. */
export function writeClaim(dataDir: string, version: string, now = Date.now()): PraxisClaim {
  const claim: PraxisClaim = { claimedAt: new Date(now).toISOString(), version: /^\d+\.\d+\.\d+$/.test(version) ? version : "0.0.0" };
  const file = claimFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(claim, null, 2));
  fs.renameSync(`${file}.tmp`, file);
  return claim;
}

export type MoveInStep =
  /** Praxis may not move in yet; says why in plain words. */
  | { state: "problem"; message: string }
  /** Praxis has asked; Arete is running and hasn't stepped aside yet (it looks every half minute). */
  | { state: "waiting" }
  /** Praxis owns Arete's writes: its data can be copied in. */
  | { state: "ready" };

/**
 * One step of moving in, safe to repeat: asks (writes the claim) unless Praxis already has, and says whether Arete has
 * stepped aside. Beside an installed Arete, only one that knows to hand over (0.34 or later) is asked; with no Arete on
 * this computer, Praxis simply starts Arete's side fresh.
 */
export function moveInStep(dataDir: string, sourceDir: string | undefined, version: string, now = Date.now()): MoveInStep {
  const arete = readArete(sourceDir);
  let own = ownership(arete, readClaim(dataDir), now);
  if (own.owner === "arete") {
    const installed = !!sourceDir && fs.existsSync(path.join(sourceDir, "arete.sqlite"));
    const problem = installed ? moveInProblem(arete) : null;
    if (problem) return { state: "problem", message: problem };
    own = ownership(arete, writeClaim(dataDir, version, now), now);
  }
  return own.owner === "praxis" ? { state: "ready" } : { state: "waiting" };
}

/**
 * At start, with the switch on (moved in) but no claim here: Praxis's data came from a backup made on your other
 * computer (the claim stays with the computer it was made on). Praxis claims again here, beside an Arete that knows to
 * hand over, or none; beside an older Arete it only looks until you move in. Says what it did.
 */
export function claimAfterRestore(dataDir: string, sourceDir: string | undefined, version: string, now = Date.now()): "claimed" | "look" | null {
  if (readClaim(dataDir)) return null;
  const installed = !!sourceDir && fs.existsSync(path.join(sourceDir, "arete.sqlite"));
  if (installed && moveInProblem(readArete(sourceDir))) return "look";
  writeClaim(dataDir, version, now);
  return "claimed";
}

/**
 * 6.0: whether to offer moving in: an Arete that knows to hand over (0.34 or later) is installed here, and Praxis hasn't
 * asked yet (after "Use Arete again", Praxis doesn't ask again on its own).
 */
export function moveInOffered(dataDir: string, sourceDir: string | undefined, now = Date.now()): boolean {
  if (!sourceDir || !fs.existsSync(path.join(sourceDir, "arete.sqlite"))) return false;
  const arete = readArete(sourceDir);
  if (moveInProblem(arete)) return false;
  const own = ownership(arete, readClaim(dataDir), now);
  return own.owner === "arete" && own.why === "no-claim";
}

export const keysAskFile = (dataDir: string): string => path.join(dataDir, "bridge", PRAXIS_KEYS_FILE);

/**
 * 6.1: asks the Arete that stepped aside for the keys Praxis lacks (Arete 0.35 answers within half a minute, to this
 * server on this computer, with the one-time token). Written whole, and removed once answered.
 */
export function writeKeysAsk(dataDir: string, port: number, token: string, want: HandoverSecret[]): void {
  const file = keysAskFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ port, token, want }, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}
export function clearKeysAsk(dataDir: string): void {
  fs.rmSync(keysAskFile(dataDir), { force: true });
}
