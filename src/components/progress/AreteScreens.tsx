// Arete's own screens inside Progress (the combined app). Loaded only when the combined switch is look-only or on, so
// with it off none of this (nor the charts library) is even fetched. Each screen is Arete's real page, unchanged: its
// calls reach Arete's engine through `window.arete` (./areteWindow, which must load first), its styles are scoped to
// .arete-scope (vite.config.ts), and it has a query cache of its own so its keys can't meet Praxis's.
import "./areteWindow";
import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { areteSynced } from "./areteWindow";
import { HabitsPage } from "../../../arete/src/renderer/src/pages/HabitsPage";
import { TrainingPage } from "../../../arete/src/renderer/src/pages/TrainingPage";
import { FoodPage } from "../../../arete/src/renderer/src/pages/FoodPage";
import { FitnessCard, KeysCard } from "../../../arete/src/renderer/src/pages/SettingsPage";
import { api, errorText, useSettings, useSyncRefresh } from "../../../arete/src/renderer/src/api";
import { timeAgo } from "../../../arete/src/renderer/src/format";
import { SOURCE_NAMES, type PublicSettings, type SyncSource } from "../../../arete/src/shared/types";
import { useTheme, type ThemeName } from "../../../arete/src/renderer/src/theme";
import { useUi, type Page } from "../../../arete/src/renderer/src/store";
import "../../../arete/src/renderer/src/styles.css";
import { SleepSection } from "./sections/SleepSection";
import { BodySection } from "./sections/BodySection";
import { ReadingSection } from "./sections/ReadingSection";
import type { Phase } from "../../canvas/backdrop";
import type { ProgressSection } from "../../domain/progressSections";

const areteQueries = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 } } });

/** Praxis's sky and Arete's lighting have the same five times of day; only golden hour is spelled differently. */
const THEME: Record<Phase, ThemeName> = { night: "night", dawn: "dawn", day: "day", gold: "golden", dusk: "dusk" };

/** The Arete sections of Progress, and the page of Arete's each one is. */
export type AreteSection = Exclude<ProgressSection, "planning" | "overview">;
const PAGE: Record<AreteSection, Page> = {
  habits: "habits", training: "training", sleep: "sleep", body: "body", food: "food", reading: "reading", connections: "settings",
};
const SECTION_OF: Partial<Record<Page, AreteSection>> = {
  habits: "habits", training: "training", sleep: "sleep", body: "body", food: "food", reading: "reading", settings: "connections",
};

interface Props {
  section: AreteSection;
  phase: Phase;
  /** The engine's change counter: when it moves, every screen reads again. */
  changes: number;
  /** A link inside an Arete screen to another one ("Open Settings", "See Training"). */
  onGo: (section: AreteSection) => void;
  /** Moved in (the switch "on"): Praxis runs Arete's syncs, so Connections offers Sync now. Look-only can't. */
  canSync?: boolean;
}

export default function AreteScreens(props: Props) {
  return (
    <QueryClientProvider client={areteQueries}>
      <Screens {...props} />
    </QueryClientProvider>
  );
}

function Screens({ section, phase, changes, onGo, canSync = false }: Props) {
  const theme = THEME[phase];
  useEffect(() => { useTheme.getState().set(theme); }, [theme]);
  useSyncRefresh();
  useEffect(() => { areteSynced(); }, [changes]);
  // Arete's screens move between themselves through its own store; here that moves Progress to the matching section.
  useEffect(() => { if (useUi.getState().page !== PAGE[section]) useUi.getState().setPage(PAGE[section]); }, [section]);
  useEffect(() => useUi.subscribe((s) => { const to = SECTION_OF[s.page]; if (to && to !== section) onGo(to); }), [section, onGo]);
  // Sections redone in Praxis's own look (6.8) draw outside Arete's styles; they still use its data and its charts.
  if (section === "sleep" || section === "body" || section === "reading") {
    return (
      <div className="pvs-host" data-arete-theme={theme} id={`pv-arete-${section}`}>
        {section === "sleep" && <SleepSection onConnections={() => onGo("connections")} />}
        {section === "body" && <BodySection onFood={() => onGo("food")} />}
        {section === "reading" && <ReadingSection theme={theme} onHabits={() => onGo("habits")} />}
      </div>
    );
  }
  return (
    <div className="arete-scope pv-arete" data-arete-theme={theme} id={`pv-arete-${section}`}>
      {section === "habits" && <HabitsPage />}
      {section === "training" && <TrainingPage />}
      {section === "food" && <FoodPage />}
      {section === "connections" && <Connections canSync={canSync} />}
    </div>
  );
}

/** Arete's keys and sign-ins (Hevy, Concept2, Garmin, Withings, Claude; Todoist's comes from Praxis), and its units. */
function Connections({ canSync }: { canSync: boolean }) {
  const settings = useSettings();
  if (!settings.data) return <div className="page">{settings.error ? errorText(settings.error) : null}</div>;
  return (
    <div className="page">
      {canSync && <SyncCard settings={settings.data} />}
      <div className="two-col">
        <div className="col"><KeysCard settings={settings.data} /></div>
        <div className="col"><FitnessCard settings={settings.data} /></div>
      </div>
    </div>
  );
}

/** Moved in, Praxis runs Arete's syncs every hour on its own; Sync now runs them all at once, and each says how it went. */
function SyncCard({ settings }: { settings: PublicSettings }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lines = Object.entries(settings.lastSync).filter((e): e is [SyncSource, NonNullable<typeof e[1]>] => !!e[1]);
  async function sync() {
    setBusy(true);
    setError(null);
    try {
      await api.syncNow();
      await qc.invalidateQueries();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card pv-sync" id="pv-sync">
      <div className="pv-sync-head">
        <h2>Syncing</h2>
        <button type="button" className="button small" id="pv-sync-now" onClick={() => void sync()} disabled={busy}>
          {busy ? "Syncing…" : "Sync now"}
        </button>
      </div>
      <p className="muted">Praxis syncs these every hour on its own.</p>
      <div className="pv-sync-lines">
        {lines.map(([source, st]) => (
          <span key={source} className={st.ok ? "sync-line" : "sync-line bad"} title={st.ok ? undefined : st.message}>
            {SOURCE_NAMES[source] ?? source}: {st.ok ? timeAgo(st.at) : "needs attention"}
          </span>
        ))}
        {!lines.length && <span className="sync-line">Nothing has synced yet.</span>}
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
