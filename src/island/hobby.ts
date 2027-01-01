// Inside one hobby: a stepped hill, one tier per level, with the hobby's lines climbing it like a transit map.
import { hash, levelCount, levelName, placeId, placeOf, rng, type AtlasLook, type Hobby } from "../domain/atlas";
import { smoothOpen, esc, go, marker, DEFS, type Mark, type Pt } from "./geom";
import { markOf } from "./atlas";
import { LINE_COLS, lookOf } from "./look";

const n1 = (v: number) => v.toFixed(1);
interface Tier { w: number; y: number; ry: number; h: number; stripTop: number; stripBot: number }
const CXH = 600;

// Tier geometry, bottom to top, sized so the top tier always lands near the same height.
function tiers(n: number): Tier[] {
  const shrink = Math.max(0.8, Math.pow(0.4, 1 / (n - 1)));
  let best: Tier[] = [];
  for (let k = 1.9; k >= 0.6; k -= 0.02) {
    const lv: Tier[] = [];
    let w = 560, y = 850, h = 40 * Math.min(k, 1.5);
    for (let i = 0; i < n; i++) {
      const ry = w * 0.16;
      lv.push({ w, y, ry, h, stripTop: 0, stripBot: 0 });
      const nw = w * shrink, nry = nw * 0.16, gap = Math.max(34, (70 - i * 5.2) * k), nh = h * 0.955;
      y = y + ry - gap - nry - nh;
      w = nw; h = nh;
    }
    best = lv;
    if ((lv[n - 1]?.y ?? 0) >= 262) break;
  }
  best.forEach((t, i) => {
    const up = best[i + 1];
    t.stripTop = up ? up.y + up.h + up.ry : t.y - t.ry * 0.2;
    t.stripBot = t.y + t.ry;
  });
  return best;
}

function offsets(lines: number): number[] {
  if (lines === 2) return [-0.4, 0.4];
  if (lines === 3) return [-0.56, 0, 0.56];
  if (lines === 4) return [-0.58, -0.2, 0.2, 0.58];
  return Array.from({ length: lines }, (_, i) => (lines < 2 ? 0 : -0.58 + (1.16 * i) / (lines - 1)));
}

const WORD: Record<Mark, string> = { P: 'proven', F: 'mist creeping back', T: 'today', X: 'next up', N: 'under the mist' };

// What the wall of each tier is built from, so every hobby's hill has its own character.
function wallMotif(motif: string, L: Tier, i: number, rnd: () => number) {
  const { w, y, ry, h } = L, x0 = CXH - w;
  const arc = (x: number) => y + ry * Math.sqrt(Math.max(0, 1 - ((x - CXH) / w) ** 2));
  let a = '', b = '';
  if (motif === 'keys') {
    const kw = Math.max(9, 17 - i * 0.9), n = Math.floor((2 * w) / kw);
    for (let k = 1; k < n; k++) {
      const x = x0 + (k * 2 * w) / n;
      if (Math.abs((x - CXH) / w) > 0.985) continue;
      a += `M${n1(x)} ${n1(arc(x))}v${n1(h)}`;
      if ([1, 2, 4, 5, 6].includes(k % 7)) b += `M${n1(x - kw * 0.3)} ${n1(arc(x) - 0.2)}h${n1(kw * 0.6)}v${n1(h * 0.58)}h${n1(-kw * 0.6)}z`;
    }
    return `<path d="${a}" stroke="#8d8672" stroke-width="0.8" fill="none"/><path d="${b}" fill="#23263a"/>`;
  }
  if (motif === 'spines') {
    const cols = ['#c8433e', '#e8d9ae', '#2f6fb0', '#d9801a', '#4f8650', '#8e3b6d', '#f3e6c6'];
    let s = '', x = x0 + w * 0.03;
    while (x < CXH + w * 0.97) {
      const bw = 7 + rnd() * 9, bh = h * (0.62 + rnd() * 0.32);
      const xm = x + bw / 2;
      if (Math.abs((xm - CXH) / w) < 0.985) s += `<rect x="${n1(x)}" y="${n1(arc(xm) + h - bh - 2)}" width="${n1(bw - 1.2)}" height="${n1(bh)}" fill="${cols[Math.floor(rnd() * cols.length)]}"/>`;
      x += bw;
    }
    return s;
  }
  if (motif === 'bars') {
    let s = '';
    for (let x = x0 + w * 0.03; x < CXH + w * 0.97; x += 9) {
      const bh = h * (0.2 + 0.7 * rnd());
      s += `<rect x="${n1(x)}" y="${n1(arc(x + 3) + h - bh - 2)}" width="5.5" height="${n1(bh)}" rx="1.5" fill="${rnd() < 0.2 ? '#ffd45e' : '#cdbff0'}" opacity="0.9"/>`;
    }
    return s;
  }
  if (motif === 'pixels') {
    const cols = ['#b83280', '#f2c14e', '#3fa7a0', '#e9795d', '#6d3fc4', '#fff6dc'];
    let s = '';
    const px = 9;
    for (let x = x0 + w * 0.03; x < CXH + w * 0.97; x += px + 2) for (let r = 0; r * (px + 2) < h - px; r++) {
      if (rnd() < 0.45) s += `<rect x="${n1(x)}" y="${n1(arc(x + 4) + 3 + r * (px + 2))}" width="${px}" height="${px}" fill="${cols[Math.floor(rnd() * cols.length)]}"/>`;
    }
    return s;
  }
  if (motif === 'waves') {
    let d = '';
    for (let r = 0; r < 3; r++) for (let x = x0 + w * 0.04 + (r % 2) * 9; x < CXH + w * 0.94; x += 22) d += `M${n1(x)} ${n1(arc(x + 6) + 7 + (r * h) / 3.4)}q4.5 -5 9 0t9 0`;
    return `<path d="${d}" fill="none" stroke="#bfe6ef" stroke-width="1.4" stroke-linecap="round" opacity="0.8"/>`;
  }
  if (motif === 'rows') {
    let d = '';
    for (let x = x0 + w * 0.03; x < CXH + w * 0.97; x += 12) d += `M${n1(x)} ${n1(arc(x) + 2)}v${n1(h - 3)}`;
    let s = `<path d="${d}" stroke="#8a733a" stroke-width="1" opacity="0.6" fill="none"/>`;
    for (let x = x0 + w * 0.05; x < CXH + w * 0.95; x += 24) s += `<circle cx="${n1(x)}" cy="${n1(arc(x) + h * 0.5)}" r="3.4" fill="${rnd() < 0.5 ? '#c8433e' : '#d9801a'}"/>`;
    return s;
  }
  // chalk and rock: layered strata
  let d = '';
  const tilt = motif === 'chalk' ? 7 : 0;
  for (let r = 1; r < 4; r++) for (let x = x0 + w * 0.03; x < CXH + w * 0.95; x += 40) {
    const len = 14 + rnd() * 22;
    d += `M${n1(x + rnd() * 10)} ${n1(arc(x + 10) + (r * h) / 4)}l${n1(len)} ${n1(-tilt * rnd())}`;
  }
  return `<path d="${d}" stroke="${motif === 'chalk' ? '#9a774c' : '#5f7a6c'}" stroke-width="1.4" stroke-linecap="round" fill="none" opacity="0.8"/>`;
}

/** `all` names every place, charted or not, for looking over a hobby's places before they are kept. */
export function renderHobby(look: AtlasLook, h: Hobby, opts: { peek: boolean; all?: boolean }): string {
  const n = levelCount(h), nl = h.lines.length, paint = lookOf(h.id);
  const LV = tiers(n), OFF = offsets(nl);
  const rnd = rng(hash(h.id));
  const tier = (lv: number): Tier => LV[lv] ?? { w: 0, y: 0, ry: 0, h: 0, stripTop: 0, stripBot: 0 };
  const st = (li: number, lv: number): Mark => markOf(look.state(placeId(h.id, li, lv)));
  const xy = (lv: number, li: number): Pt => {
    const L = tier(lv), o = OFF[li] ?? 0;
    const front = L.y + L.ry * Math.sqrt(1 - o * o);
    const top = L.stripTop - (L.stripBot - front) * 0.4;
    return [CXH + o * L.w, (front + Math.max(top, front - 80)) / 2 + 2];
  };

  let s = `<rect width="1240" height="1000" fill="url(#g-sea)"/>`;
  s += `<ellipse cx="${CXH}" cy="965" rx="760" ry="120" fill="#b9cc86"/><path d="M0 985C300 962 900 962 1250 990V1000H0z" fill="#8fd0de"/>`;

  // tiers
  LV.forEach((L, i) => {
    const { w, y, ry, h: hh } = L, x0 = CXH - w, x1 = CXH + w;
    s += `<path d="M${n1(x0)} ${n1(y)}A${n1(w)} ${n1(ry)} 0 0 0 ${n1(x1)} ${n1(y)}V${n1(y + hh)}A${n1(w)} ${n1(ry)} 0 0 1 ${n1(x0)} ${n1(y + hh)}z" fill="url(#g-wall)" stroke="#3f3c30" stroke-width="1.4"/>`;
    s += wallMotif(paint.motif, L, i, rnd);
    s += `<path d="M${n1(CXH + w * 0.5)} ${n1(y + ry * 0.866)}A${n1(w)} ${n1(ry)} 0 0 0 ${n1(x1)} ${n1(y)}V${n1(y + hh)}A${n1(w)} ${n1(ry)} 0 0 1 ${n1(CXH + w * 0.5)} ${n1(y + hh + ry * 0.866)}z" fill="#23263a" opacity="0.16"/>`;
    s += `<ellipse cx="${CXH}" cy="${n1(y)}" rx="${n1(w)}" ry="${n1(ry)}" fill="url(#g-top)" stroke="#3f3c30" stroke-width="1.4"/>`;
    const U = LV[i + 1];
    if (U) s += `<ellipse cx="${CXH}" cy="${n1(U.y + U.h + 5)}" rx="${n1(U.w + 7)}" ry="${n1(U.ry + 2)}" fill="#23263a" opacity="0.2"/>`;
  });

  // which tiers are clear
  let topClear = -1;
  for (let lv = 0; lv < n; lv++) if (h.lines.some((_, li) => st(li, lv) !== 'N')) topClear = lv;

  // level signs
  const signAt = nl % 2 === 0 ? 0 : 0.28;
  let signsClear = '', signsMist = '';
  LV.forEach((L, i) => {
    const name = levelName(h, i);
    const sx = CXH + signAt * L.w, yy = L.y + L.ry * Math.sqrt(1 - signAt * signAt) + L.h * 0.5;
    const tw = name.length * 7.4 + 14;
    const g = `<g><rect x="${n1(sx - tw / 2)}" y="${n1(yy - 10)}" width="${n1(tw)}" height="19" rx="4" fill="#23263a" stroke="#fbf6e6" stroke-width="1.2"/><text x="${n1(sx)}" y="${n1(yy + 3.6)}" text-anchor="middle" font-size="12" font-weight="700" fill="#fbf6e6">${esc(name)}</text></g>`;
    const star = i > 0 && look.levelDone(h, i) ? `<g transform="translate(${n1(sx + tw / 2 + 8)} ${n1(yy + 7)})"><path d="M0 0V-19" stroke="#23263a" stroke-width="2" stroke-linecap="round"/><path d="M0 -19l12 4.5l-12 4.5z" fill="#ffc928" stroke="#23263a" stroke-width="1.4" stroke-linejoin="round"/></g>` : '';
    const lock = i === look.open(h) + 1 ? `<g transform="translate(${n1(sx - tw / 2 - 15)} ${n1(yy)})"><path d="M-4 -2v-4a4 4 0 0 1 8 0v4" fill="none" stroke="#ffd45e" stroke-width="2.2"/><rect x="-6.5" y="-2" width="13" height="10" rx="2" fill="#ffd45e" stroke="#23263a" stroke-width="1.3"/><circle cx="0" cy="3" r="1.4" fill="#23263a"/></g>` : '';
    if (i <= topClear) signsClear += g + star + lock; else signsMist += `<g opacity="0.6">${g}</g>${lock}`;
  });
  s += signsClear;

  // lines and places
  const seg = (p: Pt, q: Pt) => { const my = (p[1] + q[1]) / 2; return `M${n1(p[0])} ${n1(p[1])}C${n1(p[0])} ${n1(my)} ${n1(q[0])} ${n1(my)} ${n1(q[0])} ${n1(q[1])}`; };
  let solid = '', over = '', places = '', hidden = '';
  h.lines.forEach((line, li) => {
    const col = LINE_COLS[li % LINE_COLS.length] ?? '#23263a', off = OFF[li] ?? 0;
    let prev: Pt = [CXH + off * 600, 992], prevS: Mark = 'P';
    for (let lv = 0; lv < n; lv++) {
      const p = xy(lv, li), sv = st(li, lv);
      const d = seg(prev, p);
      if (sv !== 'N' && prevS !== 'N') solid += `<path d="${d}" fill="none" stroke="#fbf6e6" stroke-width="10" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${col}" stroke-width="6" stroke-linecap="round"/>`;
      else if (look.charted(placeId(h.id, li, lv))) over += `<path d="${d}" fill="none" stroke="${col}" stroke-width="3.6" stroke-dasharray="1 9" stroke-linecap="round" opacity="0.85"/>`;
      prev = p; prevS = sv;
    }
    for (let lv = 0; lv < n; lv++) {
      const [x, y] = xy(lv, li), sv = st(li, lv);
      const charted = look.charted(placeId(h.id, li, lv));
      const name = charted || opts.all ? line.places[lv] ?? '' : 'Not charted yet';
      const stateWord = WORD[sv];
      const showName = !h.levels && (sv !== 'N' || !!opts.all);
      const right = off >= 0 || (nl === 3 && li === 1);
      const lx = right ? x + 14 : x - 14;
      const lab = `<text class="isl-lab${showName ? '' : ' hover'}" x="${n1(lx)}" y="${n1(y + 4.5)}" text-anchor="${right ? 'start' : 'end'}" font-size="13" font-weight="700" fill="#1d2433" stroke="#fff6dc" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${esc(name)}</text>`;
      const dotArt = charted ? marker(x, y, sv, col, 8) : `<circle cx="${n1(x)}" cy="${n1(y)}" r="8.5" fill="#23263a" opacity="0.5"/><text x="${n1(x)}" y="${n1(y + 4.2)}" text-anchor="middle" font-size="12" font-weight="700" fill="#fff6dc">?</text>`;
      const g = `<g class="isl-st" ${go(`${h.id}-${li}-${lv}`, `${name}, ${line.name}, ${stateWord}. Open.`)}><circle cx="${n1(x)}" cy="${n1(y)}" r="20" fill="transparent"/>${dotArt}${lab}</g>`;
      if (sv === 'N') hidden += g; else places += g;
    }
  });
  s += solid + places;

  // mist above the last tier with any proof
  let mist = '';
  if (topClear < n - 1) {
    const L = tier(topClear + 1);
    const clearY = tier(Math.max(topClear, 0)).stripTop - 44;
    const topY = Math.max(150, tier(n - 1).y - tier(n - 1).ry - 70);
    for (let yy = clearY - 26; yy > topY; yy -= 36) {
      const half = L.w + 130 - (clearY - yy) * 0.45;
      for (let x = CXH - half; x < CXH + half; x += 40) mist += `<circle cx="${n1(x + (rnd() - 0.5) * 16)}" cy="${n1(yy + (rnd() - 0.5) * 12)}" r="${n1(26 + rnd() * 10)}"/>`;
    }
  }
  s += `<g class="isl-mist${opts.peek ? ' peek' : ''}" fill="#eef2ea" opacity="0.8" filter="url(#f-mist)" pointer-events="none">${mist}</g>`;
  s += signsMist + over;

  // the place being worked toward: a flag, and a gold route up its line
  const goal = placeOf(look.chart, look.atlas.goals[h.id] ?? '');
  if (goal && !look.found(goal.id)) {
    const li = goal.line, lv = goal.level, name = look.charted(goal.id) ? goal.name : `${levelName(h, lv)}, ${h.lines[li]?.name ?? ''}`;
    let from = 0;
    for (let i = 0; i <= lv; i++) if (st(li, i) !== 'N') from = i;
    const route: Pt[] = [];
    for (let i = from; i <= lv; i++) route.push(xy(i, li));
    const [gx, gy] = xy(lv, li);
    if (route.length > 1) s += `<path d="${smoothOpen(route)}" fill="none" stroke="#ffc928" stroke-width="4" stroke-dasharray="10 7" stroke-linecap="round" pointer-events="none"/>`;
    const tw = Math.max(150, name.length * 8.6 + 28);
    s += `<g filter="url(#f-shadow)" pointer-events="none"><path d="M${n1(gx)} ${n1(gy)}V${n1(gy - 74)}" stroke="#23263a" stroke-width="3" stroke-linecap="round"/><path d="M${n1(gx)} ${n1(gy - 74)}h${tw}l-14 16l14 16h${-tw}z" fill="#ffd45e" stroke="#23263a" stroke-width="2" stroke-linejoin="round"/><text x="${n1(gx + 10)}" y="${n1(gy - 60)}" font-size="12" fill="#23263a">Working toward</text><text class="isl-display" x="${n1(gx + 10)}" y="${n1(gy - 45)}" font-size="15" font-weight="700" fill="#23263a">${esc(name)}</text></g>`;
  }
  s += hidden;

  // line names at the foot, like a transit map
  h.lines.forEach((line, li) => {
    const x = CXH + (OFF[li] ?? 0) * 600, tw = line.name.length * 7.6 + 24;
    s += `<g filter="url(#f-shadow)"><rect x="${n1(x - tw / 2)}" y="944" width="${n1(tw)}" height="26" rx="5" fill="${LINE_COLS[li % LINE_COLS.length] ?? '#23263a'}" stroke="#fffdf6" stroke-width="1.6"/><text x="${n1(x)}" y="961.5" text-anchor="middle" font-size="13" font-weight="700" fill="#fffdf6">${esc(line.name)}</text></g>`;
  });

  s += `<rect width="1240" height="1000" filter="url(#f-grain)" opacity="0.5" style="mix-blend-mode: multiply" pointer-events="none"/>`;

  return `<svg viewBox="0 0 1240 1000" role="group" aria-label="${esc(h.name)}: a stepped hill with one tier per level. Each place can be opened.">
<defs>${DEFS}<linearGradient id="g-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${paint.wall[0]}"/><stop offset="1" stop-color="${paint.wall[1]}"/></linearGradient><linearGradient id="g-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${paint.top[0]}"/><stop offset="1" stop-color="${paint.top[1]}"/></linearGradient></defs>
${s}</svg>`;
}
