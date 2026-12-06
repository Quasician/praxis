// 5.0 One settings page: everything that changes how Praxis behaves, in sections, with a search box.
// (Each section is the same form that used to be its own dialog, so nothing about saving changed.)
import { useMemo, useState, type ReactNode } from "react";
import { updateConfig } from "../data/actions";
import { useData } from "../data/useData";
import { copyDiagnostics } from "../lib/diagnostics";
import { api } from "../lib/api";
import { queryClient, qk } from "../data/queries";
import { VERSION } from "../lib/version";
import { toast, useUi } from "../state/ui";
import { ClaudeKey } from "./BrainDump";
import { CalendarsBody } from "./CalendarsDialog";
import { Dialog, Fold, SettingsSearching } from "./common";
import { PlannerBody } from "./PlannerSettings";
import { RemindersBody } from "./RemindersDialog";
import { WallpaperBody } from "./WallpaperDialog";
import { BackupSettings } from "./BackupSettings";
import { syncEverything, useConnections } from "../data/health";
import { usageReport } from "../domain/usage";
import { ymd } from "../lib/dates";

/** Whether each thing Praxis depends on is working. */
function ConnectionsSection() {
  const { rows } = useConnections();
  const [busy, setBusy] = useState(false);
  const sync = async () => {
    setBusy(true);
    try { toast(await syncEverything()); } catch (e) { toast(`Couldn't sync: ${e instanceof Error ? e.message : String(e)}`); } finally { setBusy(false); }
  };
  return (
    <div className="conn" id="connections">
      <div className="conn-head">
        <h3>Connections</h3>
        <button type="button" className="ghost-btn" id="conn-sync" disabled={busy} onClick={() => void sync()}>{busy ? "Syncing…" : "Sync now"}</button>
      </div>
      <p className="dialog-sub">Whether everything Praxis and Arete depend on is working right now. Anything red also shows in the top bar.</p>
      <ul className="conn-list">
        {rows.map((r) => (
          <li key={r.id} className={`conn-row ${r.state}`} data-conn={r.id} data-state={r.state}>
            <span className="conn-dot" aria-hidden="true" />
            <span className="conn-name">{r.name}</span>
            <span className="conn-detail">{r.detail}{r.fix && r.state !== "ok" ? ` ${r.fix}` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 5.6 What you use: which parts of Praxis you've opened in the last 30 days, so the rest can go. */
function UsageSection() {
  const { config } = useData();
  const r = usageReport(config?.usage, ymd(new Date()));
  const when = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" }) : "");
  return (
    <div className="conn" id="usage">
      <h3>What you use</h3>
      {!r.ready ? (
        <p className="dialog-sub">Praxis started keeping track{r.since ? ` on ${when(r.since)}` : " today"}. After two weeks this shows what you never open, so it can go. Only the days are kept, nothing about your tasks.</p>
      ) : (
        <>
          <p className="dialog-sub">Days used in the last 30. Anything in “Not opened” is a candidate to remove: tell Claude which ones and they'll be taken out.</p>
          <ul className="conn-list">
            {r.used.map((u) => <li key={u.key} className="conn-row ok" data-use={u.key}><span className="conn-dot" /><span className="conn-name">{u.name}</span><span className="conn-detail">{u.days30} {u.days30 === 1 ? "day" : "days"} · last {when(u.last)}</span></li>)}
          </ul>
          {r.unused.length > 0 && <><h4>Not opened in 30 days</h4><p className="dialog-sub" id="usage-unused">{r.unused.map((u) => u.name).join(", ")}</p></>}
        </>
      )}
    </div>
  );
}

type Key = "status" | "look" | "planner" | "reminders" | "app";
interface Section { key: Key; label: string; words: string; render: () => ReactNode }
/** Sections that were folded into another; links to the old names still land in the right place. */
const MOVED: Record<string, Key> = { calendars: "status", claude: "status", wallpaper: "look", backups: "app", arete: "status" };
const keyOf = (at: string | undefined): Key | undefined => (at ? MOVED[at] || (at as Key) : undefined);

export function SettingsDialog() {
  return <Dialog name="settings" id="settings-dialog" className="settings-dialog"><Body /></Dialog>;
}

/** Open the settings at a section (from anywhere). */
export const openSettings = (at?: Key | keyof typeof MOVED) => { useUi.setState({ settingsAt: at }); useUi.getState().openDialog("settings"); };

function Body() {
  const start = keyOf(useUi((s) => s.settingsAt));
  const [at, setAt] = useState<Key>(start || "look");
  const [q, setQ] = useState("");
  const close = () => useUi.getState().closeDialog("settings");
  // Six sections, each showing what most people change; the rest is folded away underneath.
  const sections: Section[] = useMemo(() => [
    { key: "status", label: "Connections", words: "connections status sync working broken error usage use unused prune todoist calendar calendars google outlook ics events links weather wallpaper arete withings hevy concept2 claude ai anthropic key brain dump command bar", render: () => (
      <>
        <ConnectionsSection />
        <Fold id="set-calendars" opens="calendars" title="Calendars" hint="events on your timeline; the planner works around them"><CalendarsBody /></Fold>
        <Fold id="set-claude" opens="claude" title="Claude" hint="brain dumps, first steps, backlog cleanup"><ClaudeKey onDone={() => toast("Saved")} /></Fold>
        <Fold id="set-usage" title="What you use" hint="what you haven't opened in 30 days"><UsageSection /></Fold>
      </>
    ) },
    { key: "look", label: "Look", words: "theme dark light auto warm evening colors canvas tabs horizon classic day layout focus mode wallpaper mottos sky stars desktop background slideshow weather", render: () => <Look /> },
    { key: "planner", label: "Planner", words: "work hours day start end plan auto morning commit energy weekly letter learn chime deep light labels contexts music spotify playlist time windows obsidian vault notes", render: () => <PlannerBody /> },
    { key: "reminders", label: "Reminders and focus", words: "reminders nudges heads up notifications sound chime block gate full screen lock focus firefox steam reddit apps sites wind down tonight time check", render: () => <RemindersBody /> },
    { key: "app", label: "App and backups", words: "version update diagnostics help shortcuts keyboard login strip tray todoist backup backups restore copy onedrive dropbox cloud folder history safe lost", render: () => <><AppSection /><BackupSettings /></> },
  ], []);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? sections.filter((s) => words.every((w) => (s.label + " " + s.words).toLowerCase().includes(w))) : sections;
  const cur = shown.find((s) => s.key === at) || shown[0];
  return (
    <div className="settings" id="settings">
      <div className="settings-head">
        <h2>Settings</h2>
        <input id="settings-search" className="settings-search" placeholder="Search settings (e.g. lock, theme, wind down)" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="icon-btn" aria-label="Close" id="settings-close" onClick={close}>×</button>
      </div>
      <div className="settings-main">
        <nav className="settings-nav" aria-label="Sections">
          {shown.map((s) => <button type="button" key={s.key} data-section={s.key} className={cur?.key === s.key ? "on" : ""} onClick={() => setAt(s.key)}>{s.label}</button>)}
          {!shown.length && <p className="dialog-note">Nothing matches “{q}”.</p>}
        </nav>
        <SettingsSearching.Provider value={words.length > 0}>
          <section className="settings-body" data-section={cur?.key}>{cur?.render()}</section>
        </SettingsSearching.Provider>
      </div>
    </div>
  );
}

function Look() {
  const { config } = useData();
  const ui = config?.ui || {};
  const set = (patch: Record<string, unknown>) => updateConfig((c) => ({ ...c, ui: { ...(c.ui || {}), ...patch } })).catch(() => undefined);
  return (
    <div className="settings-look">
      <div className="form-row"><span className="form-label">Theme</span>
        <div className="seg" role="radiogroup" aria-label="Theme">
          {(["auto", "dark", "light"] as const).map((t) => (
            <button type="button" key={t} role="radio" aria-checked={(ui.theme || "auto") === t} data-theme-opt={t} className={(ui.theme || "auto") === t ? "on" : ""} onClick={() => set({ theme: t })}>{t === "auto" ? "Auto" : t === "dark" ? "Dark" : "Light"}</button>
          ))}
        </div>
      </div>
      <label className="switch-row"><input type="checkbox" id="warm-evenings" checked={ui.warmEvenings !== false} onChange={(e) => set({ warmEvenings: e.target.checked })} /> <span>Warmer colors after 8 PM</span></label>
      <label className="switch-row"><input type="checkbox" id="focus-mode" checked={!!ui.focus} onChange={(e) => set({ focus: e.target.checked })} /> <span>Focus mode (F): only what's next</span></label>
      <Fold id="set-wallpaper" opens="wallpaper" title="Desktop wallpaper" hint="your mottos on the living sky"><WallpaperBody /></Fold>
    </div>
  );
}

function AppSection() {
  const open = useUi((s) => s.openDialog);
  return (
    <div className="settings-app">
      <p className="dialog-note">Praxis {VERSION}. Updates install by themselves; the tray icon's menu has <b>Check for updates</b>, <b>Open at login</b> and the <b>Edge horizon</b> strip at the top of the screen.</p>
      <div className="settings-row">
        <button type="button" className="ghost-btn" id="settings-news" onClick={() => useUi.setState({ newsOpen: true })}>What's new</button>
        <button type="button" className="ghost-btn" onClick={() => open("help")}>Keyboard shortcuts</button>
        <button type="button" className="ghost-btn" id="settings-diagnostics" onClick={async () => {
          try { toast(await copyDiagnostics() ? "Diagnostics copied. Paste them into your chat with Claude." : "Couldn't copy the diagnostics."); }
          catch (e) { toast(`Couldn't gather the diagnostics: ${(e as Error).message}`); }
        }}>Copy diagnostics</button>
        <button type="button" className="ghost-btn" id="disconnect-btn" onClick={async () => {
          if (!confirm("Disconnect Todoist? Your tasks stay in Todoist; Praxis just forgets the token.")) return;
          await api("/api/token", { method: "DELETE" });
          queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== qk.status[0] });
          void queryClient.refetchQueries({ queryKey: qk.status });
        }}>Disconnect Todoist</button>
      </div>
    </div>
  );
}
