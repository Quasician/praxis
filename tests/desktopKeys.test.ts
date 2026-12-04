import test from "node:test";
import assert from "node:assert/strict";
import { desktopKeys, desktopOs, keyLabel, osFromUserAgent } from "../src/domain/desktopKeys";

test("Windows keeps its Ctrl keys", () => {
  const k = desktopKeys("other");
  assert.deepEqual([k.quickAdd.label, k.nowDone.label, k.capture.label, k.captureNote.label, k.commandBar, k.sortDump],
    ["Ctrl+Shift+Space", "Ctrl+Alt+D", "Ctrl+Alt+Q", "Ctrl+Alt+N", "Ctrl+K", "Ctrl+Enter"]);
  assert.equal(k.nowDone.accelerator, "CommandOrControl+Alt+D");
});

test("the Mac uses Command, and Mark Now done stays off macOS's Dock key", () => {
  const k = desktopKeys("mac");
  assert.deepEqual([k.quickAdd.label, k.nowDone.label, k.capture.label, k.captureNote.label, k.commandBar, k.sortDump],
    ["⇧⌘Space", "⌥⇧⌘D", "⌥⌘Q", "⌥⌘N", "⌘K", "⌘Enter"]);
  // Cmd+Option+D shows and hides the Dock on every Mac.
  for (const x of [k.quickAdd, k.nowDone, k.capture, k.captureNote]) assert.notEqual(x.accelerator, "CommandOrControl+Alt+D");
  assert.equal(k.nowDone.accelerator, "CommandOrControl+Alt+Shift+D");
});

test("every key from anywhere is different on both kinds of computer", () => {
  for (const os of ["mac", "other"] as const) {
    const k = desktopKeys(os);
    const all = [k.quickAdd, k.nowDone, k.capture, k.captureNote].map((x) => x.accelerator);
    assert.equal(new Set(all).size, all.length, os);
  }
});

test("Mac labels put the modifiers in the Mac's order", () => {
  assert.equal(keyLabel("Shift+Control+Alt+CommandOrControl+X", "mac"), "⌃⌥⇧⌘X");
  assert.equal(keyLabel("Control+X", "other"), "Ctrl+X");
  assert.equal(keyLabel("F11", "mac"), "F11");
  assert.equal(keyLabel("Command+Option+X", "mac"), "⌥⌘X");
  assert.equal(keyLabel("Super+X", "mac"), "SuperX");
});

test("which kind of computer", () => {
  assert.equal(desktopOs("darwin"), "mac");
  assert.equal(desktopOs("mac"), "mac");
  assert.equal(desktopOs("win32"), "other");
  assert.equal(desktopOs("linux"), "other");
  assert.equal(desktopOs(undefined), "other");
  assert.equal(osFromUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Praxis Electron/45"), "mac");
  assert.equal(osFromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Electron/45"), "other");
  assert.equal(osFromUserAgent(undefined), "other");
});
