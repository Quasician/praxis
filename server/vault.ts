// 5.10 The Obsidian vault on disk: finding the hobby notes, and adding a session to one's Practice log. The vault's path
// comes from your settings; a note must be a .md file inside it. Praxis never deletes or renames anything there.
import fs from "fs";
import path from "path";
import { hubsFrom, safeNote, withSession, type Session, type VaultNote } from "../src/domain/vault";

/** An existing folder that Obsidian has opened as a vault (it has .obsidian), or an error to show. */
export function checkVault(p: string): string | null {
  if (!p || !path.isAbsolute(p)) return "Give the vault's full path, like G:\\Atelier.";
  try { if (!fs.statSync(p).isDirectory()) return "That isn't a folder."; } catch { return "There's no folder there."; }
  if (!fs.existsSync(path.join(p, ".obsidian"))) return "That folder isn't an Obsidian vault yet: open it in Obsidian first.";
  return null;
}

/** Hobby notes in the vault (a top-level folder with a note of its own name), keeping the words you set. */
export function findHubs(p: string, have: VaultNote[] = []): VaultNote[] {
  const folders = fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => { try { return { folder: d.name, files: fs.readdirSync(path.join(p, d.name)).filter((f) => f.toLowerCase().endsWith(".md")) }; } catch { return { folder: d.name, files: [] }; } });
  return hubsFrom(folders, have);
}

/** Puts a session in a note's Practice log (or updates today's line for it). False when the note isn't there. */
export function logSession(vault: string, note: string, s: Session): boolean {
  if (!safeNote(note)) throw new Error("Not a note in the vault.");
  const root = path.resolve(vault), file = path.resolve(root, note);
  if (!file.startsWith(root + path.sep)) throw new Error("Not a note in the vault.");
  let md: string;
  try { md = fs.readFileSync(file, "utf8"); } catch { return false; }
  const next = withSession(md, s);
  if (next !== md) fs.writeFileSync(file, next, "utf8");
  return true;
}
