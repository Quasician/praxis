// 5.10 The Obsidian vault on disk: finding the hobby notes, and adding a session to one's Practice log. The vault's path
// comes from your settings; a note must be a .md file inside it. Praxis never deletes or renames anything there.
import fs from "fs";
import path from "path";
import { captureNote, hubsFrom, safeNote, triesIn, withSession, withTick, type Session, type TryItem, type VaultNote } from "../src/domain/vault";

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

// ---------- 5.11: what to try, and quick capture ----------

const inside = (vault: string, rel: string) => {
  if (!safeNote(rel)) throw new Error("Not a note in the vault.");
  const root = path.resolve(vault), file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep)) throw new Error("Not a note in the vault.");
  return file;
};

/**
 * What to try next for a hobby: unchecked items under "What to try" in the hobby's own note first (your chosen focus),
 * then in the other notes of its folder, the most recently changed first (the video you just saved).
 */
export function tries(vault: string, hub: string, max = 5): TryItem[] {
  const folder = hub.split("/")[0], dir = path.dirname(inside(vault, hub));
  let names: string[] = [];
  try { names = fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".md") && !n.startsWith(".")); } catch { return []; }
  const own = hub.split("/").pop()!;
  const others = names.filter((n) => n !== own).map((n) => { try { return { n, t: fs.statSync(path.join(dir, n)).mtimeMs }; } catch { return { n, t: 0 }; } })
    .sort((a, b) => b.t - a.t).slice(0, 100).map((x) => x.n);
  const out: TryItem[] = [];
  for (const n of [...(names.includes(own) ? [own] : []), ...others]) {
    if (out.length >= max) break;
    let md = "";
    try { if (fs.statSync(path.join(dir, n)).size > 300_000) continue; md = fs.readFileSync(path.join(dir, n), "utf8"); } catch { continue; }
    for (const text of triesIn(md)) { if (out.length < max) out.push({ file: `${folder}/${n}`, text: text.slice(0, 300) }); }
  }
  return out;
}

/** Ticks a "What to try" item in a note. False when it's no longer there (ticked or reworded meanwhile). */
export function tickTry(vault: string, file: string, text: string): boolean {
  const f = inside(vault, file);
  let md: string;
  try { md = fs.readFileSync(f, "utf8"); } catch { return false; }
  const next = withTick(md, text);
  if (next === null) return false;
  fs.writeFileSync(f, next, "utf8");
  return true;
}

/** A captured thought or link becomes a new note in the vault's Inbox folder. Returns its path in the vault. */
export function capture(vault: string, text: string, now = new Date()): string {
  const note = captureNote(text, now);
  if (!note) throw new Error("Nothing to capture.");
  const dir = path.join(path.resolve(vault), "Inbox");
  fs.mkdirSync(dir, { recursive: true });
  let name = note.name;
  for (let i = 2; fs.existsSync(path.join(dir, `${name}.md`)) && i < 100; i++) name = `${note.name} ${i}`;
  fs.writeFileSync(path.join(dir, `${name}.md`), note.body, { encoding: "utf8", flag: "wx" });
  return `Inbox/${name}.md`;
}
