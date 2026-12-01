// 5.16 Which links Praxis hands to Windows to open.
import test from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { safeExternalUrl } from "../src/domain/links";
import { obsidianLink } from "../src/domain/vault";

test("web pages, email and the apps Praxis opens on purpose are allowed", () => {
  for (const u of [
    "https://app.todoist.com/app/task/123", "http://example.com/a?b=c", "mailto:someone@example.com",
    "spotify:playlist:37i9dQZF1DX0XUsuxWHRQd", "https://open.spotify.com/playlist/abc", "ms-settings:notifications",
    "obsidian://open?vault=Atelier&file=Digital%20Art%2FDigital%20Art.md",
  ]) assert.equal(safeExternalUrl(u), u, u);
});

test("an Obsidian link Praxis builds is allowed", () => {
  const u = obsidianLink({ path: "G:\\Atelier", notes: [] }, "Piano/Piano.md");
  assert.ok(u && safeExternalUrl(u) === u);
});

test("anything that could run something on the computer is refused", () => {
  for (const u of [
    "file:///C:/Windows/System32/calc.exe", "file://server/share/x.exe", "javascript:alert(1)", "data:text/html,<script>1</script>",
    "vbscript:msgbox", "ms-msdt:/id PCWDiagnostic", "search-ms:query=x", "smb://server/share", "\\\\server\\share\\x.exe",
    "C:\\Windows\\System32\\cmd.exe", "obsidian://advanced-uri?vault=x&commandid=y", "obsidian://open?vault=x&file=y&extra=1",
    "spotify:playlist:abc def", "ms-settings:..\\x", "https://user:pass@example.com/", "https://example.com/a b",
    "https://example.com/\nfile:///x", "", "   ", "not a link",
  ]) assert.equal(safeExternalUrl(u), null, u);
});

test("only strings are links", () => {
  for (const v of [null, undefined, 1, {}, ["https://example.com"]]) assert.equal(safeExternalUrl(v), null);
});

test("property: whatever comes back is one of the allowed kinds, unchanged", () => {
  const allowed = /^(https?:\/\/|mailto:|spotify:|ms-settings:|obsidian:\/\/open\?)/;
  fc.assert(fc.property(fc.oneof(fc.string(), fc.webUrl(), fc.constantFrom("file:", "javascript:", "ms-msdt:", "spotify:", "obsidian://").chain((p) => fc.string().map((s) => p + s))), (s) => {
    const r = safeExternalUrl(s);
    return r === null || (r === s.trim() && allowed.test(r));
  }), { numRuns: 2000 });
});
