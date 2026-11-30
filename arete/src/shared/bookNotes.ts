// 0.26 A note per book in your Obsidian vault: the passages worth keeping, in the book's words. Arete makes the note
// from the vault's "Book note" template the first time you keep a line, adds each passage under "Passages" in the
// order you read them, and fills in the day you finished. It never rewrites what you wrote there. Pure functions; the
// files are read and written in main/vault.ts.

export const BOOKS_FOLDER = 'Books'
export const TEMPLATE_NOTE = 'Templates/Book note.md'

/** A file name Windows accepts: no \/:*?"<>| (or the characters Obsidian links choke on), nothing odd at the ends. */
export function bookFileName(title: string): string {
  const name = title.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '').slice(0, 100).trim()
  return name || 'Untitled book'
}

/** The note's path inside the vault. */
export const bookNoteRel = (title: string) => `${BOOKS_FOLDER}/${bookFileName(title)}.md`

const BUILT_IN = `---
tags: [book]
author: 
started: {{date}}
finished: 
---
# {{title}}

## Passages

## What I make of it

## Try / remember
- 
`

/** A new book note from your template (Obsidian's {{title}} and {{date}}), or a plain one when there's no template. */
export function newBookNote(title: string, today: string, template?: string | null): string {
  const t = template && template.trim() ? template : BUILT_IN
  return t.replace(/\{\{title\}\}/g, title).replace(/\{\{date(?::[^}]*)?\}\}/g, today).replace(/\{\{time(?::[^}]*)?\}\}/g, '')
}

export interface Passage {
  text: string
  /** A page, chapter or location, as you typed it. */
  page?: string
  date: string
}

const isHeading = (l: string) => /^#{1,6}\s/.test(l)
const PASSAGES = /^#{1,6}\s+passages\s*$/i
/** The empty quote the template starts with: "> " and "> — p. ". */
const PLACEHOLDER = /^>\s*(—\s*p\.?\s*)?$/

/** The passage as a quote block: its lines, then where it's from and the day you kept it. */
export function passageBlock(p: Passage): string[] {
  const lines = p.text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter((l, i, all) => l || (i > 0 && i < all.length - 1))
  const where = [p.page?.trim() ? (/^\d/.test(p.page.trim()) ? `p. ${p.page.trim()}` : p.page.trim()) : '', p.date].filter(Boolean).join(' · ')
  return [...lines.map((l) => (l ? `> ${l}` : '>')), `> — ${where}`]
}

/** The note with a passage added at the end of "Passages" (a section is added when the note has none). */
export function withPassage(md: string, p: Passage): string {
  const nl = md.includes('\r\n') ? '\r\n' : '\n'
  let lines = md.split(/\r?\n/)
  let h = lines.findIndex((l) => PASSAGES.test(l.trim()))
  if (h === -1) {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
    lines = [...lines, '', '## Passages']
    h = lines.length - 1
  }
  let end = lines.findIndex((l, i) => i > h && isHeading(l))
  if (end === -1) end = lines.length
  // What's in the section now, without the template's empty quote and without blank lines at its ends.
  let body = lines.slice(h + 1, end)
  if (body.filter((l) => l.trim()).every((l) => PLACEHOLDER.test(l.trim()))) body = []
  while (body.length && !body[0].trim()) body.shift()
  while (body.length && !body[body.length - 1].trim()) body.pop()
  const section = [...body, ...(body.length ? [''] : []), ...passageBlock(p), '']
  return [...lines.slice(0, h + 1), ...section, ...lines.slice(end)].join(nl)
}

/** The note with its "finished:" property set, when it has that property and it's still empty. */
export function withFinished(md: string, date: string): string {
  const lines = md.split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return md
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === '---')
  if (close === -1) return md
  const at = lines.findIndex((l, i) => i > 0 && i < close && /^finished\s*:/i.test(l))
  if (at === -1) lines.splice(close, 0, `finished: ${date}`)
  else if (/^finished\s*:\s*$/i.test(lines[at])) lines[at] = `finished: ${date}`
  else return md
  return lines.join(md.includes('\r\n') ? '\r\n' : '\n')
}

/** The vault's name as Obsidian knows it (its folder's name), and the link that opens a note in it. */
export const vaultName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''
export function obsidianLink(vaultPath: string, rel: string): string {
  return `obsidian://open?vault=${encodeURIComponent(vaultName(vaultPath))}&file=${encodeURIComponent(rel)}`
}
