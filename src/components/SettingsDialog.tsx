// 5.0 One settings page: everything that changes how Praxis behaves, in sections, with a search box.
// (Each section is the same form that used to be its own dialog, so nothing about saving changed.)
import { useMemo, useState, type ReactNode } from "react";
import { updateConfig } from "../data/actions";
import { useData } from "../data/useData";
import { copyDiagnostics } from "../lib/diagnostics";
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
import { queryClient, qk } from "../data/queries";
import { ENGINE_KEY, moveArete, useAreteEngine } from "../data/areteEngine";

/** 5.6: whether each thing Praxis depends on is working. */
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

type Key = "status" | "look" | "arete" | "planner" | "reminders" | "app";
interface Section { key: Key; label: string; words: string; render: () => ReactNode }
/** 6.3: sections that were folded into another; links to the old names still land in the right place. */
const MOVED: Record<string, Key> = { calendars: "status", claude: "status", wallpaper: "look", backups: "app" };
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
  // 6.3: six sections, each showing what most people change; the rest is folded away underneath.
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
    { key: "reminders", label: "Reminders and focus", words: "reminders nudges heads up notifications sound chime block gate full screen lock focus firefox steam reddit apps sites shutdown wind down time check", render: () => <RemindersBody /> },
    { key: "arete", label: "Arete in Praxis", words: "arete combined one app progress habits training sleep body food reading look only preview try move in", render: () => <AreteSection /> },
    { key: "app", label: "App and backups", words: "version update diagnostics help shortcuts keyboard login strip tray todoist backup backups restore copy onedrive dropbox cloud folder history safe lost", render: () => <><AppSection /><BackupSettings /></> },
  ], []);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? sections.filter((s) => words.every((w) => (s.label + " " + s.words).toLowerCase().includes(w))) : sections;
  const cur = shown.find((s) => s.key === at) || shown[0];
  return (
    <div className="settings" id="settings">
      <div className="settings-head">
        <h2>Settings</h2>
        <input id="settings-search" className="settings-search" placeholder="Search settings (e.g. lock, theme, shutdown)" value={q} onChange={(e) => setQ(e.target.value)} />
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
  const setView = useUi((s) => s.setView);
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
      <Fold id="set-layout" title="Layout" hint="one canvas or four tabs, the day's direction, focus mode">
        <label className="switch-row"><input type="checkbox" id="canvas-layout" checked={ui.canvas !== false} onChange={(e) => { set({ canvas: e.target.checked }); if (useUi.getState().view === "progress") setView("day"); }} /> <span>One canvas (off: the four tabs)</span></label>
        <label className="switch-row"><input type="checkbox" id="horizon-layout" checked={ui.dayLayout !== "classic"} onChange={(e) => set({ dayLayout: e.target.checked ? "horizon" : "classic" })} /> <span>Day as a horizon, left to right (off: top to bottom)</span></label>
        <label className="switch-row"><input type="checkbox" id="focus-mode" checked={!!ui.focus} onChange={(e) => set({ focus: e.target.checked })} /> <span>Focus mode (F): only what's next</span></label>
      </Fold>
      <Fold id="set-wallpaper" opens="wallpaper" title="Desktop wallpaper" hint="your mottos on the living sky"><WallpaperBody /></Fold>
    </div>
  );
}

/**
 * The combined app's switch: look-only (Progress shows Arete's own screens from a fresh copy of the installed Arete's
 * data; changes still happen in Arete), then moving in (Praxis copies Arete's data, keys left behind, and makes Arete's
 * changes from then on while Arete steps aside). "Use Arete again" in Arete, or "Hand back to Arete" here, goes back.
 */
function AreteSection() {
  const engine = useAreteEngine();
  const { config } = useData();
  const movedIn = engine.movedIn === "in";
  // Set where Praxis starts (PRAXIS_COMBINED, development and the checks): nothing here moves it.
  const fixed = !!engine.fromEnv;
  const [want, setWant] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: qk.config });
    await queryClient.invalidateQueries({ queryKey: ENGINE_KEY });
  };
  const set = async (on: boolean) => {
    setWant(on);
    await updateConfig((c) => ({ ...c, combined: on ? "look" : "off" }));
    await queryClient.invalidateQueries({ queryKey: ENGINE_KEY });
  };
  const moveIn = async () => {
    setBusy(true);
    setNote("");
    try {
      // One step every 3 seconds: Arete looks for Praxis's ask every half minute, so this takes up to a minute.
      for (let i = 0; i < 40; i++) {
        const r = await moveArete();
        if (r.state === "problem") { setNote(r.message); return; }
        if (r.state !== "waiting") {
          toast(r.copied === false ? "Arete's side starts fresh in Praxis" : "Arete has moved into Praxis");
          await refresh();
          return;
        }
        setNote("Asked Arete to step aside. It looks every half minute…");
        await new Promise((ok) => setTimeout(ok, 3000));
      }
      setNote("Arete hasn't stepped aside yet. If it's updating, try again in a minute.");
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const handBack = async () => {
    setBusy(true);
    try { await moveArete("back"); toast("Arete makes its own changes again"); await refresh(); }
    catch (e) { setNote((e as Error).message); }
    finally { setBusy(false); }
  };
  if (!fixed && movedIn) {
    return (
      <div className="conn" id="arete-in-praxis">
        <h3>Arete in Praxis</h3>
        <p className="dialog-sub" id="arete-moved-in">Arete lives in Praxis now. Praxis syncs Hevy, Concept2, Garmin and Withings and looks after your habit tasks in Todoist; the Arete on this computer has stepped aside and only shows what it had. Arete hands its keys over by itself (Arete 0.35 or later, within a minute of starting); paste any it didn't have once in Progress, under Connections.</p>
        <button type="button" className="ghost-btn" id="arete-hand-back" disabled={busy} onClick={() => void handBack()}>Hand back to Arete</button>
        <p className="dialog-note">Arete then makes its own changes again and Praxis only looks. What you logged in Praxis meanwhile stays in Praxis. You can move in again any time.</p>
        {note && <p className="dialog-note warn">{note}</p>}
      </div>
    );
  }
  const looking = want ?? engine.mode !== "off";
  return (
    <div className="conn" id="arete-in-praxis">
      <h3>Arete in Praxis</h3>
      <p className="dialog-sub">Praxis and Arete are becoming one app. Until then you can look at Arete's side here: Progress shows your habits, training, sleep, body, food and reading with every chart Arete has, next to Praxis's own numbers.</p>
      {engine.movedIn === "taken-back" && <p className="dialog-note warn" id="arete-taken-back">You chose Use Arete again in Arete, so Arete makes its own changes again and Praxis only looks. Move in again to hand them to Praxis.</p>}
      <label className="switch-row">
        <input type="checkbox" id="arete-look" checked={looking} disabled={fixed || config?.combined === "on"} onChange={(e) => void set(e.target.checked)} />
        <span>Show Arete's screens in Progress (look-only)</span>
      </label>
      <p className="dialog-note">{engine.mode === "on"
        ? "Arete's engine is fully on in this copy of Praxis (for development)."
        : "Look-only reads a fresh copy of the Arete on this computer each time Praxis starts and whenever Arete saves. Nothing is changed from here and your keys aren't copied: keep logging, ticking and connecting in Arete for now. Turn it off and Progress is the Numbers panel again."}</p>
      {engine.mode === "look" && engine.engine && !engine.engine.found && <p className="dialog-note warn" id="arete-look-missing">Arete's data wasn't found on this computer, so its screens are empty.</p>}
      {!fixed && looking && (
        <div id="arete-move">
          <h4>Move Arete into Praxis</h4>
          <p className="dialog-note">Praxis copies Arete's data (never its keys) and from then on syncs and looks after your habit tasks itself, while Arete steps aside. Arete needs to be 0.34 or later. Nothing in Arete is deleted, and "Use Arete again" in Arete takes it back.</p>
          <button type="button" className="primary" id="arete-move-in" disabled={busy} onClick={() => void moveIn()}>{busy ? "Moving in…" : "Move in"}</button>
          {note && <p className="dialog-note" id="arete-move-note">{note}</p>}
        </div>
      )}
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
      </div>
    </div>
  );
}
