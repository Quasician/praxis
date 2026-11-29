// 5.10 Notes in Obsidian: which note a block opens, and the Practice log lines.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { hubsFrom, isObsidianLink, logLine, noteFor, obsidianLink, safeNote, vaultName, withSession, type VaultCfg } from "../src/domain/vault";
import { checkVault, findHubs, logSession } from "../server/vault";
import type { Task } from "../src/lib/types";

const task = (content: string, labels: string[] = []) => ({ id: "t", content, labels, project_id: "p", priority: 1 } as Task);
const vault: VaultCfg = { path: "G:\\Atelier", notes: hubsFrom([
  { folder: "Digital Art", files: ["Digital Art.md"] }, { folder: "Music Production", files: ["Music Production.md"] },
  { folder: "Piano", files: ["Piano.md"] }, { folder: "Photography", files: ["Photography.md"] },
  { folder: "Books", files: ["Books.md"] }, { folder: "Inbox", files: ["Inbox.md"] }, { folder: "Templates", files: [] },
]) };

test("hobby notes: a folder with a note of its own name, with starting words; inbox, templates and books left out", () => {
  assert.deepEqual(vault.notes.map((n) => n.note), ["Digital Art/Digital Art.md", "Music Production/Music Production.md", "Piano/Piano.md", "Photography/Photography.md"]);
  assert.equal(hubsFrom([{ folder: "Piano", files: ["Piano.md"] }], [{ note: "Piano/Piano.md", match: "keys" }])[0].match, "keys", "your words are kept");
});

test("a block finds its note by its words", () => {
  assert.equal(noteFor(task("🎨 Art practice"), vault), "Digital Art/Digital Art.md");
  assert.equal(noteFor(task("Piano: scales and Hanon"), vault), "Piano/Piano.md");
  assert.equal(noteFor(task("Edit hike photos in Lightroom"), vault), "Photography/Photography.md");
  assert.equal(noteFor(task("Pay xfinity bill"), vault), null);
  assert.equal(noteFor(task("🎨 Art practice"), undefined), null, "no vault, nothing");
});

test("links: Obsidian's open link for the vault's note, and nothing else counts", () => {
  assert.equal(vaultName("G:\\Atelier\\"), "Atelier");
  const l = obsidianLink(vault, "Digital Art/Digital Art.md")!;
  assert.equal(l, "obsidian://open?vault=Atelier&file=Digital%20Art%2FDigital%20Art.md");
  assert.ok(isObsidianLink(l));
  assert.ok(!isObsidianLink("obsidian://advanced-uri?vault=Atelier&commandid=x"));
  assert.ok(!isObsidianLink("https://example.com"));
  for (const bad of ["../x.md", "C:\\x.md", "/etc/x.md", ".obsidian/app.json", "a/../../b.md", "notes.txt"]) assert.ok(!safeNote(bad), bad);
});

const hub = `# Piano\n\n## Practice log\nNewest first. One line per session.\n\n## Other\nkeep\n`;

test("the Practice log: newest first under the heading's words; a later answer updates that day's line", () => {
  const s = { date: "2026-11-29", title: "Piano practice", minutes: 30, outcome: "done" as const };
  const one = withSession(hub, s);
  assert.equal(one, `# Piano\n\n## Practice log\nNewest first. One line per session.\n\n- 2026-11-29 · 30 min · Piano practice\n\n## Other\nkeep\n`);
  const two = withSession(one, { ...s, date: "2026-11-30", minutes: 20, outcome: "partly", note: "left hand, bars 9-16" });
  assert.ok(two.indexOf("2026-11-30") < two.indexOf("2026-11-29"), "newest on top");
  assert.ok(two.includes("- 2026-11-30 · 20 min · Piano practice · partly · Left off: left hand, bars 9-16"));
  const upd = withSession(two, { ...s, minutes: 45 });
  assert.equal(upd.split("2026-11-29").length, 2, "one line a day per block");
  assert.ok(upd.includes("- 2026-11-29 · 45 min · Piano practice"));
  assert.ok(withSession("# Art\n", s).endsWith("## Practice log\n- 2026-11-29 · 30 min · Piano practice\n"), "no log yet: one is added");
  assert.equal(logLine({ ...s, title: "a\nb" }), "- 2026-11-29 · 30 min · a b");
});

test("on disk: only a vault's own notes are written", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atelier-"));
  assert.match(checkVault(dir)!, /isn't an Obsidian vault/);
  fs.mkdirSync(path.join(dir, ".obsidian")); fs.mkdirSync(path.join(dir, "Piano"));
  fs.writeFileSync(path.join(dir, "Piano", "Piano.md"), hub);
  assert.equal(checkVault(dir), null);
  assert.deepEqual(findHubs(dir).map((h) => h.note), ["Piano/Piano.md"]);
  assert.ok(logSession(dir, "Piano/Piano.md", { date: "2026-11-29", title: "Piano practice", minutes: 30, outcome: "done" }));
  assert.ok(fs.readFileSync(path.join(dir, "Piano", "Piano.md"), "utf8").includes("- 2026-11-29 · 30 min · Piano practice"));
  assert.equal(logSession(dir, "Photography/Photography.md", { date: "2026-11-29", title: "x", minutes: 1, outcome: "done" }), false, "a missing note isn't made");
  assert.throws(() => logSession(dir, "../outside.md", { date: "2026-11-29", title: "x", minutes: 1, outcome: "done" }));
});
