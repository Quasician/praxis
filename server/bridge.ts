// 5.3 The bridge to Arete (src/domain/arete.ts says what's in each file). The server reads Arete's file and writes Praxis's;
// the window decides what goes in it. Only the desktop app has a bridge (or a run with PRAXIS_BRIDGE_DIR set).
import fs from "fs";
import path from "path";
import { PRAXIS_FILE } from "../src/domain/bridgeContract";

export interface BridgePaths { dir: string; areteFile: string }
const LIMIT = 200_000;

export function bridgePaths(given?: BridgePaths): BridgePaths | null {
  const dir = process.env.PRAXIS_BRIDGE_DIR || given?.dir, areteFile = process.env.PRAXIS_ARETE_FILE || given?.areteFile;
  return dir && areteFile ? { dir, areteFile } : null;
}

/** Arete's file as JSON, or null (Arete not installed, not run yet, or mid-write). */
export function readArete(p: BridgePaths): unknown {
  try {
    const text = fs.readFileSync(p.areteFile, "utf8");
    return text.length > LIMIT ? null : JSON.parse(text);
  } catch { return null; }
}

/** Writes Praxis's file (to a temp file first, so Arete never reads half of it). Skips the write when nothing changed. */
let last = "";
export function writePraxis(p: BridgePaths, data: Record<string, unknown>) {
  const body = JSON.stringify({ ...data, writtenAt: "" });
  if (body === last) return false;
  const file = path.join(p.dir, PRAXIS_FILE), text = JSON.stringify(data, null, 1);
  if (text.length > LIMIT) throw new Error("Too much for the bridge file");
  fs.mkdirSync(p.dir, { recursive: true });
  try { fs.writeFileSync(file + ".tmp", text); fs.renameSync(file + ".tmp", file); }
  catch { fs.writeFileSync(file, text); fs.rmSync(file + ".tmp", { force: true }); }   // Windows refuses the swap while Arete has it open
  last = body;
  return true;
}
