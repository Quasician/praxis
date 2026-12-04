// 5.19 The desktop app's keys from anywhere, per kind of computer. On Windows they are Ctrl-based, as since 3.x. On a
// Mac they use Command, except "Mark Now done": Cmd+Option+D is macOS's own "show or hide the Dock", so the Mac adds
// Shift to it. One list, so the shortcuts Electron registers and the ones Help and the notices show never disagree.

export type DesktopOs = "mac" | "other";

export interface DesktopKey {
  /** What Electron registers. */
  accelerator: string;
  /** How Praxis writes it for you: "Ctrl+Alt+Q" on Windows, "⌘⌥Q" on a Mac. */
  label: string;
}

export interface DesktopKeys {
  quickAdd: DesktopKey;
  nowDone: DesktopKey;
  capture: DesktopKey;
  captureNote: DesktopKey;
  /** Inside the window: the command bar and "sort" in brain dump (Ctrl or Cmd both work; this is what is shown). */
  commandBar: string;
  sortDump: string;
}

/** Electron's `process.platform` (or the browser's guess) to the kind of keyboard Praxis talks about. */
export function desktopOs(platform: string | undefined): DesktopOs {
  return platform === "darwin" || platform === "mac" ? "mac" : "other";
}

/** "Mac" from a browser's user agent; Praxis's window and any browser tab on a Mac both say Macintosh. */
export function osFromUserAgent(ua: string | undefined): DesktopOs {
  return /Macintosh|Mac OS X/.test(ua ?? "") ? "mac" : "other";
}

const MAC_SYMBOL: Record<string, string> = { CommandOrControl: "⌘", Command: "⌘", Control: "⌃", Alt: "⌥", Option: "⌥", Shift: "⇧" };
// The Mac writes modifiers in a fixed order: Control, Option, Shift, Command.
const MAC_ORDER = ["⌃", "⌥", "⇧", "⌘"];

/** An Electron accelerator written the way the computer writes it. */
export function keyLabel(accelerator: string, os: DesktopOs): string {
  const parts = accelerator.split("+");
  const key = parts.pop() ?? "";
  if (os === "mac") {
    const mods = parts.map((p) => MAC_SYMBOL[p] ?? p).sort((a, b) => MAC_ORDER.indexOf(a) - MAC_ORDER.indexOf(b));
    return mods.join("") + key;
  }
  return [...parts.map((p) => (p === "CommandOrControl" || p === "Control" ? "Ctrl" : p)), key].join("+");
}

/** Praxis's keys on this kind of computer. */
export function desktopKeys(os: DesktopOs): DesktopKeys {
  const key = (accelerator: string): DesktopKey => ({ accelerator, label: keyLabel(accelerator, os) });
  return {
    quickAdd: key("CommandOrControl+Shift+Space"),
    nowDone: key(os === "mac" ? "CommandOrControl+Alt+Shift+D" : "CommandOrControl+Alt+D"),
    capture: key("CommandOrControl+Alt+Q"),
    captureNote: key("CommandOrControl+Alt+N"),
    commandBar: keyLabel("CommandOrControl+K", os),
    sortDump: keyLabel("CommandOrControl+Enter", os),
  };
}
