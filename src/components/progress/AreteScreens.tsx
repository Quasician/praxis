// Arete's own screens inside Progress (the combined app). Loaded only when the combined switch is look-only or on, so
// with it off none of this (nor the charts library) is even fetched. Each screen is Arete's real page, unchanged: its
// calls reach Arete's engine through `window.arete` (./areteWindow, which must load first), its styles are scoped to
// .arete-scope (vite.config.ts), and it has a query cache of its own so its keys can't meet Praxis's.
import "./areteWindow";
import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { areteSynced } from "./areteWindow";
import { HabitsPage } from "../../../arete/src/renderer/src/pages/HabitsPage";
import { TrainingPage } from "../../../arete/src/renderer/src/pages/TrainingPage";
import { SleepPage } from "../../../arete/src/renderer/src/pages/SleepPage";
import { BodyPage } from "../../../arete/src/renderer/src/pages/WeightPage";
import { FoodPage } from "../../../arete/src/renderer/src/pages/FoodPage";
import { ReadingPage } from "../../../arete/src/renderer/src/pages/ReadingPage";
import { FitnessCard, KeysCard } from "../../../arete/src/renderer/src/pages/SettingsPage";
import { errorText, useSettings, useSyncRefresh } from "../../../arete/src/renderer/src/api";
import { useTheme, type ThemeName } from "../../../arete/src/renderer/src/theme";
import { useUi, type Page } from "../../../arete/src/renderer/src/store";
import "../../../arete/src/renderer/src/styles.css";
import type { Phase } from "../../canvas/backdrop";
import type { ProgressSection } from "../../domain/progressSections";

const areteQueries = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 } } });

/** Praxis's sky and Arete's lighting have the same five times of day; only golden hour is spelled differently. */
const THEME: Record<Phase, ThemeName> = { night: "night", dawn: "dawn", day: "day", gold: "golden", dusk: "dusk" };

/** The Arete sections of Progress, and the page of Arete's each one is. */
export type AreteSection = Exclude<ProgressSection, "planning">;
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
}

export default function AreteScreens(props: Props) {
  return (
    <QueryClientProvider client={areteQueries}>
      <Screens {...props} />
    </QueryClientProvider>
  );
}

function Screens({ section, phase, changes, onGo }: Props) {
  const theme = THEME[phase];
  useEffect(() => { useTheme.getState().set(theme); }, [theme]);
  useSyncRefresh();
  useEffect(() => { areteSynced(); }, [changes]);
  // Arete's screens move between themselves through its own store; here that moves Progress to the matching section.
  useEffect(() => { if (useUi.getState().page !== PAGE[section]) useUi.getState().setPage(PAGE[section]); }, [section]);
  useEffect(() => useUi.subscribe((s) => { const to = SECTION_OF[s.page]; if (to && to !== section) onGo(to); }), [section, onGo]);
  return (
    <div className="arete-scope pv-arete" data-arete-theme={theme} id={`pv-arete-${section}`}>
      {section === "habits" && <HabitsPage />}
      {section === "training" && <TrainingPage />}
      {section === "sleep" && <SleepPage />}
      {section === "body" && <BodyPage />}
      {section === "food" && <FoodPage />}
      {section === "reading" && <ReadingPage />}
      {section === "connections" && <Connections />}
    </div>
  );
}

/** Arete's keys and sign-ins (Hevy, Concept2, Garmin, Withings, Claude; Todoist's comes from Praxis), and its units. */
function Connections() {
  const settings = useSettings();
  if (!settings.data) return <div className="page">{settings.error ? errorText(settings.error) : null}</div>;
  return (
    <div className="page">
      <div className="two-col">
        <div className="col"><KeysCard settings={settings.data} /></div>
        <div className="col"><FitnessCard settings={settings.data} /></div>
      </div>
    </div>
  );
}
