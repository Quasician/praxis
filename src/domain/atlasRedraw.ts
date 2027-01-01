// Your own places. The atlas starts every hobby on the same breakdown; from what you say about where you are and what
// you want (or a course's outline), Claude redraws the places ahead of you. The shape never changes: the same lines,
// the same levels, so the island, your proof and your gates stay where they are. Only names change, and a place keeps
// its name once it is yours: proof hangs there, it is one end of a skill two hobbies share, or a workout measures it.
// Pure: the asking is server/claude.ts, the screen src/components/atlas.

import { charted, cleanName, hobbyOf, levelCount, levelName, NAME_MAX, PIECE_MAX, placeId, type Atlas, type Chart, type Hobby, type Redrawn } from "./atlas";

/** What may be said about a hobby in one go (a pasted course outline fits). */
export const ABOUT_MAX = 6000;

/** The places of a hobby that keep their names whatever is redrawn. */
export function keptPlaces(chart: Chart, atlas: Pick<Atlas, "proofs">, h: Hobby): Set<string> {
  const kept = new Set<string>();
  const here = (id: string) => id.startsWith(`${h.id}-`);
  for (const p of atlas.proofs) if (here(p.place)) kept.add(p.place);
  for (const s of chart.spans) for (const id of [s.a, s.b]) if (here(id)) kept.add(id);
  h.lines.forEach((l, line) => { if (l.form === "measured") l.places.forEach((_, level) => kept.add(placeId(h.id, line, level))); });
  return kept;
}

/** A hobby can be redrawn when something on it is still free to name. */
export function canRedraw(chart: Chart, atlas: Pick<Atlas, "proofs">, h: Hobby): boolean {
  return keptPlaces(chart, atlas, h).size < h.lines.length * levelCount(h);
}

export interface OutlineLine { name: string; keep: boolean; places: { name: string; keep: boolean }[] }
/** The hobby as it is handed over to be redrawn: every name as it stands, and which must stay. */
export interface Outline { hobby: string; levels: string[]; gatePiece: string; lines: OutlineLine[] }

export function outlineOf(chart: Chart, atlas: Pick<Atlas, "proofs">, h: Hobby): Outline {
  const kept = keptPlaces(chart, atlas, h);
  return {
    hobby: h.name,
    levels: Array.from({ length: levelCount(h) }, (_, level) => levelName(h, level)),
    gatePiece: h.gatePiece,
    lines: h.lines.map((l, line) => {
      const places = l.places.map((name, level) => ({ name, keep: kept.has(placeId(h.id, line, level)) }));
      // A line with a place that is yours keeps its own name too: the place was named for it.
      return { name: l.name, keep: places.some((p) => p.keep), places };
    }),
  };
}

/** Claude's answer fitted to the hobby: kept names put back, anything missing or repeated left as it was. Null when
 *  the answer isn't this hobby's shape, or changes nothing. */
export function fitRedrawn(chart: Chart, atlas: Pick<Atlas, "proofs">, h: Hobby, raw: unknown): Redrawn | null {
  const lines: unknown = raw && typeof raw === "object" ? (raw as { lines?: unknown }).lines : null;
  if (!Array.isArray(lines) || lines.length !== h.lines.length) return null;
  const before = outlineOf(chart, atlas, h);
  const taken = new Set(before.lines.flatMap((l) => l.places.filter((p) => p.keep).map((p) => p.name.toLowerCase())));
  const out: Redrawn = {
    gatePiece: cleanName((raw as { gatePiece?: unknown; gate_piece?: unknown }).gatePiece ?? (raw as { gate_piece?: unknown }).gate_piece, PIECE_MAX) || h.gatePiece,
    lines: before.lines.map((l, i) => {
      const r = lines[i] as { name?: unknown; places?: unknown } | null;
      const given: unknown[] = r && Array.isArray(r.places) ? r.places : [];
      return {
        name: l.keep ? l.name : (r ? cleanName(r.name, NAME_MAX) : "") || l.name,
        places: l.places.map((p, level) => {
          if (p.keep) return p.name;
          const name = cleanName(given[level], NAME_MAX);
          if (!name || taken.has(name.toLowerCase())) return p.name;
          taken.add(name.toLowerCase());
          return name;
        }),
      };
    }),
  };
  return changesOf(h, out).length ? out : null;
}

export interface NameChange { what: "line" | "place" | "gate"; id: string; level: number; was: string; now: string }
/** What a redrawn hobby would change, in the order the hobby is read: line by line, easiest place first. */
export function changesOf(h: Hobby, r: Redrawn): NameChange[] {
  const out: NameChange[] = [];
  h.lines.forEach((l, line) => {
    const to = r.lines[line];
    if (!to) return;
    if (to.name !== l.name) out.push({ what: "line", id: `${h.id}-${line}`, level: -1, was: l.name, now: to.name });
    l.places.forEach((was, level) => {
      const now = to.places[level];
      if (now !== undefined && now !== was) out.push({ what: "place", id: placeId(h.id, line, level), level, was, now });
    });
  });
  if (r.gatePiece !== h.gatePiece) out.push({ what: "gate", id: `${h.id}-gate`, level: -1, was: h.gatePiece, now: r.gatePiece });
  return out;
}

/** Keeps a redrawn hobby. The hobby must be the chart's, and the drawing its shape. */
export function redraw(chart: Chart, atlas: Atlas, hobby: string, r: Redrawn): Atlas {
  const h = hobbyOf(chart, hobby);
  if (!h || r.lines.length !== h.lines.length || r.lines.some((l) => l.places.length !== levelCount(h))) return atlas;
  return { ...atlas, charts: { ...atlas.charts, [hobby]: r } };
}

/** Back to the starting breakdown for a hobby, except the places that are yours by now: those keep the names they
 *  were proved under. `base` is the starting chart. */
export function unredraw(base: Chart, atlas: Atlas, hobby: string): Atlas {
  const h = hobbyOf(base, hobby), now = hobbyOf(charted(base, atlas.charts), hobby);
  if (!h || !now || !atlas.charts[hobby]) return atlas;
  const kept = keptPlaces(base, atlas, h);
  const lines = h.lines.map((l, line) => {
    const places = l.places.map((name, level) => (kept.has(placeId(hobby, line, level)) ? now.lines[line]?.places[level] ?? name : name));
    return { name: places.some((name, level) => name !== l.places[level]) ? now.lines[line]?.name ?? l.name : l.name, places };
  });
  const { [hobby]: _gone, ...rest } = atlas.charts;
  const back: Redrawn = { lines, gatePiece: h.gatePiece };
  return { ...atlas, charts: changesOf(h, back).length ? { ...rest, [hobby]: back } : rest };
}
