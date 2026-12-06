// The combined app's Progress: its own zoom of the canvas, like Day, Week and Sky. A glass list of sections on the left,
// each with a line on where it stands, and the section on the right. It opens on the overview (./Overview: every section
// as a tile with its chart); Planning is Praxis's own numbers, the rest are Arete's screens (./AreteScreens, loaded only here). With the switch off, Progress stays the
// Numbers panel it has always been (ProgressView in a drawer).
import { lazy, Suspense, useCallback, useState } from "react";
import { PROGRESS_SECTIONS, SECTION_NAMES, SECTION_SOURCES, SERVICE_NAMES, sectionLines, serviceState, type ProgressSection, type ServiceId } from "../../domain/progressSections";
import type { AreteToday } from "../../domain/arete";
import { ymd } from "../../lib/dates";
import { useArete } from "../../data/arete";
import type { AreteEngineState } from "../../data/areteEngine";
import type { Phase } from "../../canvas/backdrop";
import { ProgressView } from "../ProgressView";
import { Overview } from "./Overview";
import type { AreteSection } from "./AreteScreens";
import { useUi } from "../../state/ui";

const AreteScreens = lazy(() => import("./AreteScreens"));
const SERVICES = Object.keys(SERVICE_NAMES) as ServiceId[];

/** A section asked for from elsewhere (a goal in the Sky), taken once by the next Progress that opens. */
let wanted: ProgressSection | null = null;
/** Opens Progress at a section (a goal in the Sky opens where it is kept). */
export function openProgressAt(section: ProgressSection) {
  wanted = section;
  useUi.getState().setView("progress");
}

/** Todoist is Praxis's own connection: fine whenever Arete's last Todoist sync was, Praxis talks to it directly. */
const stateOf = (sync: AreteToday["sync"] | undefined, id: ServiceId) => (id === "todoist" && serviceState(sync, id) === "none" ? "ok" : serviceState(sync, id));

export function ProgressZoom({ phase, engine }: { phase: Phase; engine: AreteEngineState }) {
  // Progress always opens on the overview: everything at a glance first, a section when you pick one.
  const [section, setSectionState] = useState<ProgressSection>(() => { const w = wanted ?? "overview"; wanted = null; return w; });
  const setSection = useCallback((s: ProgressSection) => { setSectionState(s); document.getElementById("pv-main")?.scrollTo({ top: 0 }); }, []);
  const q = useArete();
  const arete = q.data?.arete ?? null;
  const lines = sectionLines(arete, q.data?.training ?? null, ymd(new Date()));
  const sync = arete?.sync;
  const failing = SERVICES.filter((id) => stateOf(sync, id) === "failed");

  return (
    <>
      <aside className="cv-left pv-side" aria-label="Progress sections">
        <nav className="cv-panel pv-nav" id="pv-sections">
          <h3 className="pv-nav-title">Progress</h3>
          {PROGRESS_SECTIONS.filter((x) => x !== "connections").map((x) => (
            <button type="button" key={x} data-section={x} className={`pv-nav-item ${section === x ? "active" : ""}`} onClick={() => setSection(x)}>
              <b>{SECTION_NAMES[x]}</b>{(lines[x] ?? (x === "overview" ? "Everything at a glance" : null)) ? <span>{lines[x] ?? "Everything at a glance"}</span> : null}
            </button>
          ))}
          <button type="button" data-section="connections" id="pv-connections" className={`pv-nav-item pv-nav-conn ${section === "connections" ? "active" : ""}`} onClick={() => setSection("connections")}>
            <b>Connections</b>
            {/* Status only when it is news: a line here when a sync failed, nothing while they all work. */}
            {failing.length > 0 && <span className="pva-failing">{failing.map((id) => `${SERVICE_NAMES[id]} sync failed`).join(" · ")}</span>}
          </button>
        </nav>
      </aside>
      <main id="pv-main" className="cv-panel pv-main" data-section={section}>
        {/* A section names a service only when its last sync failed. One that isn't connected is offered where its
            numbers would be (the section's own empty state) and in Connections, not as a chip on every section. */}
        {SECTION_SOURCES[section].some((id) => failing.includes(id)) && (
          <div className="pva-sources" aria-label="Syncs that failed">
            {SECTION_SOURCES[section].filter((id) => failing.includes(id)).map((id) => (
              <button type="button" key={id} className="pva-src warn" onClick={() => setSection("connections")} title="Open Connections">
                <i />{SERVICE_NAMES[id]}<span>last sync failed</span>
              </button>
            ))}
          </div>
        )}
        {section === "overview"
          ? <Overview onOpen={setSection} changes={engine.changes} engineOn={engine.mode === "on"} />
          : section === "planning"
          ? <ProgressView heading="Planning" />
          : (
            <Suspense fallback={<p className="pv-loading">Opening {SECTION_NAMES[section]}…</p>}>
              <AreteScreens section={section as AreteSection} phase={phase} changes={engine.changes} onGo={setSection} canSync={engine.mode === "on"} />
            </Suspense>
          )}
      </main>
    </>
  );
}
