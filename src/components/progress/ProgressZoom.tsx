// The combined app's Progress (look-only or on): its own zoom of the canvas, like Day, Week and Sky. A glass list of
// sections on the left, each with a line on where it stands, and the section on the right: Planning is Praxis's own
// numbers, the rest are Arete's screens (./AreteScreens, loaded only here). With the switch off, Progress stays the
// Numbers panel it has always been (ProgressView in a drawer).
import { lazy, Suspense, useCallback, useState } from "react";
import { PROGRESS_SECTIONS, SECTION_NAMES, SECTION_SOURCES, SERVICE_NAMES, sectionLines, serviceState, type ProgressSection, type ServiceId } from "../../domain/progressSections";
import type { AreteToday } from "../../domain/arete";
import { ymd } from "../../lib/dates";
import { useArete } from "../../data/arete";
import type { AreteEngineState } from "../../data/areteEngine";
import type { Phase } from "../../canvas/backdrop";
import { ProgressView } from "../ProgressView";
import type { AreteSection } from "./AreteScreens";

const AreteScreens = lazy(() => import("./AreteScreens"));
const SECTION_KEY = "praxis.progress.section";
const SERVICES = Object.keys(SERVICE_NAMES) as ServiceId[];
const readSection = (): ProgressSection => {
  try { const s = localStorage.getItem(SECTION_KEY); return (PROGRESS_SECTIONS as readonly string[]).includes(s ?? "") ? s as ProgressSection : "planning"; }
  catch { return "planning"; }
};

/** Todoist is Praxis's own connection: fine whenever Arete's last Todoist sync was, Praxis talks to it directly. */
const stateOf = (sync: AreteToday["sync"] | undefined, id: ServiceId) => (id === "todoist" && serviceState(sync, id) === "none" ? "ok" : serviceState(sync, id));
const DOT = { ok: "", failed: "warn", none: "off" } as const;
const SAYS = { ok: "syncing", failed: "last sync failed", none: "not connected here" } as const;

export function ProgressZoom({ phase, engine }: { phase: Phase; engine: AreteEngineState }) {
  const [section, setSectionState] = useState<ProgressSection>(readSection);
  const setSection = useCallback((s: ProgressSection) => { setSectionState(s); try { localStorage.setItem(SECTION_KEY, s); } catch { /* ignore */ } }, []);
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
              <b>{SECTION_NAMES[x]}</b>{lines[x] ? <span>{lines[x]}</span> : null}
            </button>
          ))}
          <button type="button" data-section="connections" id="pv-connections" className={`pv-nav-item pv-nav-conn ${section === "connections" ? "active" : ""}`} onClick={() => setSection("connections")}>
            <b>Connections</b>
            <span className="pva-dotrow">{SERVICES.map((id) => <i key={id} className={DOT[stateOf(sync, id)]} title={`${SERVICE_NAMES[id]}: ${SAYS[stateOf(sync, id)]}`} />)}</span>
            <span>{failing.length ? failing.map((id) => `${SERVICE_NAMES[id]} sync failed`).join(" · ") : lines.connections ?? "Keys and sign-ins"}</span>
          </button>
          {engine.mode === "look" && (
            <p className="pv-look" id="pv-look">
              {engine.engine && !engine.engine.found
                ? "Look-only: Arete's data wasn't found on this computer."
                : "Look-only: a fresh copy of Arete's data. Make changes in Arete for now."}
            </p>
          )}
        </nav>
      </aside>
      <main id="pv-main" className="cv-panel pv-main" data-section={section}>
        {SECTION_SOURCES[section].length > 0 && (
          <div className="pva-sources" aria-label="Where this comes from">
            {SECTION_SOURCES[section].map((id) => {
              const st = stateOf(sync, id);
              return (
                <button type="button" key={id} className={`pva-src ${DOT[st]}`} onClick={() => setSection("connections")} title="Connections">
                  <i />{SERVICE_NAMES[id]}{st === "ok" ? null : <span>{SAYS[st]}</span>}
                </button>
              );
            })}
          </div>
        )}
        {section === "planning"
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
