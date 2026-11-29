// 5.10 Your notes in Obsidian. A vault holds one note per hobby (Digital Art/Digital Art.md…). A block for that hobby
// opens its note when it starts, and each session you answer goes into the note's "Practice log" (newest first): the
// date, the real minutes, what it was, and where you left off. Praxis only ever adds or updates its own lines there.
// Pure: the files are read and written by the server (server/vault.ts).
import type { Task, TimeWindow } from "../lib/types";
import { matches } from "./windows";

export interface VaultNote { note: string; match: string }
export interface VaultCfg { path: string; notes: VaultNote[] }

/** Words that point a block at a hobby's note, for the hobbies people usually keep (by the note's folder name). */
export const HUB_WORDS: Record<string, string> = {
  "digital art": "art, draw*, sketch*, paint*, halftone, illustrat*",
  art: "art, draw*, sketch*, paint*",
  "music production": "music, production, produc*, beat*, track*, mix*, daw, cubase, ableton",
  music: "music, beat*, track*, mix*",
  piano: "piano, keys, scales",
  photography: "photo*, camera, shoot*, lightroom, edit photos",
  books: "",
};

/** The vault's name as Obsidian knows it: its folder's name. */
export const vaultName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";

/** A note's path inside the vault is safe to touch: relative, a .md file, no way out of the vault. */
export function safeNote(note: string): boolean {
  if (!note || note.length > 300 || !/\.md$/i.test(note)) return false;
  if (/^[\\/]|^[a-z]:/i.test(note) || /(^|[\\/])\.\.?([\\/]|$)/.test(note) || /[\0<>:"|?*]/.test(note)) return false;
  return !note.split(/[\\/]/).some((part) => part.startsWith("."));
}

/** The hobby note a task belongs to (the first whose words match), or null. */
export function noteFor(t: Pick<Task, "content" | "labels">, vault: VaultCfg | undefined, project = ""): string | null {
  if (!vault?.path || !vault.notes?.length) return null;
  for (const n of vault.notes) {
    if (!n.match.trim() || !safeNote(n.note)) continue;
    const w = { id: n.note, name: n.note, match: n.match, work: "", off: "" } as TimeWindow;
    if (matches(t as Task, w, project)) return n.note;
  }
  return null;
}

/** obsidian://open?vault=Atelier&file=Digital%20Art%2FDigital%20Art.md */
export function obsidianLink(vault: VaultCfg, note: string): string | null {
  const name = vaultName(vault.path);
  if (!name || !safeNote(note)) return null;
  return `obsidian://open?vault=${encodeURIComponent(name)}&file=${encodeURIComponent(note.replace(/\\/g, "/"))}`;
}

/** Only Obsidian's own "open a note" links, nothing else that starts with obsidian:. */
export function isObsidianLink(s: string | null | undefined): boolean {
  return /^obsidian:\/\/open\?vault=[^&\s]+&file=[^&\s]+$/.test(String(s || ""));
}

export interface Session { date: string; title: string; minutes: number | null; outcome: "done" | "partly"; note?: string }

const clean = (s: string, n: number) => s.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** "- 2026-11-29 · 30 min · Art practice · partly · Left off: bars 9–16" */
export function logLine(s: Session): string {
  const parts = [s.date, s.minutes ? `${s.minutes} min` : "", clean(s.title, 120), s.outcome === "partly" ? "partly" : "", s.note ? `Left off: ${clean(s.note, 280)}` : ""];
  return `- ${parts.filter(Boolean).join(" · ")}`;
}

const HEADING = /^#{1,6}\s+practice log\s*$/i;

/**
 * The note with a session's line in its Practice log: replacing the line for the same day and title (a later answer,
 * the real minutes or a note, updates it), else added at the top of the log. No Practice log yet: one is added at the end.
 */
export function withSession(md: string, s: Session): string {
  const nl = md.includes("\r\n") ? "\r\n" : "\n";
  const lines = md.split(/\r?\n/);
  const line = logLine(s);
  const key = `- ${s.date} · `, title = ` · ${clean(s.title, 120)}`;
  const same = (l: string) => l.startsWith(key) && (l.includes(`${title} · `) || l.endsWith(title));
  let h = lines.findIndex((l) => HEADING.test(l.trim()));
  if (h === -1) {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return [...lines, "", "## Practice log", line, ""].join(nl);
  }
  let end = lines.findIndex((l, i) => i > h && /^#{1,6}\s/.test(l));
  if (end === -1) end = lines.length;
  const at = lines.findIndex((l, i) => i > h && i < end && same(l));
  if (at !== -1) { lines[at] = line; return lines.join(nl); }
  // Newest first: above the first entry, after any words under the heading.
  let i = h + 1;
  while (i < end && !lines[i].startsWith("- ")) i++;
  if (i === end) { i = end; while (i > h + 1 && !lines[i - 1].trim()) i--; if (lines[i - 1]?.trim() && !lines[i - 1].startsWith("- ")) lines.splice(i++, 0, ""); }
  lines.splice(i, 0, line);
  return lines.join(nl);
}

/** Hobby notes found in a vault: a top-level folder with a note of its own name ("Piano/Piano.md"), with starting words. */
export function hubsFrom(folders: { folder: string; files: string[] }[], have: VaultNote[] = []): VaultNote[] {
  const out: VaultNote[] = [];
  for (const f of folders) {
    if (f.folder.startsWith(".") || /^(inbox|templates?|attachments?)$/i.test(f.folder)) continue;
    const own = f.files.find((x) => x.toLowerCase() === `${f.folder.toLowerCase()}.md`);
    if (!own) continue;
    const note = `${f.folder}/${own}`;
    const kept = have.find((h) => h.note === note);
    const words = kept ? kept.match : HUB_WORDS[f.folder.toLowerCase()] ?? f.folder.toLowerCase();
    if (words) out.push({ note, match: words });
  }
  return out;
}
