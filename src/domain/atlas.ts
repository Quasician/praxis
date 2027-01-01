// The atlas: one island, a region for every hobby, a place for every small skill. A place is under mist until there is
// proof you can do it (a finished study, a recording, a number from a workout); proof is the only thing that moves the
// map. There are no points and no streaks: the reward is more land.
//
// What is kept (settings › atlas): the island's seed, each piece of proof, each gate opened, the hobbies in focus, the
// flags planted, and where a hobby started. Everything else on the map is worked out from those, here.
// Pure: the drawing is src/island, the screen src/components/atlas.

export type Form = "made" | "played" | "measured";
export interface Line { name: string; form: Form; places: readonly string[] }
export interface Hobby {
  id: string;
  name: string;
  /** The region's name on the island. */
  region: string;
  /** Easiest first; every line has one place per level. */
  lines: readonly Line[];
  /** A set syllabus names its levels, and is charted to the end from the start. */
  levels?: readonly string[];
  /** The one finished piece that opens a gate. */
  gatePiece: string;
  /** What stands at the far end. */
  wonder: string;
  /** How a place clears, said once. */
  proof: string;
  /** The hobby is the water, not a region of land. */
  water?: true;
}
/** One skill that two hobbies share: proof at either end clears both. */
export interface Span { a: string; b: string; label: string }
export interface Chart { hobbies: readonly Hobby[]; spans: readonly Span[] }

export type ProofFrom = "rowing" | "lifting";
export interface Proof {
  place: string;
  /** Local time, "2027-01-03T19:40". */
  at: string;
  note?: string;
  /** Set when the proof came in from a workout, not from you. */
  from?: ProofFrom;
}
export interface GateOpened { hobby: string; level: number; at: string; piece: string }
export interface Atlas {
  seed: number;
  proofs: Proof[];
  gates: GateOpened[];
  /** Two at most, oldest first. */
  focus: string[];
  /** The place you're working toward, by hobby. */
  goals: Record<string, string>;
  /** The level a hobby started at: everything before it was yours already. */
  starts: Record<string, number>;
  /** The place picked for today, and its task in your day once it has one. */
  tonight?: { place: string; day: string; task?: string };
  /** A hobby's places as redrawn for you, by hobby: the names only, never how many there are. */
  charts: Record<string, Redrawn>;
}
/** A hobby's lines and places under names of your own, and its gates' piece. Same lines, same levels. */
export interface Redrawn { lines: { name: string; places: string[] }[]; gatePiece: string }

export type PlaceState = "proven" | "fading" | "tonight" | "next" | "planned" | "uncharted";

/** The furthest proven place on a line fades when nothing new has been hung there for this long. */
export const FADE_DAYS = 120;
/** The plan reaches this many places past the furthest proven one. */
export const REACH = 2;
export const MAX_FOCUS = 2;

// ---------- the seed ----------
/** A repeatable stream of numbers from 0 up to 1 (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------- reading the chart ----------
export const placeId = (hobby: string, line: number, level: number) => `${hobby}-${line}-${level}`;
export const levelCount = (h: Hobby) => h.lines[0]?.places.length ?? 0;
export const levelName = (h: Hobby, level: number) => h.levels?.[level] ?? `Level ${level + 1}`;
export const hobbyOf = (chart: Chart, id: string) => chart.hobbies.find((h) => h.id === id) ?? null;

export interface Place { hobby: Hobby; line: number; level: number; id: string; name: string; form: Form }
/** The place an id names, or null when the chart has no such place. */
export function placeOf(chart: Chart, id: string): Place | null {
  const m = /^([a-z]+)-(\d+)-(\d+)$/.exec(id);
  const hobby = m ? hobbyOf(chart, m[1] ?? "") : null;
  if (!m || !hobby) return null;
  const line = Number(m[2]), level = Number(m[3]), l = hobby.lines[line], name = l?.places[level];
  return l && name !== undefined ? { hobby, line, level, id, name, form: l.form } : null;
}
export function allPlaces(chart: Chart): Place[] {
  return chart.hobbies.flatMap((hobby) => hobby.lines.flatMap((l, line) => l.places.map((name, level) => ({ hobby, line, level, id: placeId(hobby.id, line, level), name, form: l.form }))));
}

// ---------- what is kept ----------
export const emptyAtlas = (seed: number): Atlas => ({ seed, proofs: [], gates: [], focus: [], goals: {}, starts: {}, charts: {} });

export const NAME_MAX = 48;
export const PIECE_MAX = 140;
/** A name as the map writes it: one line, no list marker in front, not too long. Empty when nothing is left. */
export const cleanName = (v: unknown, max = NAME_MAX): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").replace(/^\s*(?:[-*\u2022]|\d+[.):])\s+/, "").trim().slice(0, max).trim() : "";

/** A redrawn hobby as it was kept, fitted to the hobby it is for: a name that is missing stays as it was. Null when it
 *  isn't the hobby's shape (another number of lines), or the hobby is measured, which no one names. */
export function readRedrawn(h: Hobby, raw: unknown): Redrawn | null {
  if (!isRecord(raw) || !Array.isArray(raw.lines) || raw.lines.length !== h.lines.length || h.lines.every((l) => l.form === "measured")) return null;
  const lines = h.lines.map((l, i) => {
    const r: unknown = (raw.lines as unknown[])[i];
    const places: unknown[] = isRecord(r) && Array.isArray(r.places) ? r.places : [];
    return { name: (isRecord(r) ? cleanName(r.name) : "") || l.name, places: l.places.map((was, level) => cleanName(places[level]) || was) };
  });
  return { lines, gatePiece: cleanName(raw.gatePiece, PIECE_MAX) || h.gatePiece };
}

/** The chart as it stands for you: the starting one, under the names each redrawn hobby was given. */
export function charted(base: Chart, charts: Readonly<Record<string, Redrawn>>): Chart {
  if (!Object.keys(charts).length) return base;
  return { ...base, hobbies: base.hobbies.map((h) => {
    const r = charts[h.id];
    if (!r || r.lines.length !== h.lines.length) return h;
    return { ...h, gatePiece: r.gatePiece || h.gatePiece, lines: h.lines.map((l, i) => l.form === "measured" ? l : { ...l, name: r.lines[i]?.name || l.name, places: l.places.map((was, level) => r.lines[i]?.places[level] || was) }) };
  }) };
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** What was kept, whatever is in the settings: anything that isn't the chart's, or isn't the right shape, is left out. */
export function readAtlas(chart: Chart, raw: unknown, seed: number): Atlas {
  if (!isRecord(raw)) return emptyAtlas(seed);
  const out = emptyAtlas(typeof raw.seed === "number" && Number.isFinite(raw.seed) ? Math.trunc(raw.seed) : seed);
  for (const p of Array.isArray(raw.proofs) ? raw.proofs : []) {
    if (!isRecord(p) || typeof p.place !== "string" || typeof p.at !== "string" || !AT.test(p.at) || !placeOf(chart, p.place)) continue;
    out.proofs.push({ place: p.place, at: p.at, ...(typeof p.note === "string" && p.note ? { note: p.note.slice(0, 400) } : {}), ...(p.from === "rowing" || p.from === "lifting" ? { from: p.from } : {}) });
  }
  for (const g of Array.isArray(raw.gates) ? raw.gates : []) {
    if (!isRecord(g) || typeof g.hobby !== "string" || typeof g.level !== "number" || typeof g.at !== "string" || !AT.test(g.at)) continue;
    const h = hobbyOf(chart, g.hobby);
    if (h && Number.isInteger(g.level) && g.level > 0 && g.level < levelCount(h)) out.gates.push({ hobby: g.hobby, level: g.level, at: g.at, piece: typeof g.piece === "string" ? g.piece.slice(0, 400) : "" });
  }
  if (Array.isArray(raw.focus)) out.focus = [...new Set(raw.focus.filter((id): id is string => typeof id === "string" && !!hobbyOf(chart, id)))].slice(-MAX_FOCUS);
  for (const [h, id] of Object.entries(isRecord(raw.goals) ? raw.goals : {})) if (typeof id === "string" && placeOf(chart, id)?.hobby.id === h) out.goals[h] = id;
  for (const [id, lv] of Object.entries(isRecord(raw.starts) ? raw.starts : {})) {
    const h = hobbyOf(chart, id);
    if (h && typeof lv === "number" && Number.isInteger(lv) && lv > 0 && lv < levelCount(h)) out.starts[id] = lv;
  }
  for (const [id, c] of Object.entries(isRecord(raw.charts) ? raw.charts : {})) {
    const h = hobbyOf(chart, id), r = h ? readRedrawn(h, c) : null;
    if (r) out.charts[id] = r;
  }
  const t = raw.tonight;
  if (isRecord(t) && typeof t.place === "string" && typeof t.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.day) && placeOf(chart, t.place)) out.tonight = { place: t.place, day: t.day, ...(typeof t.task === "string" && t.task && t.task.length <= 64 ? { task: t.task } : {}) };
  return out;
}

// ---------- the map, worked out ----------
const dayNumber = (day: string) => Math.round(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / 86_400_000);

/** Everything the screens ask about the map as it stands on `today` (a local day, "2027-01-03"). */
export interface AtlasLook {
  chart: Chart;
  atlas: Atlas;
  today: string;
  state(id: string): PlaceState;
  /** Proven, fading or not: the mist is off it. */
  found(id: string): boolean;
  /** The place has a name: it is in the plan, or past it. */
  charted(id: string): boolean;
  /** Proof can be hung here now. */
  canProve(id: string): boolean;
  /** The furthest level whose gate is open. */
  open(hobby: Hobby): number;
  /** The gate that stands next, and whether one line has reached it; null when every gate is open. */
  gate(hobby: Hobby): { level: number; reach: boolean } | null;
  /** Every line has reached this level. */
  levelDone(hobby: Hobby, level: number): boolean;
  /** The proof hung at a place, newest first. */
  proofs(id: string): Proof[];
  spanBuilt(span: Span): boolean;
}

export function lookAt(chart: Chart, atlas: Atlas, today: string): AtlasLook {
  const start = (h: Hobby) => atlas.starts[h.id] ?? 0;
  const open = (h: Hobby) => {
    let lv = start(h);
    while (atlas.gates.some((g) => g.hobby === h.id && g.level === lv + 1)) lv++;
    return lv;
  };
  const byPlace = new Map<string, Proof[]>();
  for (const p of atlas.proofs) byPlace.set(p.place, [...(byPlace.get(p.place) ?? []), p]);
  for (const list of byPlace.values()) list.sort((a, b) => b.at.localeCompare(a.at));
  const twins = new Map<string, string[]>();
  for (const s of chart.spans) { twins.set(s.a, [...(twins.get(s.a) ?? []), s.b]); twins.set(s.b, [...(twins.get(s.b) ?? []), s.a]); }

  const settled = (p: Place) => p.level < start(p.hobby);
  /** The newest proof that clears a place: its own, or its twin's across a shared skill. */
  const newest = (id: string): string | null => {
    const all = [id, ...(twins.get(id) ?? [])].flatMap((x) => byPlace.get(x) ?? []).map((p) => p.at).sort();
    return all[all.length - 1] ?? null;
  };
  const found = (id: string) => { const p = placeOf(chart, id); return !!p && (settled(p) || newest(id) !== null); };
  const frontier = (h: Hobby, line: number) => { let f = -1; for (let lv = 0; lv < levelCount(h); lv++) if (found(placeId(h.id, line, lv))) f = lv; return f; };
  const firstOpen = (h: Hobby, line: number) => { for (let lv = 0; lv < levelCount(h); lv++) if (!found(placeId(h.id, line, lv))) return lv; return -1; };
  const charted = (id: string) => {
    const p = placeOf(chart, id);
    if (!p) return false;
    if (found(id) || p.hobby.levels) return true;
    return p.level <= open(p.hobby) + 1 && p.level <= frontier(p.hobby, p.line) + REACH;
  };
  const state = (id: string): PlaceState => {
    const p = placeOf(chart, id);
    if (!p) return "uncharted";
    if (found(id)) {
      const last = newest(id);
      return last !== null && !settled(p) && p.level === frontier(p.hobby, p.line) && dayNumber(today) - dayNumber(last) > FADE_DAYS ? "fading" : "proven";
    }
    if (p.level > open(p.hobby)) return charted(id) ? "planned" : "uncharted";
    if (atlas.tonight?.place === id && atlas.tonight.day === today) return "tonight";
    if (p.level === firstOpen(p.hobby, p.line)) return "next";
    return charted(id) ? "planned" : "uncharted";
  };
  const levelDone = (h: Hobby, level: number) => h.lines.every((_, line) => found(placeId(h.id, line, level)));
  return {
    chart, atlas, today, state, found, charted, open, levelDone,
    canProve: (id) => { const p = placeOf(chart, id); return !!p && charted(id) && p.level <= open(p.hobby); },
    gate: (h) => {
      const level = open(h);
      return level >= levelCount(h) - 1 ? null : { level, reach: h.lines.some((_, line) => found(placeId(h.id, line, level))) };
    },
    proofs: (id) => byPlace.get(id) ?? [],
    spanBuilt: (s) => found(s.a) && found(s.b),
  };
}

// ---------- what you do ----------
/** Hangs proof at a place. Nothing changes when the place can't take proof yet (it is uncharted, or past a closed gate). */
export function addProof(chart: Chart, atlas: Atlas, proof: Proof): Atlas {
  if (!AT.test(proof.at) || !lookAt(chart, atlas, proof.at.slice(0, 10)).canProve(proof.place)) return atlas;
  if (atlas.proofs.some((p) => p.place === proof.place && p.at === proof.at)) return atlas;
  const note = proof.note?.trim().slice(0, 400);
  const goals = Object.fromEntries(Object.entries(atlas.goals).filter(([, id]) => id !== proof.place));
  const { tonight, ...rest } = atlas;
  return { ...rest, goals, proofs: [...atlas.proofs, { place: proof.place, at: proof.at, ...(note ? { note } : {}), ...(proof.from ? { from: proof.from } : {}) }],
    ...(tonight && tonight.place !== proof.place ? { tonight } : {}) };
}
/** Takes one piece of proof back down (a mistake, a wrong place). */
export function removeProof(atlas: Atlas, place: string, at: string): Atlas {
  return { ...atlas, proofs: atlas.proofs.filter((p) => !(p.place === place && p.at === at)) };
}
/** Opens the next gate of a hobby for one finished piece. Only a gate in reach opens, and only for a piece that is named. */
export function openGate(chart: Chart, atlas: Atlas, hobbyId: string, piece: string, at: string): Atlas {
  const h = hobbyOf(chart, hobbyId), said = piece.trim().slice(0, 400);
  if (!h || !said || !AT.test(at)) return atlas;
  const g = lookAt(chart, atlas, at.slice(0, 10)).gate(h);
  return g?.reach ? { ...atlas, gates: [...atlas.gates, { hobby: h.id, level: g.level + 1, at, piece: said }] } : atlas;
}
/** Puts a hobby in focus, or takes it out. A third pushes out the one that has been in focus longest. */
export function toggleFocus(chart: Chart, atlas: Atlas, hobbyId: string): Atlas {
  if (!hobbyOf(chart, hobbyId)) return atlas;
  return { ...atlas, focus: atlas.focus.includes(hobbyId) ? atlas.focus.filter((id) => id !== hobbyId) : [...atlas.focus, hobbyId].slice(-MAX_FOCUS) };
}
/** Plants the flag on a place still under the mist (one per hobby), or takes it down with null. */
export function setGoal(chart: Chart, atlas: Atlas, hobbyId: string, place: string | null): Atlas {
  const { [hobbyId]: _old, ...others } = atlas.goals;
  if (place === null) return { ...atlas, goals: others };
  const p = placeOf(chart, place);
  return p && p.hobby.id === hobbyId ? { ...atlas, goals: { ...others, [hobbyId]: place } } : atlas;
}
/** Says where a hobby started: every place before that level was yours before the map, and its gates stand open. */
export function setStart(chart: Chart, atlas: Atlas, hobbyId: string, level: number): Atlas {
  const h = hobbyOf(chart, hobbyId);
  if (!h || !Number.isInteger(level) || level < 0 || level >= levelCount(h)) return atlas;
  const { [hobbyId]: _old, ...others } = atlas.starts;
  return { ...atlas, starts: level === 0 ? others : { ...others, [hobbyId]: level } };
}
/** Picks the place for today (the lantern), or puts it out with null. */
export function setTonight(chart: Chart, atlas: Atlas, place: string | null, day: string): Atlas {
  const { tonight: old, ...rest } = atlas;
  if (place === null || !placeOf(chart, place)) return rest;
  // The same place on the same day keeps its task.
  return { ...rest, tonight: { place, day, ...(old?.place === place && old.day === day && old.task ? { task: old.task } : {}) } };
}

/** How long a sitting at a place is planned for. */
export const SITTING_MIN = 30;
/** Today's place as a task in your day: what it is called. */
export const taskName = (p: Place) => `${p.hobby.name}: ${p.name}`;
/** The project a hobby's task goes to: one named for the hobby, else one named Hobbies, else none (the Inbox). */
export function projectFor(hobby: Hobby, projects: readonly { id: string; name: string }[]): string | null {
  const plain = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const name = plain(hobby.name), first = name.split(" ")[0] ?? name;
  const named = projects.find((p) => plain(p.name) === name) ?? projects.find((p) => plain(p.name).split(" ").includes(first)) ?? projects.find((p) => /^hobb(y|ies)$/.test(plain(p.name)));
  return named?.id ?? null;
}
/** Today's place with the task that was made for it. Nothing changes when the place isn't today's any more. */
export function setTonightTask(atlas: Atlas, place: string, day: string, task: string): Atlas {
  const t = atlas.tonight;
  return t && t.place === place && t.day === day && task ? { ...atlas, tonight: { ...t, task } } : atlas;
}
/** The place a task was made for, when it is still the place picked for that day: finishing the task asks for its proof. */
export function placeOfTask(chart: Chart, atlas: Atlas, task: string, day: string): Place | null {
  const t = atlas.tonight;
  return t && t.task === task && t.day === day ? placeOf(chart, t.place) : null;
}

// ---------- what to work on ----------
/** Today's place: the lantern if it is lit, else the next place in a hobby in focus (the one you've left longest),
 *  else the next place anywhere. */
export function suggest(look: AtlasLook): Place | null {
  const places = allPlaces(look.chart);
  const lit = places.find((p) => look.state(p.id) === "tonight");
  if (lit) return lit;
  const next = places.filter((p) => look.state(p.id) === "next" || look.state(p.id) === "fading");
  const lastProof = (h: Hobby) => look.atlas.proofs.filter((p) => placeOf(look.chart, p.place)?.hobby.id === h.id).map((p) => p.at).sort().pop() ?? "";
  const inFocus = next.filter((p) => look.atlas.focus.includes(p.hobby.id)).sort((a, b) => lastProof(a.hobby).localeCompare(lastProof(b.hobby)) || look.atlas.focus.indexOf(a.hobby.id) - look.atlas.focus.indexOf(b.hobby.id) || a.level - b.level);
  return inFocus[0] ?? next[0] ?? null;
}

// ---------- hidden finds ----------
const LAND = ["falls", "ruin", "stones", "mill", "tower", "cabin", "cave", "pond", "orchard", "camp", "well", "shrine"] as const;
const WATER = ["jetty", "buoy", "boat"] as const;
export type FindType = (typeof LAND)[number] | (typeof WATER)[number];
const FIRST = ["Heron", "Amber", "Quiet", "Old", "Fox", "Salt", "Lantern", "Willow", "Copper", "Gull", "Moss", "Ember", "Hollow", "Silver", "Thistle", "Raven", "Juniper", "Slate", "Marrow", "Wren"];
const NOUN: Record<FindType, readonly string[]> = {
  falls: ["Falls", "Cascade"], ruin: ["Ruins", "Arches"], stones: ["Stones", "Circle"], mill: ["Mill"], tower: ["Watch", "Tower"],
  cabin: ["Cabin", "Lodge"], cave: ["Cave", "Hollow"], pond: ["Pond", "Mere"], orchard: ["Orchard", "Grove"], camp: ["Camp"],
  well: ["Well", "Spring"], shrine: ["Shrine", "Gate"], jetty: ["Jetty", "Landing"], buoy: ["Buoy", "Marker"], boat: ["Skiff", "Ferry"],
};
export interface Find { type: FindType; name: string }
const pick = <T,>(xs: readonly T[], r: number): T | undefined => xs[Math.min(xs.length - 1, Math.floor(r * xs.length))];

/** About six places in ten hide something. Which ones, and what, depends only on the seed and the place. */
export function findFor(seed: number, place: Place): Find | null {
  const r = rng(hash(`${seed}:${place.id}`));
  if (r() > 0.6) return null;
  const type = pick<FindType>(place.hobby.water ? WATER : LAND, r());
  if (!type) return null;
  const first = pick(FIRST, r()), noun = pick(NOUN[type], r());
  return first && noun ? { type, name: `${first} ${noun}` } : null;
}

/** The islet shows after three pieces of proof in one day. Once seen, it stays. */
export function isletFound(atlas: Atlas): boolean {
  const perDay = new Map<string, number>();
  for (const p of atlas.proofs) perDay.set(p.at.slice(0, 10), (perDay.get(p.at.slice(0, 10)) ?? 0) + 1);
  return [...perDay.values()].some((n) => n >= 3);
}

// ---------- the numbers ----------
export interface AtlasStats { places: number; total: number; finds: number; findsTotal: number; spans: number; spansTotal: number; lookouts: number; gates: number; wonders: number }
export function stats(look: AtlasLook): AtlasStats {
  const { chart, atlas } = look, all = allPlaces(chart);
  const hidden = all.filter((p) => findFor(atlas.seed, p));
  let lookouts = 0, wonders = 0;
  for (const h of chart.hobbies) {
    const last = levelCount(h) - 1;
    for (let lv = 1; lv < last; lv++) if (look.levelDone(h, lv)) lookouts++;
    if (last >= 0 && look.levelDone(h, last)) wonders++;
  }
  return {
    places: all.filter((p) => look.found(p.id)).length, total: all.length,
    finds: hidden.filter((p) => look.found(p.id)).length, findsTotal: hidden.length,
    spans: chart.spans.filter(look.spanBuilt).length, spansTotal: chart.spans.length,
    lookouts, gates: atlas.gates.length, wonders,
  };
}
export function hobbyCount(look: AtlasLook, h: Hobby, line?: number): { found: number; total: number } {
  const places = allPlaces(look.chart).filter((p) => p.hobby.id === h.id && (line === undefined || p.line === line));
  return { found: places.filter((p) => look.found(p.id)).length, total: places.length };
}

// ---------- what one change uncovered ----------
export type UnlockKind = "land" | "find" | "next" | "chart" | "crossing" | "lookout" | "gate" | "wonder" | "rare";
export interface Unlock { kind: UnlockKind; title: string; text: string; place?: string; find?: FindType }

/** What changed on the map between two moments, in the order the card tells it: the land first, then what was under
 *  it, then what it opened. Empty when nothing a person would notice changed. */
export function unlocks(chart: Chart, before: Atlas, after: Atlas, today: string): Unlock[] {
  const was = lookAt(chart, before, today), now = lookAt(chart, after, today), all = allPlaces(chart);
  const out: Unlock[] = [];
  const cleared = all.filter((p) => !was.found(p.id) && now.found(p.id));
  const direct = new Set(after.proofs.map((p) => p.place));
  for (const p of cleared.filter((x) => direct.has(x.id))) out.push({ kind: "land", place: p.id, title: `New land: ${p.name}`, text: `${p.name} is on your map for good.` });
  for (const p of all) if (was.state(p.id) === "fading" && now.state(p.id) === "proven") out.push({ kind: "land", place: p.id, title: `Clear again: ${p.name}`, text: "One fresh piece pushed the mist back." });
  for (const s of chart.spans) {
    if (was.spanBuilt(s) || !now.spanBuilt(s)) continue;
    const far = [s.a, s.b].map((id) => placeOf(chart, id)).find((p) => p && !direct.has(p.id));
    out.push({ kind: "crossing", title: `A crossing: ${s.label}`, text: far ? `${far.name} in ${far.hobby.name} cleared too. It is the same skill.` : "Both ends are proven now." });
  }
  for (const p of cleared) {
    const f = findFor(after.seed, p);
    if (f) out.push({ kind: "find", find: f.type, place: p.id, title: `Found: ${f.name}`, text: `It was hidden under ${p.name}.` });
  }
  for (const h of chart.hobbies) {
    const g0 = was.gate(h), g1 = now.gate(h);
    if (now.open(h) > was.open(h)) out.push({ kind: "gate", title: `${levelName(h, now.open(h))} is open`, text: "Every line can go on from here." });
    else if (g1?.reach && !g0?.reach) out.push({ kind: "gate", title: `You reached the gate of ${levelName(h, g1.level + 1).toLowerCase()}`, text: `It opens with one finished piece. ${h.gatePiece}.` });
  }
  for (const p of all) if (now.state(p.id) === "next" && was.state(p.id) !== "next" && was.state(p.id) !== "tonight") out.push({ kind: "next", place: p.id, title: `Next up: ${p.name}`, text: "The mist over it is already thinning." });
  for (const h of chart.hobbies) {
    h.lines.forEach((_, line) => {
      const newly = all.filter((p) => p.hobby.id === h.id && p.line === line && !was.charted(p.id) && now.charted(p.id) && !now.found(p.id) && now.state(p.id) !== "next");
      const far = newly[newly.length - 1];
      if (far) out.push({ kind: "chart", place: far.id, title: `Charted ahead: ${far.name}`, text: "The plan reaches further now." });
    });
    const last = levelCount(h) - 1;
    for (let lv = 1; lv <= last; lv++) {
      if (was.levelDone(h, lv) || !now.levelDone(h, lv)) continue;
      out.push(lv === last
        ? { kind: "wonder", title: `Wonder found: ${h.wonder}`, text: `Every line in ${h.name} has reached the far end.` }
        : { kind: "lookout", title: "Lookout raised", text: `Every line in ${h.name} has reached ${levelName(h, lv).toLowerCase()}.` });
    }
  }
  if (!isletFound(before) && isletFound(after)) out.push({ kind: "rare", title: "Rare find: Drifter’s Islet", text: "Three pieces of proof in one day. It only shows for a run like that." });
  return out;
}

// ---------- the island's clock and calendar ----------
export type Season = "winter" | "spring" | "summer" | "autumn";
export type TimeOfDay = "dawn" | "day" | "dusk" | "night";
const SEASONS: readonly Season[] = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"];
/** The season of a month (0 is January), as the northern year has it. */
export const seasonOf = (month: number): Season => SEASONS[((Math.trunc(month) % 12) + 12) % 12] ?? "winter";
export const timeOfDay = (hour: number): TimeOfDay => (hour >= 5 && hour < 7 ? "dawn" : hour >= 7 && hour < 17 ? "day" : hour >= 17 && hour < 20 ? "dusk" : "night");

/** A year's proof in the order it came, for the poster's replay. */
export const yearProofs = (atlas: Atlas, year: number): Proof[] => atlas.proofs.filter((p) => p.at.startsWith(`${year}-`)).sort((a, b) => a.at.localeCompare(b.at));
