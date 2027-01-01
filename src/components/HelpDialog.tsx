import { Component, type ReactNode } from "react";
import { useUi } from "../state/ui";
import { Dialog } from "./common";
import { RELEASE_URL, VERSION } from "../lib/version";
import { isMac, keys } from "../lib/platform";

const KEYS: [string, string][] = [
  [`/  or  ${keys.commandBar}`, "Command bar: say it in plain words (move groceries to 4, skip gym, focus on taxes)"],
  ["Q", "Quick add"],
  ["B", "Brain dump (Claude)"],
  ["P", "Plan my day"],
  ["Enter", "Accept the proposed plan"],
  ["M", "Start the day: pick today's must-dos"],
  ["N", "New project (Claude breaks it into steps)"],
  ["+", "Add anything: a task, a meal, a weigh-in, a session, a project"],
  ["G", "Progress"],
  ["H", "Atlas: your hobbies as one island"],
  ["F", "Focus mode: only what's next"],
  ["D · W · A", "Day, Week, Sky (your areas)"],
  ["1 · 2", "Today, Inbox"],
  ["R", "Refresh from Todoist"],
  ["Esc", "Cancel a drag, close a dialog"],
  ["?", "This list"],
];
const DESKTOP: [string, string][] = [
  [keys.quickAdd.label, "Quick add from anywhere"],
  [keys.nowDone.label, "Mark the Now task done, from anywhere"],
  [keys.capture.label, "Send the clipboard to your Todoist Inbox, from anywhere"],
  [keys.captureNote.label, "Send the clipboard (a video link, a thought) to your notes in Obsidian, from anywhere"],
  [isMac ? "⌃⌘F" : "F11", "Full screen"],
  [isMac ? "⌘+  ·  ⌘−  ·  ⌘0" : "Ctrl +  ·  Ctrl −  ·  Ctrl 0", "Zoom in, out, reset"],
];

export function HelpDialog() {
  const close = useUi((s) => s.closeDialog);
  return (
    <Dialog name="help" id="help-dialog" className="help-dialog">
      <div className="help-form">
        <h2>Keyboard shortcuts</h2>
        <dl className="keys">{KEYS.map(([k, v]) => <div key={k}><dt>{k.split("  ").map((x, i) => <kbd key={i}>{x}</kbd>)}</dt><dd>{v}</dd></div>)}</dl>
        <h3>Anywhere, and the window</h3>
        <dl className="keys">{DESKTOP.map(([k, v]) => <div key={k}><dt>{k.split("  ").map((x, i) => <kbd key={i}>{x}</kbd>)}</dt><dd>{v}</dd></div>)}</dl>
        <p className="dialog-sub">{isMac ? "Right-click Praxis in the Dock" : "Right-click Praxis on the taskbar"} for Quick add, Brain dump and Check for updates.</p>
        <div className="dialog-actions">
          <a className="help-version" id="app-version" href={RELEASE_URL} target="_blank" rel="noopener" title="What's new in this version">Praxis {VERSION}</a>
          <span className="spacer" />
          <a className="ghost-btn" href="https://github.com/Quasician/praxis#readme" target="_blank" rel="noopener">How it works</a>
          <button type="button" className="primary" onClick={() => close("help")}>Got it</button>
        </div>
      </div>
    </Dialog>
  );
}

/** If part of the screen crashes, show a way out instead of a blank window. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error("Praxis crashed:", error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash" id="crash">
        <h2>Something broke on this screen.</h2>
        <p>Your tasks are safe in Todoist. Reloading usually fixes it.</p>
        <pre>{String(this.state.error.message || this.state.error)}</pre>
        <button className="primary" onClick={() => location.reload()}>Reload Praxis</button>
      </div>
    );
  }
}
