// 0.26 Book notes in your Obsidian vault (shared/bookNotes.ts has the rules). Only notes in the vault's Books folder
// are ever made or changed, and nothing is deleted or renamed.
import fs from 'node:fs'
import path from 'node:path'
import { TEMPLATE_NOTE, bookNoteRel, newBookNote, withFinished, withPassage, type Passage } from '../shared/bookNotes.ts'

/** An existing folder Obsidian has opened as a vault, or the reason it isn't. */
export function checkVault(p: string): string | null {
  if (!p || !path.isAbsolute(p)) return 'Give the vault’s full path, like G:\\Atelier.'
  try {
    if (!fs.statSync(p).isDirectory()) return 'That isn’t a folder.'
  } catch {
    return 'There’s no folder there.'
  }
  if (!fs.existsSync(path.join(p, '.obsidian'))) return 'That folder isn’t an Obsidian vault yet: open it in Obsidian first.'
  return null
}

function fileOf(vault: string, title: string): { rel: string; file: string } {
  const rel = bookNoteRel(title)
  const root = path.resolve(vault)
  const file = path.resolve(root, rel)
  if (!file.startsWith(root + path.sep)) throw new Error('Not a note in the vault.')
  return { rel, file }
}

/** The book's note, made from the vault's template if it isn't there yet. Returns its path in the vault. */
export function ensureBookNote(vault: string, title: string, today: string): string {
  const { rel, file } = fileOf(vault, title)
  if (!fs.existsSync(file)) {
    let template: string | null = null
    try {
      template = fs.readFileSync(path.join(path.resolve(vault), TEMPLATE_NOTE), 'utf8')
    } catch {
      template = null
    }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, newBookNote(title, today, template), { encoding: 'utf8', flag: 'wx' })
  }
  return rel
}

/** Adds a passage to the book's note (making the note first if needed). */
export function keepPassage(vault: string, title: string, passage: Passage): string {
  const rel = ensureBookNote(vault, title, passage.date)
  const { file } = fileOf(vault, title)
  fs.writeFileSync(file, withPassage(fs.readFileSync(file, 'utf8'), passage), 'utf8')
  return rel
}

/** Fills in the day you finished, when the book has a note. */
export function markFinished(vault: string, title: string, date: string): boolean {
  const { file } = fileOf(vault, title)
  let md: string
  try {
    md = fs.readFileSync(file, 'utf8')
  } catch {
    return false
  }
  const next = withFinished(md, date)
  if (next !== md) fs.writeFileSync(file, next, 'utf8')
  return true
}
