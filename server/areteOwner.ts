// One writer at a time (docs/adr/0004), while an Arete app (0.34 or later) may still be installed beside Praxis: who
// writes to Todoist, Hevy and your vault for Arete's data. The rules are Arete's, pure, in arete/src/shared/owner.ts;
// this file reads and writes the small files:
//   <Arete app's data>/bridge/arete-owner.json   the Arete app's: its heartbeat, quiet or taken back
//   <Praxis data>/bridge/praxis-claim.json       Praxis's: written each time Praxis starts
//   <Praxis data>/bridge/praxis-keys.json        Praxis's: asks the quiet Arete app for the keys Praxis lacks
// Small and loaded always: it imports nothing of Arete's engine.
import fs from "fs";
import path from "path";
import {
  ARETE_OWNER_FILE, PRAXIS_CLAIM_FILE, PRAXIS_KEYS_FILE, ownership, parseAreteOwner, parsePraxisClaim,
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

export const keysAskFile = (dataDir: string): string => path.join(dataDir, "bridge", PRAXIS_KEYS_FILE);

/**
 * 6.1: asks the Arete app that stepped aside for the keys Praxis lacks (Arete 0.35 answers within half a minute, to this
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
