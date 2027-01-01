// The atlas: a zoom of its own, like Day, Week, Sky and Progress. One island, a region for every hobby, a place for
// every small skill, and mist over whatever isn't proven yet. The panel on the left says where you are and what to do
// next; the picture on the right is the island (src/island), a hobby's hill, or a place's wall.
// In this zoom the island is the one loud thing, and it is information: it is drawn from your proof, the season and the hour.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { addProof, allPlaces, findFor, hobbyCount, hobbyOf, levelCount, levelName, openGate, placeOf, removeProof, seasonOf, setGoal, setStart, setTonight, stats, suggest,
  timeOfDay, toggleFocus, yearProofs, type AtlasLook, type Hobby, type Place, type PlaceState, type Redrawn, type Unlock } from "../../domain/atlas";
import { MEASURED_PLACES } from "../../domain/atlasMeasures";
import { canRedraw, changesOf } from "../../domain/atlasRedraw";
import { addPlaceToToday, askChart, atNow, changeAtlas, keepChart, previewChart, startChartOver, takeMeasuredProof, useAtlas } from "../../data/atlas";
import { useData } from "../../data/useData";
import type { AreteEngineState } from "../../data/areteEngine";
import { ymd } from "../../lib/dates";
import { toast, useUi } from "../../state/ui";
import { setSeed } from "../../island/geom";
import { renderAtlas } from "../../island/atlas";
import { renderHobby } from "../../island/hobby";
import { dayWords, renderGate, renderWall } from "../../island/wall";
import { renderPoster } from "../../island/poster";
import { terrainURL } from "../../island/terrain";
import { glyph } from "../../island/finds";
import { LINE_COLS, lookOf } from "../../island/look";
import { Icon } from "../Icon";
import { useNow } from "../useNow";

type Route = { view: "island" } | { view: "hobby"; hobby: string } | { view: "place"; place: string } | { view: "gate"; hobby: string } | { view: "poster" };
interface Card { title: string; items: Unlock[] }
/** What the island shows once after a change: mist that lifts, and things that appear. */
interface Fresh { mist: Record<string, "thick" | "thin">; spans: string[]; gate: string | null; islet: boolean; replay: string[] | null }
const CALM: Fresh = { mist: {}, spans: [], gate: null, islet: false, replay: null };

const STATE_WORDS: Record<PlaceState, string> = { proven: "Proven", fading: "Mist creeping back", tonight: "Today’s place", next: "Next up", planned: "Under the mist", uncharted: "Not charted yet" };
const ASK = { made: "What did you make?", played: "What did you play?", measured: "What was the number?" } as const;
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The patches whose mist changed between two looks at the map. */
function freshMist(before: AtlasLook, after: AtlasLook): Fresh["mist"] {
  const out: Fresh["mist"] = {};
  for (const p of allPlaces(after.chart)) {
    const was = before.state(p.id), now = after.state(p.id);
    if (was === now) continue;
    const wasThick = was === "planned" || was === "uncharted";
    if (now === "proven" || now === "next" || now === "tonight") out[p.id] = wasThick ? "thick" : "thin";
  }
  return out;
}

export function AtlasZoom({ engine }: { engine: AreteEngineState }) {
  const now = useNow();
  const today = ymd(now), season = seasonOf(now.getMonth()), time = timeOfDay(now.getHours());
  const look = useAtlas(today);
  const { atlas, chart } = look;
  const [route, setRoute] = useState<Route>({ view: "island" });
  /** Claude's places for a hobby, being looked over: nothing is kept until they are. */
  const [draft, setDraft] = useState<{ hobby: string; places: Redrawn } | null>(null);
  const [peek, setPeek] = useState(false);
  const [card, setCard] = useState<Card | null>(null);
  const [fresh, setFresh] = useState<Fresh>(CALM);
  const lookRef = useRef(look);
  lookRef.current = look;
  // A finished task that was today's place opens the atlas at that place.
  const at = useUi((s) => s.atlasAt), openAtlasAt = useUi((s) => s.openAtlasAt);
  useEffect(() => {
    if (!at) return;
    if (placeOf(chart, at)) { setDraft(null); setRoute({ view: "place", place: at }); }
    openAtlasAt(null);
  }, [at, chart, openAtlasAt]);

  const go = useCallback((next: Route) => {
    setDraft(null);
    // What has been shown once is calm the next time.
    setRoute((cur) => { if (cur.view === "island" && next.view !== "island") setFresh(CALM); return next; });
  }, []);

  /** Makes one change, then says what it uncovered. */
  const change = useCallback(async (title: string, fn: Parameters<typeof changeAtlas>[0]) => {
    const before = lookRef.current;
    const got = await changeAtlas(fn, today);
    // The settings have changed by now; read the map again on the next frame for what lifted.
    requestAnimationFrame(() => {
      const after = lookRef.current;
      setFresh({ mist: freshMist(before, after), spans: after.chart.spans.filter((s) => !before.spanBuilt(s) && after.spanBuilt(s)).map((s) => s.label),
        gate: after.chart.hobbies.find((h) => after.open(h) > before.open(h))?.id ?? null, islet: got.some((u) => u.kind === "rare"), replay: null });
    });
    if (got.length) setCard({ title, items: got });
    return got;
  }, [today]);

  // Proof from your workouts comes in by itself: when the atlas opens, and whenever new numbers arrive.
  const engineOn = engine.mode !== "off", changes = engine.changes, grown = atlas.seed;
  useEffect(() => {
    if (!engineOn) return;
    const before = lookRef.current;
    takeMeasuredProof(today).then((got) => {
      if (!got.length) return;
      requestAnimationFrame(() => setFresh({ ...CALM, mist: freshMist(before, lookRef.current) }));
      setCard({ title: "From your workouts", items: got });
    }).catch(() => undefined);   // no workouts to read yet: nothing to say
  }, [engineOn, changes, today, grown]);

  // ---------- the picture
  const picture = useMemo(() => {
    setSeed(atlas.seed);
    if (route.view === "hobby" && draft?.hobby === route.hobby) {
      // Looking over Claude's places: the hill as it would stand, with every name in view.
      const would = previewChart(look, draft.hobby, draft.places), h = hobbyOf(would.chart, draft.hobby);
      if (h) return renderHobby(would, h, { peek: true, all: true });
    }
    if (route.view === "hobby") { const h = hobbyOf(chart, route.hobby); if (h) return renderHobby(look, h, { peek }); }
    if (route.view === "place") { const p = placeOf(chart, route.place); if (p) return renderWall(look, p, findFor(atlas.seed, p)); }
    if (route.view === "gate") { const h = hobbyOf(chart, route.hobby); if (h) { const g = look.gate(h); return renderGate(h, g ? (g.reach ? "reach" : "far") : "none"); } }
    if (route.view === "poster") {
      const d = new Date();
      return renderPoster({
        atlas: renderAtlas({ look, time: "day", peek: false, fresh: {}, freshSpans: [], freshGate: null, freshIslet: false, replay: null, poster: true }),
        terrain: terrainURL(atlas.seed, season), stats: stats(look), seed: atlas.seed, season,
        date: `${d.getDate()} ${MONTH_NAMES[d.getMonth()] ?? ""} ${d.getFullYear()}`, year: d.getFullYear(), yearEnd: d.getMonth() === 11 && d.getDate() === 31,
        hobbies: chart.hobbies.map((h) => ({ name: h.name, col: lookOf(h.id).col, ...hobbyCount(look, h) })),
      });
    }
    return renderAtlas({ look, time, peek, fresh: fresh.mist, freshSpans: fresh.spans, freshGate: fresh.gate, freshIslet: fresh.islet, replay: fresh.replay });
  }, [look, chart, route, draft, peek, fresh, time, season, atlas.seed]);
  const island = route.view === "island" || !picture;

  // ---------- clicks, keys and the tip that follows the pointer
  const stage = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const open = (target: string) => {
    setTip(null);
    if (target === "island") go({ view: "island" });
    else if (hobbyOf(chart, target)) go({ view: "hobby", hobby: target });
    else if (target.endsWith("-gate") && hobbyOf(chart, target.slice(0, -5))) go({ view: "gate", hobby: target.slice(0, -5) });
    else if (placeOf(chart, target)) go({ view: "place", place: target });
  };
  const target = (e: { target: EventTarget }) => (e.target instanceof Element ? e.target.closest("[data-go]")?.getAttribute("data-go") ?? null : null);
  const onClick = (e: MouseEvent) => { const t = target(e); if (t) open(t); };
  const onKey = (e: KeyboardEvent) => { if (e.key !== "Enter" && e.key !== " ") return; const t = target(e); if (t) { e.preventDefault(); open(t); } };
  const onMove = (e: MouseEvent) => {
    const text = e.target instanceof Element ? e.target.closest("[data-tip]")?.getAttribute("data-tip") : null, box = stage.current?.getBoundingClientRect();
    setTip(text && box ? { text, x: e.clientX - box.left, y: e.clientY - box.top } : null);
  };

  return (
    <>
      <aside className="cv-left atl-side" aria-label="Atlas">
        <div className="cv-panel atl-panel" id="atl-panel">
          {route.view === "hobby" && hobbyOf(chart, route.hobby) ? <HobbyPanel key={route.hobby} look={look} h={hobbyOf(chart, route.hobby) as Hobby} go={go} draft={draft?.hobby === route.hobby ? draft.places : null} setDraft={(places) => setDraft(places ? { hobby: route.hobby, places } : null)} />
            : route.view === "place" && placeOf(chart, route.place) ? <PlacePanel look={look} place={placeOf(chart, route.place) as Place} go={go} change={change} />
            : route.view === "gate" && hobbyOf(chart, route.hobby) ? <GatePanel look={look} h={hobbyOf(chart, route.hobby) as Hobby} go={go} change={change} />
            : route.view === "poster" ? <PosterPanel look={look} go={go} onReplay={() => { setFresh({ ...CALM, replay: yearProofs(atlas, now.getFullYear()).map((p) => p.place).filter((id, i, all) => all.indexOf(id) === i) }); setRoute({ view: "island" }); }} />
            : <IslandPanel look={look} go={go} peek={peek} setPeek={setPeek} season={season} time={time} />}
        </div>
      </aside>
      <main className="atl-main" id="atl-main">
        <div className="atl-stage" ref={stage} data-view={route.view} onClick={onClick} onKeyDown={onKey} onMouseMove={onMove} onMouseLeave={() => setTip(null)}>
          {island && <img className="atl-land" alt="" src={terrainURL(atlas.seed, season)} />}
          {/* The drawings are built as SVG markup (src/island); every word in them from the chart or from you is escaped there. */}
          <div className="atl-art" dangerouslySetInnerHTML={{ __html: picture }} />
          {tip && <div className="atl-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
          {card && (
            <div className="atl-card-layer">
              <div className="atl-card" role="dialog" aria-label="What this uncovered" id="atl-card">
                <h2>{card.title}</h2>
                <ul>
                  {card.items.map((u, i) => (
                    <li key={i} style={{ animationDelay: `${0.25 + i * 0.16}s` }}>
                      {u.find && <svg className="atl-find" viewBox="-14 -18 28 32" aria-hidden="true" dangerouslySetInnerHTML={{ __html: glyph(u.find, 0, 0, 1) }} />}
                      <span><b>{u.title}</b><small>{u.text}</small></span>
                    </li>
                  ))}
                </ul>
                <div className="atl-row">
                  <button type="button" className="primary" id="atl-see" onClick={() => { setCard(null); setRoute({ view: "island" }); }}>See it on the island</button>
                  <button type="button" className="ghost-btn" id="atl-card-close" onClick={() => setCard(null)}>Close</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </>
  );
}

// ---------- the panels
type Go = (r: Route) => void;
type Change = (title: string, fn: Parameters<typeof changeAtlas>[0]) => Promise<Unlock[]>;
const where = (p: Place) => `${p.hobby.name} · ${p.hobby.lines[p.line]?.name ?? ""} · ${levelName(p.hobby, p.level)}`;

function Back({ to, label, go }: { to: Route; label: string; go: Go }) {
  return <button type="button" className="link-btn atl-back" onClick={() => go(to)}><Icon name="arrow-left" size={14} />{label}</button>;
}

/** Your own places for a hobby: say where you are, look over what Claude drew, keep it or not. */
function ChartForm({ look, h, draft, setDraft, close }: { look: AtlasLook; h: Hobby; draft: Redrawn | null; setDraft: (r: Redrawn | null) => void; close: () => void }) {
  const [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const redrawn = !!look.atlas.charts[h.id];
  const ask = () => {
    setBusy(true); setError("");
    askChart(look, h, about).then(setDraft).catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn’t reach Claude.")).finally(() => setBusy(false));
  };
  const keep = () => {
    if (!draft) return;
    setBusy(true);
    keepChart(h.id, draft).then(() => { toast(`${h.name} has your own places now.`); close(); }).catch(() => { setBusy(false); toast("Couldn’t save that."); });
  };
  const startOver = () => { startChartOver(h.id).then(() => { toast(`${h.name} is back on its starting places.`); close(); }).catch(() => toast("Couldn’t save that.")); };
  const head = (
    <>
      <button type="button" className="link-btn atl-back" onClick={close}><Icon name="arrow-left" size={14} />{h.name}</button>
      <h2 className="atl-title">Your own places</h2>
    </>
  );
  if (draft) {
    const changes = changesOf(h, draft), places = changes.filter((c) => c.what === "place").length;
    return (
      <>
        {head}
        <section id="atl-draft">
          <p>{places === 1 ? "1 place has a new name" : `${places} places have new names`}, in bold here. The hill shows them all.</p>
          {draft.lines.map((l, li) => (
            <div key={li} className="atl-draft-line">
              <div className="atl-line"><i style={{ background: LINE_COLS[li % LINE_COLS.length] }} /><b>{l.name}</b></div>
              <ol>{l.places.map((name, lv) => <li key={lv} className={name === h.lines[li]?.places[lv] ? undefined : "new"}>{name}</li>)}</ol>
            </div>
          ))}
          {draft.gatePiece !== h.gatePiece && <p>Each gate would open for: {draft.gatePiece}</p>}
        </section>
        <section className="atl-foot">
          <div className="atl-row">
            <button type="button" className="primary" id="atl-chart-keep" disabled={busy} onClick={keep}>Keep these places</button>
            <button type="button" className="ghost-btn" id="atl-chart-again" disabled={busy} onClick={() => setDraft(null)}>Ask again</button>
          </div>
        </section>
      </>
    );
  }
  return (
    <>
      {head}
      <section>
        <label className="atl-field" htmlFor="atl-about">Where are you with it, and what do you want to get good at?</label>
        <textarea id="atl-about" rows={9} maxLength={6000} value={about} placeholder="A course outline can be pasted here." onChange={(e) => setAbout(e.target.value)} />
        <div className="atl-row">
          <button type="button" className="primary atl-back" id="atl-chart-ask" disabled={busy || !about.trim()} onClick={ask}><Icon name="sparkles" size={14} />{busy ? "Claude is drawing…" : "Draw my places"}</button>
        </div>
        {error && <p className="atl-error" role="alert">{error}</p>}
        <p className="atl-fine">Places that are yours keep their names, and nothing changes until you keep it.</p>
      </section>
      {redrawn && (
        <section className="atl-foot">
          <button type="button" className="link-btn atl-start" id="atl-chart-reset" onClick={startOver}>Back to the starting places</button>
        </section>
      )}
    </>
  );
}

function PlaceRow({ p, sub, go }: { p: Place; sub: string; go: Go }) {
  return (
    <button type="button" className="atl-place-row" data-place={p.id} onClick={() => go({ view: "place", place: p.id })}>
      <i style={{ background: lookOf(p.hobby.id).col }} /><span><b>{p.name}</b><small>{sub}</small></span>
    </button>
  );
}

function IslandPanel({ look, go, peek, setPeek, season, time }: { look: AtlasLook; go: Go; peek: boolean; setPeek: (v: boolean) => void; season: string; time: string }) {
  const { atlas, chart } = look, s = stats(look), next = suggest(look);
  // Gates in reach: the ones in the hobbies in focus, else the first couple, so the list stays short.
  const reach = chart.hobbies.filter((h) => look.gate(h)?.reach), focused = reach.filter((h) => atlas.focus.includes(h.id));
  const gates = focused.length ? focused : reach.slice(0, 2);
  const fading = allPlaces(chart).filter((p) => look.state(p.id) === "fading");
  const recent = [...atlas.proofs].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);
  const nums: [number, number | null, string][] = [[s.places, s.total, "places uncovered"], [s.finds, s.findsTotal, "hidden finds"], [s.spans, s.spansTotal, "crossings"], [s.lookouts, null, "lookouts"], [s.gates, null, "gates opened"], [s.wonders, chart.hobbies.length, "wonders"]];
  return (
    <>
      <h2 className="atl-title">Atlas</h2>
      <section>
        <h3>{next && look.state(next.id) === "tonight" ? "Today" : "Next"}</h3>
        {next ? <PlaceRow p={next} sub={where(next)} go={go} /> : <p className="atl-fine">Every place in reach is proven. A gate is waiting for a finished piece.</p>}
      </section>
      <section>
        <h3>In focus</h3>
        <div className="atl-chips" id="atl-focus">
          {chart.hobbies.map((h) => (
            <button type="button" key={h.id} className={`chip ${atlas.focus.includes(h.id) ? "active" : ""}`} aria-pressed={atlas.focus.includes(h.id)} data-hobby={h.id}
                    onClick={() => { changeAtlas((a) => toggleFocus(chart, a, h.id)).catch(() => toast("Couldn’t save that.")); }}>
              <span className="dot" style={{ background: lookOf(h.id).col }} />{h.name}
            </button>
          ))}
        </div>
        <p className="atl-fine">Two at a time. The others rest, and proof still counts there.</p>
      </section>
      {gates.length > 0 && (
        <section>
          <h3>Gates in reach</h3>
          {gates.map((h) => (
            <button type="button" key={h.id} className="atl-place-row" onClick={() => go({ view: "gate", hobby: h.id })}>
              <i style={{ background: lookOf(h.id).col }} /><span><b>The gate of {levelName(h, look.open(h) + 1).toLowerCase()}</b><small>{h.name} · {h.gatePiece}</small></span>
            </button>
          ))}
        </section>
      )}
      <section>
        <h3>Your map</h3>
        <div className="atl-stats" id="atl-stats">
          {nums.map(([n, of, label]) => <div key={label}><b>{n}</b>{of !== null && <span> of {of}</span>}<small>{label}</small></div>)}
        </div>
      </section>
      {recent.length > 0 && (
        <section>
          <h3>Out of the mist lately</h3>
          {recent.map((pr) => { const p = placeOf(chart, pr.place); return p ? <PlaceRow key={`${pr.place}${pr.at}`} p={p} sub={`${p.hobby.name} · ${dayWords(pr.at)}`} go={go} /> : null; })}
        </section>
      )}
      {fading.length > 0 && (
        <section>
          <h3>Mist creeping back</h3>
          {fading.map((p) => <PlaceRow key={p.id} p={p} sub={`${where(p)} · one fresh piece clears it`} go={go} />)}
        </section>
      )}
      <section className="atl-foot">
        <p className="atl-fine">{season[0]?.toUpperCase()}{season.slice(1)}, {time}, on island no. {atlas.seed}.</p>
        <div className="atl-row">
          <button type="button" className="ghost-btn" aria-pressed={peek} id="atl-peek" onClick={() => setPeek(!peek)}>{peek ? "Bring the mist back" : "Peek under the mist"}</button>
          <button type="button" className="ghost-btn" id="atl-poster" onClick={() => go({ view: "poster" })}>This year’s poster</button>
        </div>
      </section>
    </>
  );
}

function HobbyPanel({ look, h, go, draft, setDraft }: { look: AtlasLook; h: Hobby; go: Go; draft: Redrawn | null; setDraft: (r: Redrawn | null) => void }) {
  const [charting, setCharting] = useState(false);
  const { atlas, chart } = look, c = hobbyCount(look, h), gate = look.gate(h), start = atlas.starts[h.id] ?? 0;
  const next = allPlaces(chart).filter((p) => p.hobby.id === h.id).find((p) => look.state(p.id) === "tonight" || look.state(p.id) === "next");
  const goal = placeOf(chart, atlas.goals[h.id] ?? "");
  const inFocus = atlas.focus.includes(h.id);
  const save = (fn: Parameters<typeof changeAtlas>[0]) => { changeAtlas(fn).catch(() => toast("Couldn’t save that.")); };
  if (charting) return <ChartForm look={look} h={h} draft={draft} setDraft={setDraft} close={() => { setDraft(null); setCharting(false); }} />;
  return (
    <>
      <Back to={{ view: "island" }} label="The island" go={go} />
      <div>
        <h2 className="atl-title">{h.name}</h2>
        <p className="atl-sub">{h.region} · {c.found} of {c.total} places found</p>
      </div>
      <section>
        {h.lines.map((l, li) => { const lc = hobbyCount(look, h, li); return <div className="atl-line" key={l.name}><i style={{ background: LINE_COLS[li % LINE_COLS.length] }} /><b>{l.name}</b><span>{lc.found} of {lc.total}</span></div>; })}
      </section>
      <section>
        <h3>Next</h3>
        {next ? <PlaceRow p={next} sub={`${h.lines[next.line]?.name ?? ""} · ${levelName(h, next.level)}`} go={go} /> : <p className="atl-fine">Every place in reach is proven.</p>}
      </section>
      {gate && (
        <section>
          <h3>The next gate</h3>
          <p>{levelName(h, gate.level + 1)} opens with one finished piece: {h.gatePiece.toLowerCase()}.</p>
          <button type="button" className="ghost-btn atl-start" id="atl-to-gate" onClick={() => go({ view: "gate", hobby: h.id })}>{gate.reach ? "Go to the gate" : "See the gate"}</button>
        </section>
      )}
      {goal && !look.found(goal.id) && (
        <section>
          <h3>Working toward</h3>
          <PlaceRow p={goal} sub={`${h.lines[goal.line]?.name ?? ""} · ${levelName(h, goal.level)}`} go={go} />
          <button type="button" className="link-btn atl-start" onClick={() => save((a) => setGoal(chart, a, h.id, null))}>Take the flag down</button>
        </section>
      )}
      <section>
        <h3>How a place clears</h3>
        <p>{h.proof}</p>
      </section>
      {canRedraw(chart, atlas, h) && (
        <section>
          <h3>Your own places</h3>
          <p>Say where you are and what you want, and the places ahead are redrawn for you.</p>
          <button type="button" className="ghost-btn atl-back" id="atl-chart" onClick={() => setCharting(true)}><Icon name="sparkles" size={14} />Chart it with Claude</button>
        </section>
      )}
      <section className="atl-foot">
        <label className="atl-field">Where you start
          <select id="atl-start" value={start} onChange={(e) => save((a) => setStart(chart, a, h.id, Number(e.target.value)))}>
            {Array.from({ length: levelCount(h) }, (_, lv) => <option key={lv} value={lv}>{levelName(h, lv)}</option>)}
          </select>
        </label>
        <p className="atl-fine">Everything before it counts as yours already.</p>
        <button type="button" className="ghost-btn atl-start" aria-pressed={inFocus} onClick={() => save((a) => toggleFocus(chart, a, h.id))}>{inFocus ? "Take out of focus" : "Put in focus"}</button>
      </section>
    </>
  );
}

function PlacePanel({ look, place, go, change }: { look: AtlasLook; place: Place; go: Go; change: Change }) {
  const { atlas, chart } = look, h = place.hobby, state = look.state(place.id), charted = look.charted(place.id);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const proofs = look.proofs(place.id), find = findFor(atlas.seed, place);
  const span = chart.spans.find((s) => s.a === place.id || s.b === place.id);
  const twin = span ? placeOf(chart, span.a === place.id ? span.b : span.a) : null;
  const isGoal = atlas.goals[h.id] === place.id, measured = MEASURED_PLACES.includes(place.id);
  const gate = look.gate(h), behindGate = charted && !look.found(place.id) && place.level > look.open(h);
  const save = (fn: Parameters<typeof changeAtlas>[0], said?: string) => { changeAtlas(fn).then(() => { if (said) toast(said); }).catch(() => toast("Couldn’t save that.")); };
  const hang = async () => {
    setBusy(true);
    try { await change(place.name, (a) => addProof(chart, a, { place: place.id, at: atNow(), note })); setNote(""); }
    catch { toast("Couldn’t save that."); }
    finally { setBusy(false); }
  };
  // Today's place is a task in the day too: added through the one path for task changes, so Undo takes it back.
  const { today: dueToday, projectsQ } = useData();
  const onList = !!atlas.tonight?.task && atlas.tonight.place === place.id && dueToday.some((t) => t.id === atlas.tonight?.task);
  const toToday = async () => {
    setBusy(true);
    try { if (!(await addPlaceToToday(look, place, projectsQ.data ?? []))) toast("This is today’s place. Todoist didn’t take the task."); }
    catch { toast("Couldn’t save that."); }
    finally { setBusy(false); }
  };
  const before = placeOf(chart, `${h.id}-${place.line}-${place.level - 1}`), after = placeOf(chart, `${h.id}-${place.line}-${place.level + 1}`);
  return (
    <>
      <Back to={{ view: "hobby", hobby: h.id }} label={h.name} go={go} />
      <div>
        <h2 className="atl-title">{charted ? place.name : "Not charted yet"}</h2>
        <p className="atl-sub">{where(place)} · {STATE_WORDS[state].toLowerCase()}</p>
      </div>
      {!charted ? (
        <section><p>Nothing is planned this far out yet. The plan reaches a couple of places past where you stand.</p></section>
      ) : behindGate ? (
        <section>
          <p>This place is behind a gate. {gate ? `${levelName(h, gate.level + 1)} opens with one finished piece.` : ""}</p>
          <button type="button" className="ghost-btn atl-start" onClick={() => go({ view: "gate", hobby: h.id })}>See the gate</button>
        </section>
      ) : (
        <section>
          <label className="atl-field" htmlFor="atl-note">{ASK[place.form]}</label>
          <textarea id="atl-note" rows={3} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="atl-row">
            <button type="button" className="primary" id="atl-hang" disabled={busy || !note.trim()} onClick={() => { void hang(); }}>Hang it here</button>
            {(state === "next" || (state === "tonight" && !onList)) && <button type="button" className="ghost-btn" id="atl-today" disabled={busy} onClick={() => { void toToday(); }}>Add to today</button>}
            {state === "tonight" && !onList && <button type="button" className="ghost-btn" onClick={() => save((a) => setTonight(chart, a, null, look.today))}>Not today</button>}
          </div>
          {state === "tonight" && onList && <p id="atl-on-list">It is on today’s list, with half an hour.</p>}
          <p className="atl-fine">{measured ? "This one also clears by itself when the number comes in from a workout." : h.proof}</p>
        </section>
      )}
      {charted && !look.found(place.id) && (
        <section>
          {isGoal
            ? <button type="button" className="link-btn atl-start" onClick={() => save((a) => setGoal(chart, a, h.id, null))}>Take the flag down</button>
            : <button type="button" className="link-btn atl-back" id="atl-flag" onClick={() => save((a) => setGoal(chart, a, h.id, place.id), `Flag planted on ${place.name}.`)}><Icon name="flag" size={14} />Work toward this</button>}
        </section>
      )}
      {proofs.length > 0 && (
        <section>
          <h3>Hanging here</h3>
          <ul className="atl-proofs" id="atl-proofs">
            {proofs.map((p) => (
              <li key={p.at}>
                <span><b>{dayWords(p.at)}</b><small>{p.note ?? "Proven this day."}</small></span>
                <button type="button" className="icon-btn" aria-label="Take this down" title="Take this down" onClick={() => save((a) => removeProof(a, p.place, p.at), "Taken down.")}><Icon name="x" size={14} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {find && look.found(place.id) && <section><h3>Found here</h3><p>{find.name}. It was under the mist, and it stays on your island.</p></section>}
      {find && !look.found(place.id) && (state === "next" || state === "tonight") && <section><p className="atl-fine">Something is hidden at this place. Proof shows what it is.</p></section>}
      {twin && charted && (
        <section>
          <h3>A shared skill</h3>
          <p>{span?.label} is the same skill as <button type="button" className="link-btn" onClick={() => go({ view: "place", place: twin.id })}>{twin.name}</button> in {twin.hobby.name}. Proof at either end clears both.</p>
        </section>
      )}
      <section className="atl-foot">
        {before && <PlaceRow p={before} sub="The place before" go={go} />}
        {after && (look.charted(after.id) ? <PlaceRow p={after} sub="The place after" go={go} /> : <p className="atl-fine">The place after isn’t charted yet.</p>)}
      </section>
    </>
  );
}

function GatePanel({ look, h, go, change }: { look: AtlasLook; h: Hobby; go: Go; change: Change }) {
  const gate = look.gate(h);
  const [piece, setPiece] = useState("");
  const [busy, setBusy] = useState(false);
  const title = gate ? `The gate of ${levelName(h, gate.level + 1).toLowerCase()}` : "Every gate is open";
  const openIt = async () => {
    setBusy(true);
    try { await change(title, (a) => openGate(look.chart, a, h.id, piece, atNow())); setPiece(""); }
    catch { toast("Couldn’t save that."); }
    finally { setBusy(false); }
  };
  const opened = look.atlas.gates.filter((g) => g.hobby === h.id).sort((a, b) => b.level - a.level);
  return (
    <>
      <Back to={{ view: "hobby", hobby: h.id }} label={h.name} go={go} />
      <div>
        <h2 className="atl-title">{title}</h2>
        <p className="atl-sub">{gate ? (gate.reach ? "In reach" : "Not in reach yet") : `Nothing stands between you and the far end of ${h.name}.`}</p>
      </div>
      {gate && (
        <section>
          <h3>What opens it</h3>
          <p>{h.gatePiece}.</p>
          {gate.reach ? (
            <>
              <label className="atl-field" htmlFor="atl-piece">Name the finished piece</label>
              <input id="atl-piece" type="text" maxLength={400} value={piece} onChange={(e) => setPiece(e.target.value)} />
              <button type="button" className="primary atl-start" id="atl-open-gate" disabled={busy || !piece.trim()} onClick={() => { void openIt(); }}>Open the gate</button>
            </>
          ) : <p className="atl-fine">Prove one place on this side of it first.</p>}
        </section>
      )}
      {opened.length > 0 && (
        <section>
          <h3>Gates you opened</h3>
          <ul className="atl-proofs">{opened.map((g) => <li key={g.level}><span><b>{levelName(h, g.level)} · {dayWords(g.at)}</b><small>{g.piece}</small></span></li>)}</ul>
        </section>
      )}
    </>
  );
}

function PosterPanel({ look, go, onReplay }: { look: AtlasLook; go: Go; onReplay: () => void }) {
  const year = Number(look.today.slice(0, 4)), n = yearProofs(look.atlas, year).length;
  return (
    <>
      <Back to={{ view: "island" }} label="The island" go={go} />
      <div>
        <h2 className="atl-title">The island, {year}</h2>
        <p className="atl-sub">The same island each year, with less mist on it.</p>
      </div>
      <section>
        <h3>The year in motion</h3>
        <p>{n ? `The mist lifting off ${n === 1 ? "one place" : `${n} places`}, in the order you proved them.` : "Nothing proven this year yet."}</p>
        <button type="button" className="ghost-btn atl-start" id="atl-replay" disabled={!n} onClick={onReplay}>Play this year’s uncovering</button>
      </section>
    </>
  );
}

export default AtlasZoom;
