// The island. Every small skill is a place on it. Paths, places, finds, crossings, gates, mist and names are drawn
// here, over the painted land (./terrain). Returns SVG markup; every word that comes from the chart or from you goes
// through `esc`.
import { allPlaces, findFor, hash, hobbyCount, isletFound, levelCount, levelName, placeId, rng, type AtlasLook, type Chart, type Hobby, type PlaceState, type TimeOfDay } from "../domain/atlas";
import { CX, CY, RX, RY, P, R, smoothOpen, esc, go, marker, pill, DEFS, islandPath, riverX, type Mark, type Pt } from "./geom";
import { glyph } from "./finds";
import { WONDERS } from "./wonders";
import { angleOf, lookOf } from "./look";

const n1 = (v: number) => v.toFixed(1);
const F0 = 0.3, F1 = 0.9, SPREAD = 15;
const ROW_Y = [640, 712, 784, 856];
const ROW_LAKE: Pt[] = [[600, 540], [556, 512], [650, 514]];
const ROW_OFF = [0, -27, 27];
const BOATHOUSE: Pt = [532, 494];
const STATE_WORD: Record<Mark, string> = { P: "proven", F: "mist creeping back", T: "today", X: "next up", N: "under the mist" };
/** How a place's state is drawn. */
export const markOf = (s: PlaceState): Mark => (s === "proven" ? "P" : s === "fading" ? "F" : s === "tonight" ? "T" : s === "next" ? "X" : "N");

// ---------- where things sit
const df = (h: Hobby) => (F1 - F0) / Math.max(1, levelCount(h) - 1);
function lineAngle(h: Hobby, li: number, f: number) {
  const n = h.lines.length;
  const k = n < 2 ? 0 : (li - (n - 1) / 2) / ((n - 1) / 2);
  return angleOf(h.id) + k * SPREAD * Math.min(1, (f - 0.18) / 0.2);
}
// A point on one line of a hobby, at a level position t (whole numbers are places; in between is path).
function at(h: Hobby, li: number, t: number): Pt {
  if (h.water) {
    const [lx, ly] = ROW_LAKE[li % ROW_LAKE.length] as Pt, off = ROW_OFF[li % ROW_OFF.length] ?? 0;
    if (t <= 0) { const k = Math.max(0, t + 1); return [BOATHOUSE[0] + (lx - BOATHOUSE[0]) * k, BOATHOUSE[1] + (ly - BOATHOUSE[1]) * k]; }
    if (t <= 1) { const y = ly + ((ROW_Y[0] ?? 640) - ly) * t, k = t * t * (3 - 2 * t); return [lx + (riverX(y) + off - lx) * k, y]; }
    const i = Math.min(Math.floor(t), ROW_Y.length - 1), y0 = ROW_Y[i - 1] ?? 640, y = y0 + ((ROW_Y[i] ?? y0) - y0) * (t - i);
    return [riverX(y) + off, y];
  }
  const f = F0 + t * df(h);
  return P(lineAngle(h, li, f), f, 7 * Math.sin(f * 9 + lookOf(h.id).phase + li * 1.7));
}
export const placeXY = (h: Hobby, li: number, lv: number): Pt => at(h, li, lv);
const headT = (h: Hobby) => (h.water ? -1 : (0.215 - F0) / df(h));
function pathBetween(h: Hobby, li: number, t0: number, t1: number) {
  const pts: Pt[] = [], steps = Math.max(2, Math.ceil((t1 - t0) * 5));
  for (let i = 0; i <= steps; i++) pts.push(at(h, li, t0 + ((t1 - t0) * i) / steps));
  return smoothOpen(pts);
}
// Where a place's hidden find sits: beside the path, on the way to the next place.
function findXY(h: Hobby, li: number, lv: number) {
  const last = lv === levelCount(h) - 1;
  const t = last ? lv + 0.3 : lv + 0.5;
  const a = at(h, li, t), b = at(h, li, t + 0.05);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
  const side = h.water ? (li === 1 ? -1 : 1) : 1;
  const gap = h.water ? (li === 0 ? 0 : 19) : 13;
  const over = at(h, Math.min(li + 1, h.lines.length - 1), t);
  const room = h.water ? 30 : Math.hypot(over[0] - a[0], over[1] - a[1]) || 40;
  return { x: a[0] + nx * gap * side, y: a[1] + ny * gap * side - 2, scale: Math.max(0.72, Math.min(1.1, room / 30)) };
}

// ---------- mist: the island is cut into one patch per place, and each patch has its own mist
const cellCache = new Map<string, Record<string, string>>();
function cells(chart: Chart, seed: number): Record<string, string> {
  const key = `${seed}:${chart.hobbies.map((h) => `${h.id}${h.lines.length}x${levelCount(h)}`).join()}`;
  const kept = cellCache.get(key);
  if (kept) return kept;
  const sites: [number, number, string][] = [], parts: Record<string, string[]> = {};
  for (const p of allPlaces(chart)) { const [x, y] = placeXY(p.hobby, p.line, p.level); sites.push([x, y, p.id]); parts[p.id] = []; }
  const rnd = rng(seed * 31 + 5), step = 27;
  for (let row = 0, y = 40; y < 995; y += step * 0.866, row++) {
    for (let x = 14 + (row % 2) * (step / 2); x < 1232; x += step) {
      const dx = (x - CX) / RX, dy = (y - CY) / RY;
      const f = Math.hypot(dx, dy) / R((Math.atan2(dx, -dy) * 180) / Math.PI);
      if (f > 1.1 || f < 0.255) continue;
      let best = "", bd = 1e9;
      for (const s of sites) { const d = (s[0] - x) ** 2 + (s[1] - y) ** 2; if (d < bd) { bd = d; best = s[2]; } }
      parts[best]?.push(`<circle cx="${n1(x + (rnd() - 0.5) * 9)}" cy="${n1(y + (rnd() - 0.5) * 9)}" r="${n1(21 + rnd() * 7)}"/>`);
    }
  }
  const out = Object.fromEntries(Object.entries(parts).map(([id, list]) => [id, list.join("")]));
  cellCache.set(key, out);
  return out;
}
const THICK = 0.97, PLANNED = 0.8, THIN = 0.45;

// ---------- small drawings
function pennant(x: number, y: number) {
  return `<g transform="translate(${n1(x)} ${n1(y)})"><path d="M0 6V-14" stroke="#23263a" stroke-width="1.8" stroke-linecap="round"/><path d="M0 -14l11 4l-11 4z" fill="#ffc928" stroke="#23263a" stroke-width="1.3" stroke-linejoin="round"/></g>`;
}
function crossingArt(p1: Pt, p2: Pt, built: boolean): { body: string; q: Pt } {
  const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
  const ox = mx - CX, oy = my - CY, ol = Math.hypot(ox, oy) || 1;
  const cx = mx + (ox / ol) * 14, cy = my + (oy / ol) * 14;
  const qx = 0.25 * p1[0] + 0.5 * cx + 0.25 * p2[0], qy = 0.25 * p1[1] + 0.5 * cy + 0.25 * p2[1];
  const d = `M${n1(p1[0])} ${n1(p1[1])}Q${n1(cx)} ${n1(cy)} ${n1(p2[0])} ${n1(p2[1])}`;
  let body = built
    ? `<path d="${d}" fill="none" stroke="#23263a" stroke-width="7.5" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#fff6dc" stroke-width="4.5" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#23263a" stroke-width="1" stroke-dasharray="1 5"/>`
    : `<path d="${d}" fill="none" stroke="#23263a" stroke-width="2.2" stroke-dasharray="4 5" opacity="0.75"/>`;
  body += `<rect x="${n1(qx - 5.5)}" y="${n1(qy - 5.5)}" width="11" height="11" rx="1.5" transform="rotate(45 ${n1(qx)} ${n1(qy)})" fill="${built ? '#ffd45e' : '#e8ebe3'}" stroke="#23263a" stroke-width="2"${built ? '' : ' stroke-dasharray="3 2"'}/>`;
  return { body, q: [qx, qy] };
}
function islet(x: number, y: number, found: boolean, extra: string) {
  if (!found) {
    return `<g ${extra}><g fill="#dfe8e4" opacity="0.8" filter="url(#f-soft)"><ellipse cx="${x - 14}" cy="${y}" rx="36" ry="18"/><ellipse cx="${x + 16}" cy="${y - 8}" rx="30" ry="16"/><ellipse cx="${x + 6}" cy="${y + 10}" rx="34" ry="14"/></g><circle cx="${x}" cy="${y}" r="10" fill="#23263a" stroke="#ffd45e" stroke-width="1.6"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="#ffd45e">?</text></g>`;
  }
  return `<g ${extra}><ellipse cx="${x}" cy="${y + 4}" rx="44" ry="20" fill="#7cc4c8" opacity="0.5" filter="url(#f-b6)"/><path d="M${x - 34} ${y + 4}q6 -18 30 -16q30 -2 38 14q-4 12 -34 12q-30 0 -34 -10z" fill="#efe0b4" stroke="#3b4a36" stroke-width="1.3"/><path d="M${x - 22} ${y + 2}q8 -10 22 -9q20 0 24 9q-6 6 -24 6q-18 0 -22 -6z" fill="#a9c77c"/><path d="M${x - 8} ${y + 2}q2 -14 -2 -24" fill="none" stroke="#4a3320" stroke-width="2.2" stroke-linecap="round"/><path d="M${x - 10} ${y - 22}q-12 -4 -16 4M${x - 10} ${y - 22}q4 -10 14 -6M${x - 10} ${y - 22}q-10 -10 -18 -6M${x - 10} ${y - 22}q12 0 14 8" fill="none" stroke="#2f6a3a" stroke-width="3" stroke-linecap="round"/><path d="M${x + 6} ${y + 2}v-9l7 -5l7 5v9z" fill="#c59f6c" stroke="#23263a" stroke-width="1.3" stroke-linejoin="round"/><path d="M${x + 20} ${y - 8}v-14l9 3.5l-9 3.5" fill="#c8433e" stroke="#23263a" stroke-width="1.2" stroke-linejoin="round"/>${pill(x, y + 34, "Drifter’s Islet", { size: 11.5, h: 20, fill: '#23263a', color: '#ffd45e' })}</g>`;
}

// ---------- the view
export interface IslandView {
  look: AtlasLook;
  time: TimeOfDay;
  /** Looking under the mist for a moment. */
  peek: boolean;
  /** Patches whose mist has just changed, to lift on this look at the island: how thick it was. */
  fresh: Record<string, "thick" | "thin">;
  /** Crossings and a gate that have just appeared. */
  freshSpans: string[];
  freshGate: string | null;
  freshIslet: boolean;
  /** Places to uncover again, in order (the year's replay); null for a calm look. */
  replay: string[] | null;
  /** Drawn for the poster: no lantern flag, no hints. */
  poster?: boolean;
}

export function renderAtlas(v: IslandView): string {
  const { look } = v, { chart, atlas } = look, seed = atlas.seed;
  const mist = cells(chart, seed);
  const st = (h: Hobby, li: number, lv: number): Mark => markOf(look.state(placeId(h.id, li, lv)));
  const found = (s: Mark) => s === "P" || s === "F";
  let regions = "", midMarks = "", topMarks = "", shades = "", gatesArt = "", halos = "", lampDots = "", thin = "", thick = "", planned = "", lifts = "", teasers = "", labels = "";
  const obstacles: Pt[] = [];
  const replay = new Set(v.replay ?? []);

  for (const h of chart.hobbies) {
    const n = levelCount(h), L = h.lines.length, water = !!h.water, col = lookOf(h.id).col;
    const c = hobbyCount(look, h);
    let own = "", contours = "", findsArt = "", extras = "", bloom = "";
    const inBloom = atlas.focus.includes(h.id);
    const r = water ? 4.6 : 5;

    // a gold contour and a pennant for every level where all the lines have proof: a lookout
    for (let lv = 1; lv < n; lv++) {
      if (!look.levelDone(h, lv)) continue;
      const pts = h.lines.map((_, li) => placeXY(h, li, lv));
      if (water) pts.sort((a, b) => a[0] - b[0]);
      contours += `<path d="${smoothOpen(pts)}" fill="none" stroke="#ffc928" stroke-width="2.2" stroke-dasharray="2 4.5" stroke-linecap="round"/>`;
      const a = pts[L - 1], b = pts[L - 2];
      if (!water && a && b) { const k = 15 / (Math.hypot(a[0] - b[0], a[1] - b[1]) || 1); extras += pennant(a[0] + (a[0] - b[0]) * k, a[1] + (a[1] - b[1]) * k); }
    }

    h.lines.forEach((_, li) => {
      let lastPlanned = -1, lastFound = -1;
      for (let lv = 0; lv < n; lv++) { if (look.charted(placeId(h.id, li, lv))) lastPlanned = lv; if (found(st(h, li, lv))) lastFound = lv; }
      // the proven stretch of the path, then a dotted stretch as far as the plan reaches
      const d = pathBetween(h, li, headT(h), Math.max(lastFound, 0));
      own += `<path class="casing" d="${d}" fill="none" stroke="#fff6dc" stroke-width="6.4" stroke-linecap="round"/><path class="trail" d="${d}" fill="none" stroke="${col}" stroke-width="3.4" stroke-linecap="round"/>`;
      if (lastPlanned > lastFound) topMarks += `<path class="ahead" data-h="${h.id}" d="${pathBetween(h, li, Math.max(lastFound, 0), lastPlanned)}" fill="none" stroke="${col}" stroke-width="2.6" stroke-dasharray="1 6.5" stroke-linecap="round" opacity="0.85" pointer-events="none"/>`;

      for (let lv = 0; lv < n; lv++) {
        const id = placeId(h.id, li, lv), s = st(h, li, lv), [x, y] = placeXY(h, li, lv);
        obstacles.push([x, y]);
        const isPlanned = look.charted(id);
        const place = { hobby: h, line: li, level: lv, id, name: h.lines[li]?.places[lv] ?? "", form: h.lines[li]?.form ?? "made" };
        const find = findFor(seed, place);
        const fresh = v.fresh[id];

        // mist over this place's patch
        const patch = mist[id] ?? "";
        if (s === "N") { if (isPlanned) planned += patch; else thick += patch; }
        else if (s !== "P") thin += patch;
        if (fresh && s !== "N") lifts += `<g class="isl-lift" style="--o:${fresh === "thick" ? (s === "P" ? PLANNED : PLANNED - THIN) : THIN};--d:${fresh === "thick" && s === "P" ? 0.5 : 0.7}s" fill="#eef2ea" filter="url(#f-soft)">${patch}</g>`;

        if (found(s) || s === 'T') { halos += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${s === 'T' ? 13 : 8}"/>`; lampDots += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${s === 'T' ? 3 : 2.1}"/>`; }
        if (inBloom && found(s)) { // hobbies in focus are in bloom round every place they have cleared
          const br = rng(hash(id) + 7);
          for (let k = 0; k < 6; k++) {
            const a = br() * 6.283, dist = 11 + br() * 14, bx = n1(x + Math.cos(a) * dist), by = n1(y + Math.sin(a) * dist * 0.8);
            bloom += `<circle cx="${bx}" cy="${by}" r="2.5" fill="${['#f6b7cf', '#fff6dc', '#ffd45e', '#f4a7c0'][k % 4]}" stroke="#fff" stroke-width="0.6"/><circle cx="${bx}" cy="${by}" r="0.9" fill="#d9801a"/>`;
          }
        }
        if (s === "N" && !isPlanned) continue; // nothing is charted this far out yet
        let tip = `${place.name} · ${STATE_WORD[s]}`;
        if (find && found(s)) tip += ` · ${find.name} found here`;
        else if (find && (s === "X" || s === "T")) tip += " · something is hidden here";
        const g = `<g class="isl-pl" data-go="${id}" data-h="${h.id}" data-tip="${esc(tip)}"><circle cx="${n1(x)}" cy="${n1(y)}" r="10" fill="transparent"/>${marker(x, y, s, col, r)}</g>`;
        if (s === "P") own += g; else if (s === "N") topMarks += g; else midMarks += g;

        if (find) {
          const q = findXY(h, li, lv);
          if (found(s)) {
            const art = glyph(find.type, q.x, q.y, q.scale, `data-go="${id}" data-tip="${esc(`${find.name} · found at ${place.name}`)}"`);
            findsArt += fresh || replay.has(id) ? `<g class="isl-pop" data-pop="${id}"${fresh ? ' style="--d:1.5s"' : ""}>${art}</g>` : art;
          } else if ((s === "X" || s === "T") && !v.poster) {
            teasers += `<g data-go="${id}" data-tip="${esc(`Something is hidden at ${place.name}`)}"><circle cx="${n1(q.x)}" cy="${n1(q.y)}" r="6.5" fill="#23263a" stroke="#ffd45e" stroke-width="1.2"/><text x="${n1(q.x)}" y="${n1(q.y + 3.8)}" text-anchor="middle" font-size="12" font-weight="700" fill="#ffd45e">?</text></g>`;
          }
        }
      }
    });

    // gates: a wall across every line at the end of the furthest open level, with one door in it
    {
      const wallAt = (t: number): Pt[] => {
        const pts = h.lines.map((_, li) => at(h, li, t));
        if (water) pts.sort((a, b) => a[0] - b[0]);
        const ext = (a: Pt, b: Pt): Pt => { const k = 13 / (Math.hypot(a[0] - b[0], a[1] - b[1]) || 1); return [a[0] + (a[0] - b[0]) * k, a[1] + (a[1] - b[1]) * k]; };
        const first = pts[0], second = pts[1], last = pts[L - 1], before = pts[L - 2];
        return first && second && last && before ? [ext(first, second), ...pts, ext(last, before)] : pts;
      };
      const mid = (pts: Pt[]): Pt => { const a = pts[Math.floor((pts.length - 1) / 2)] ?? [0, 0], b = pts[Math.ceil((pts.length - 1) / 2)] ?? a; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
      const gate = look.gate(h);
      if (gate) {
        const pts = wallAt(gate.level + 0.5), d = smoothOpen(pts), [dx, dy] = mid(pts);
        const lvl = levelName(h, gate.level + 1).toLowerCase();
        gatesArt += `<g data-go="${h.id}-gate" data-tip="${esc(`The gate of ${lvl} · ${gate.reach ? 'in reach. One finished piece opens it' : 'one finished piece opens it'}`)}"><path d="${d}" fill="none" stroke="#23263a" stroke-width="6.4" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#e6dfcb" stroke-width="3.8" stroke-dasharray="10 1.4"/>${gate.reach ? `<circle cx="${n1(dx)}" cy="${n1(dy - 2)}" r="16" fill="none" stroke="#ffd45e" stroke-width="3.2"/>` : ''}<g transform="translate(${n1(dx)} ${n1(dy)})"><path d="M-8.5 7V-3a8.5 8.5 0 0 1 17 0V7z" fill="#7a4a21" stroke="#23263a" stroke-width="1.7" stroke-linejoin="round"/><path d="M0 -11.5V7" stroke="#23263a" stroke-width="1.2"/><circle cx="-2.6" cy="0" r="1.1" fill="#ffd45e"/><circle cx="2.6" cy="0" r="1.1" fill="#ffd45e"/></g></g>`;
      }
      const passed = (gate ? gate.level : n - 1) - 1; // the gate most recently opened stays as an open arch
      if (passed >= 0) {
        const [ox, oy] = mid(wallAt(passed + 0.5));
        extras += `<g transform="translate(${n1(ox)} ${n1(oy)})"${v.freshGate === h.id ? ' class="isl-fadein" style="--d:0.8s"' : ''} data-tip="${esc(`The gate of ${levelName(h, passed + 1).toLowerCase()} · open`)}"><path d="M-8 7V-3a8 8 0 0 1 16 0V7" fill="none" stroke="#23263a" stroke-width="6" stroke-linecap="round"/><path d="M-8 7V-3a8 8 0 0 1 16 0V7" fill="none" stroke="#e6dfcb" stroke-width="3.2" stroke-linecap="round"/><path d="M-2.4 -12.5h4.8l-2.4 4z" fill="#ffd45e" stroke="#23263a" stroke-width="0.9"/></g>`;
      }
    }

    // the wonder at the far end: in full under the mist, and as a shadow on top of it until the hobby is complete
    {
      const art = WONDERS[h.id]?.art ?? "", [wx, wy] = water ? [riverX(916), 912] : P(angleOf(h.id), 0.985);
      const whole = look.levelDone(h, n - 1);
      const tf = `transform="translate(${n1(wx)} ${n1(wy - 8)}) scale(1.05)"`;
      extras += `<g ${tf} data-tip="${esc(`${h.wonder} · the far end of ${h.name}`)}" filter="url(#f-shadow)">${art}</g>`;
      if (!whole) shades += `<g ${tf} filter="url(#f-sil)" data-go="${h.id}" data-tip="${esc(`Something large stands at the far end of ${h.name}. It shows when every line gets there.`)}">${art}</g>`;
      for (const dx of [-30, 0, 30]) for (const dy of [-46, -10, 20]) obstacles.push([wx + dx, wy + dy]);
    }

    let hit: string;
    if (water) {
      const rv: Pt[] = []; for (let y = 566; y <= 940; y += 34) rv.push([riverX(y), y]);
      hit = `<ellipse cx="${CX}" cy="${CY}" rx="100" ry="66" fill="transparent"/><path d="${smoothOpen(rv)}" fill="none" stroke="transparent" stroke-width="70"/>`;
    } else {
      const c0 = P(angleOf(h.id), 0.62);
      hit = `<ellipse cx="${n1(c0[0])}" cy="${n1(c0[1])}" rx="150" ry="128" fill="transparent"/>`;
    }
    const label = `${h.name}, ${h.region}. ${c.found} of ${c.total} places found. Open.`;
    regions += `<g class="isl-reg" data-h="${h.id}" ${go(h.id, label)}>${hit}${contours}${bloom}${own}${extras}${findsArt}</g>`;
  }

  // replay: every place in it gets its mist back for a moment, then loses it in the order it was proven
  let popStyle = "";
  (v.replay ?? []).forEach((id, i) => {
    const d = 0.4 + i * 0.075;
    lifts += `<g class="isl-lift" style="--o:${THICK};--d:${d.toFixed(2)}s" fill="#eef2ea" filter="url(#f-soft)">${mist[id] ?? ""}</g>`;
    popStyle += `[data-pop="${id}"]{--d:${(d + 1.1).toFixed(2)}s}`;
  });

  // crossings between hobbies that share a skill
  let spansBelow = "", spansAbove = "";
  const places = new Map(allPlaces(chart).map((p) => [p.id, p]));
  for (const span of chart.spans) {
    const pa = places.get(span.a), pb = places.get(span.b);
    if (!pa || !pb) continue;
    const built = look.spanBuilt(span);
    const art = crossingArt(placeXY(pa.hobby, pa.line, pa.level), placeXY(pb.hobby, pb.line, pb.level), built);
    const tip = built ? `${span.label} counts in both hobbies` : `${span.label} is the same skill in both hobbies: proof at either end clears both`;
    const g = `<g data-tip="${esc(tip)}"${built && v.freshSpans.includes(span.label) ? ' class="isl-fadein" style="--d:1.2s"' : ""}>${art.body}</g>`;
    if (built) spansBelow += g; else spansAbove += g;
    obstacles.push(art.q);
  }

  const [lx, ly] = P(74, 0.99);
  obstacles.push([lx, ly - 20], [lx + 50, ly - 30], [lx + 110, ly - 32]);
  // name plates, set just off the coast wherever there is room
  const taken: [number, number, number, number][] = [[1116, 44, 1222, 150], [56, 868, 140, 936], [1122, 206, 1214, 256]];
  const isletAt: Pt = (() => { const p = P(125, 1.22); return [Math.min(p[0], 1166), Math.min(p[1], 930)] as Pt; })();
  taken.push([isletAt[0] - 56, isletAt[1] - 40, isletAt[0] + 56, isletAt[1] + 48]);
  const free = (x0: number, y0: number, x1: number, y1: number) => !taken.some((t) => x0 < t[2] && x1 > t[0] && y0 < t[3] && y1 > t[1]) && !obstacles.some((o) => o[0] > x0 - 10 && o[0] < x1 + 10 && o[1] > y0 - 10 && o[1] < y1 + 10);
  for (const h of chart.hobbies) {
    const c = hobbyCount(look, h), water = !!h.water, col = lookOf(h.id).col;
    const sub = `${h.name} · ${c.found} of ${c.total}`;
    const w = Math.max(h.region.length * 8.6, sub.length * 6.3) + 26, hh = 42, inFocus = atlas.focus.includes(h.id);
    const tries: Pt[] = [];
    if (water) for (const dy of [0, -10]) for (const dx of [0, -100, 100, -150, 150]) tries.push([riverX(950) + dx, 966 + dy]);
    else for (const f of [1.05, 1.1, 1.15, 1.2, 1.0]) for (const da of [0, -6, 6, -12, 12, -18, 18]) tries.push(P(angleOf(h.id) + da, f));
    let spot: Pt | null = null;
    for (const t of tries) {
      const x = Math.min(Math.max(t[0], w / 2 + 8), 1232 - w / 2), y = Math.min(Math.max(t[1], hh / 2 + (inFocus ? 28 : 8)), 992 - hh / 2);
      spot ??= [x, y];
      if (free(x - w / 2, y - hh / 2 - (inFocus ? 20 : 0), x + w / 2, y + hh / 2)) { spot = [x, y]; break; }
    }
    const [x, y] = spot ?? [CX, CY];
    taken.push([x - w / 2, y - hh / 2 - (inFocus ? 20 : 0), x + w / 2, y + hh / 2]);
    const focus = inFocus ? `<rect x="${n1(x - 36)}" y="${n1(y - hh / 2 - 17)}" width="72" height="20" rx="10" fill="#ffd45e"/><text x="${n1(x)}" y="${n1(y - hh / 2 - 3)}" text-anchor="middle" font-size="12" font-weight="700" fill="#23263a">In focus</text>` : "";
    labels += `<g class="isl-name" data-h="${h.id}" data-go="${h.id}" aria-hidden="true">${focus}<rect x="${n1(x - w / 2)}" y="${n1(y - hh / 2)}" width="${n1(w)}" height="${hh}" rx="8" fill="#0d1a28" fill-opacity="0.9" stroke="${col === "#23263a" ? "#8b93c9" : col}" stroke-width="2"/><text class="isl-display" x="${n1(x)}" y="${n1(y - 2.5)}" text-anchor="middle" font-weight="700" font-size="15" fill="#fff6dc">${esc(h.region)}</text><text x="${n1(x)}" y="${n1(y + 13.5)}" text-anchor="middle" font-size="12" fill="#fff6dc" opacity="0.88">${esc(sub)}</text></g>`;
  }

  // today's lantern gets a flag
  const lit = v.poster ? undefined : allPlaces(chart).find((p) => look.state(p.id) === "tonight");
  if (lit) {
    const p = placeXY(lit.hobby, lit.line, lit.level);
    const text = `Today: ${lit.name}`;
    const tw = text.length * 7 + 22;
    labels += `<g filter="url(#f-shadow)" data-go="${lit.id}" class="isl-flag" tabindex="0" role="link" aria-label="${esc(text)}. Open this place."><path d="M${n1(p[0] - 9)} ${n1(p[1] - 9)}l-14 -16" stroke="#23263a" stroke-width="1.8"/><rect x="${n1(p[0] - 22 - tw)}" y="${n1(p[1] - 48)}" width="${n1(tw)}" height="24" rx="12" fill="#23263a"/><text x="${n1(p[0] - 22 - tw / 2)}" y="${n1(p[1] - 31.5)}" text-anchor="middle" font-size="13" font-weight="700" fill="#ffd45e">${esc(text)}</text></g>`;
  }

  // the rare find, out at sea
  const isletArt = isletFound(atlas)
    ? islet(isletAt[0], isletAt[1], true, `data-tip="Drifter’s Islet · a rare find, for three pieces of proof in one day"${v.freshIslet ? ' class="isl-fadein" style="--d:1.6s"' : ""}`)
    : v.poster ? "" : islet(isletAt[0], isletAt[1], false, 'data-tip="Something is out here. It shows after three pieces of proof in one day."');

  const lighthouse = `<g transform="translate(${n1(lx)} ${n1(ly)})" pointer-events="none"><path d="M0 -32L150 -58L150 -6z" fill="url(#g-beam)"/><path d="M-6 0l2 -28h8l2 28z" fill="#fffdf6" stroke="#23263a" stroke-width="1.6" stroke-linejoin="round"/><path d="M-5 -10h10M-4.4 -19h8.8" stroke="#c8433e" stroke-width="4"/><rect x="-5" y="-36" width="10" height="8" fill="#ffd45e" stroke="#23263a" stroke-width="1.6"/><path d="M-7 -36l7 -7l7 7z" fill="#23263a"/></g>`;

  // the sky: the island follows the real time of day
  let sky = "";
  if (v.time === "night") {
    const sr = rng(seed * 13 + 3);
    let stars = "";
    for (let i = 0; i < 90; i++) { const x = sr() * 1240, y = sr() * 1000, dx = (x - CX) / RX, dy = (y - CY) / RY; if (dx * dx + dy * dy > 1.5) stars += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(0.6 + sr() * 0.9)}"/>`; }
    sky = `<g pointer-events="none"><rect width="1240" height="1000" fill="#0a1238" opacity="0.46"/><g fill="#fff6dc" opacity="0.8">${stars}</g><g fill="#ffc95e" opacity="0.6" filter="url(#f-b6)">${halos}</g><g fill="#fff1c2">${lampDots}</g></g>`;
  } else if (v.time === "dusk" || v.time === "dawn") {
    sky = `<rect width="1240" height="1000" fill="url(#g-${v.time})" pointer-events="none"/>`;
  }

  return `<svg viewBox="0 0 1240 1000" role="group" aria-label="The island. Each hobby is a region you can open, and each dot is one small skill.">
<defs>${DEFS}<linearGradient id="g-dusk" x1="0" y1="0.2" x2="1" y2="0.8"><stop offset="0" stop-color="#ff8a4e" stop-opacity="0.34"/><stop offset="0.5" stop-color="#c2577a" stop-opacity="0.22"/><stop offset="1" stop-color="#2a2660" stop-opacity="0.42"/></linearGradient><linearGradient id="g-dawn" x1="0" y1="0.8" x2="1" y2="0.2"><stop offset="0" stop-color="#6f8fc8" stop-opacity="0.26"/><stop offset="0.6" stop-color="#f2b6c0" stop-opacity="0.16"/><stop offset="1" stop-color="#ffd08a" stop-opacity="0.36"/></linearGradient><mask id="m-isle" maskUnits="userSpaceOnUse" x="0" y="0" width="1240" height="1000"><path d="${islandPath()}" fill="#fff" stroke="#fff" stroke-width="44" stroke-linejoin="round" filter="url(#f-b6)"/></mask>${popStyle ? `<style>${popStyle}</style>` : ''}</defs>
<ellipse cx="${CX}" cy="${CY}" rx="${0.2 * RX + 12}" ry="${0.2 * RY + 10}" fill="none" stroke="#fff6dc" stroke-width="2.4" stroke-dasharray="2 6" stroke-linecap="round" opacity="0.9" pointer-events="none"/>
${spansBelow}${regions}
<g class="isl-mist${v.peek ? " peek" : ""}" mask="url(#m-isle)" pointer-events="none"><g fill="#eef2ea" opacity="${THIN}" filter="url(#f-wisp)">${thin}</g></g>
${midMarks}
<g class="isl-mist${v.peek ? " peek" : ""}" mask="url(#m-isle)" pointer-events="none"><g fill="#e9efec" opacity="${PLANNED}" filter="url(#f-mist)">${planned}</g><g fill="#f1f4ee" opacity="${THICK}" filter="url(#f-mist)">${thick}</g>${lifts}</g>
${sky}<g class="isl-shade${v.peek ? " peek" : ""}">${shades}</g>
${spansAbove}${topMarks}${gatesArt}${v.poster ? "" : teasers}${lighthouse}${isletArt}${labels}
</svg>`;
}
