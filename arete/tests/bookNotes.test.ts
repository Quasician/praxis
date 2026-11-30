import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bookFileName, bookNoteRel, newBookNote, obsidianLink, passageBlock, withFinished, withPassage } from '../src/shared/bookNotes.ts'
import { checkVault, ensureBookNote, keepPassage, markFinished } from '../src/main/vault.ts'
import { parsePraxisToday } from '../src/shared/bridge.ts'

const template = `---
tags: [book]
author: 
started: {{date}}
finished: 
---
# {{title}}

## Passages
> 
> — p. 

## What I make of it

## Try / remember
- 
`

test('a book note is made from your template, with the title and the day', () => {
  const md = newBookNote('The War of Art', '2026-11-29', template)
  assert.ok(md.includes('# The War of Art'))
  assert.ok(md.includes('started: 2026-11-29'))
  assert.ok(newBookNote('X', '2026-11-29', null).includes('## Passages'), 'no template: a plain note')
  assert.equal(bookFileName('Debt: The First 5000 Years'), 'Debt The First 5000 Years')
  assert.equal(bookNoteRel('Who? What/Why.'), 'Books/Who What Why.md')
})

test('passages go under Passages in the order you keep them; the template\'s empty quote goes', () => {
  const start = newBookNote('The War of Art', '2026-11-29', template)
  const one = withPassage(start, { text: 'The amateur plays for fun.\nThe professional plays for keeps.', page: '62', date: '2026-11-29' })
  assert.ok(one.includes('## Passages\n> The amateur plays for fun.\n> The professional plays for keeps.\n> — p. 62 · 2026-11-29\n\n## What I make of it'))
  assert.ok(!one.includes('> — p. \n'), 'the placeholder is gone')
  const two = withPassage(one, { text: 'Start before you are ready.', page: 'ch. 3', date: '2026-12-02' })
  assert.ok(two.includes('> — p. 62 · 2026-11-29\n\n> Start before you are ready.\n> — ch. 3 · 2026-12-02\n\n## What I make of it'))
  assert.ok(two.includes('## Try / remember\n- \n'), 'the rest of the note is untouched')
  assert.ok(withPassage('# Notes\nmine\n', { text: 'x', date: '2026-12-02' }).endsWith('mine\n\n## Passages\n> x\n> — 2026-12-02\n'))
  assert.deepEqual(passageBlock({ text: 'a\n\nb', date: '2026-12-02' }), ['> a', '>', '> b', '> — 2026-12-02'])
})

test('finishing fills in the note\'s finished day once', () => {
  const md = newBookNote('X', '2026-11-29', template)
  const done = withFinished(md, '2026-12-06')
  assert.ok(done.includes('finished: 2026-12-06'))
  assert.equal(withFinished(done, '2026-12-20'), done, 'a day already there stays')
  assert.equal(withFinished('# No properties\n', '2026-12-06'), '# No properties\n')
})

test('on disk: only Books notes in a real vault; the link opens the note in Obsidian', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-'))
  assert.match(checkVault(dir)!, /isn’t an Obsidian vault/)
  fs.mkdirSync(path.join(dir, '.obsidian'))
  fs.mkdirSync(path.join(dir, 'Templates'))
  fs.writeFileSync(path.join(dir, 'Templates', 'Book note.md'), template)
  assert.equal(checkVault(dir), null)
  const rel = keepPassage(dir, 'Before They Are Hanged', { text: 'You have to be realistic about these things.', page: '14', date: '2026-11-29' })
  assert.equal(rel, 'Books/Before They Are Hanged.md')
  const file = path.join(dir, 'Books', 'Before They Are Hanged.md')
  assert.ok(fs.readFileSync(file, 'utf8').includes('> You have to be realistic about these things.\n> — p. 14 · 2026-11-29'))
  assert.equal(ensureBookNote(dir, 'Before They Are Hanged', '2026-12-01'), rel, 'an existing note is left as it is')
  assert.ok(fs.readFileSync(file, 'utf8').includes('started: 2026-11-29'))
  assert.ok(markFinished(dir, 'Before They Are Hanged', '2026-12-30'))
  assert.ok(fs.readFileSync(file, 'utf8').includes('finished: 2026-12-30'))
  assert.equal(markFinished(dir, 'No note for this one', '2026-12-30'), false)
  assert.equal(obsidianLink('G:\\Atelier', rel), 'obsidian://open?vault=Atelier&file=Books%2FBefore%20They%20Are%20Hanged.md')
})

test('Praxis\'s file carries its vault', () => {
  const base = { app: 'praxis', version: 1, date: '2026-11-29', blocks: [], tinyDone: [], wantSync: null }
  assert.equal(parsePraxisToday(JSON.stringify({ ...base, vault: 'G:\\Atelier' }), '2026-11-29')?.vault, 'G:\\Atelier')
  assert.equal(parsePraxisToday(JSON.stringify(base), '2026-11-29')?.vault, null)
})
