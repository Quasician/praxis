// The painted land: sea, coast, streams, and the scenery of each hobby's region. All of it is generated from
// the seed, then handed to the browser as one picture so the island view stays quick.
// Each region has its own kind of country, and it gets wilder the further it is from the lake.
import { rng, type Season } from "../domain/atlas";
import { CX, CY, RX, RY, P, smoothOpen, smoothClosed, islandPath, river, riverX, lakePhase, type Pt } from "./geom";
import { angleOf, LAND_ANGLES } from "./look";

const n0 = (v: number) => v.toFixed(0);
const n1 = (v: number) => v.toFixed(1);
// ground colour near the lake, and out toward the coast
const GROUND: Record<string, [string, string]> = {
  drawing: ['#dccb9c', '#b59c7e'], photo: ['#b7d4a4', '#c9b5cf'], cooking: ['#cbdc78', '#e6d47c'], gaming: ['#cfbda8', '#b3a6c8'],
  reading: ['#78ab5e', '#2c6438'], piano: ['#cfd6a6', '#e3e6cb'], music: ['#baa9e2', '#8a72cc'],
};
const INK = '#3b3a36';

export function terrainSVG(seed: number, season: Season = 'summer') {
  const rnd = rng(seed * 101 + 11);
  // The season changes colours only, never where things stand, so the island stays the same island all year.
  const W = season === 'winter', A = season === 'autumn', SP = season === 'spring';
  const u = (x: number) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };
  const leaf = (col: string, x: number) => (W ? ['#e6ece8', '#d3ddd9', '#c3d0cb'][Math.floor(u(x) * 3)] : A && u(x) < 0.75 ? ['#d9801a', '#c8433e', '#e6b94a', '#b5651d'][Math.floor(u(x + 1) * 4)] : SP && u(x) < 0.32 ? ['#f6b7cf', '#fbe3ea', '#f4a7c0'][Math.floor(u(x + 1) * 3)] : col);
  const crop = (col: string, x: number) => (W ? ['#ece8d8', '#ddd5bf', '#cfc3a4', '#f3f1e8'][Math.floor(u(x) * 4)] : A ? ['#d8b85a', '#c99a45', '#b98a4a', '#e3d36a', '#a8743a'][Math.floor(u(x) * 5)] : SP ? ['#a8d458', '#8fc552', '#c9e86c', '#9a7a54', '#b9df63'][Math.floor(u(x) * 5)] : col);
  const SNOW = W ? 0 : A ? 0.55 : SP ? 0.5 : 0.6;
  const ang = (id: string) => angleOf(id);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
  // a random spot in a region: even over its area, between two distances from the lake
  const spot = (id: string, f0: number, f1: number, hw = 23) => { const f = Math.sqrt(f0 * f0 + rnd() * (f1 * f1 - f0 * f0)); const [x, y] = P(ang(id) + (rnd() * 2 - 1) * hw, f); return { x, y, f }; };
  const isle = islandPath();
  let ground = '';
  const tall: [number, string][] = []; // things that stand up, drawn back to front
  const put = (y: number, s: string) => tall.push([y, s]);

  // ---------- shared shapes
  const tree = (x: number, y: number, r: number, col: string, hi = '#9fce86') => `<path d="M${n1(x)} ${n1(y)}v${n1(r * 0.9)}" stroke="#4a3320" stroke-width="1.8"/><circle cx="${n1(x)}" cy="${n1(y - r * 0.4)}" r="${n1(r)}" fill="${col}"/><path d="M${n1(x - r * 0.5)} ${n1(y - r * 0.9)}a${n1(r * 0.7)} ${n1(r * 0.7)} 0 0 1 ${n1(r * 0.9)} 0" fill="none" stroke="${hi}" stroke-width="1.3" opacity="0.7" stroke-linecap="round"/>`;
  const conifer = (x: number, y: number, r: number, col: string) => `<path d="M${n1(x)} ${n1(y + 2)}v${n1(r * 0.5)}" stroke="#3a2818" stroke-width="1.8"/><path d="M${n1(x - r * 0.8)} ${n1(y + 2)}L${n1(x)} ${n1(y - r * 1.1)}L${n1(x + r * 0.8)} ${n1(y + 2)}zM${n1(x - r * 0.6)} ${n1(y - r * 0.6)}L${n1(x)} ${n1(y - r * 1.9)}L${n1(x + r * 0.6)} ${n1(y - r * 0.6)}z" fill="${col}"/>${W ? `<path d="M${n1(x - r * 0.3)} ${n1(y - r * 1.25)}L${n1(x)} ${n1(y - r * 1.9)}L${n1(x + r * 0.3)} ${n1(y - r * 1.25)}zM${n1(x - r * 0.42)} ${n1(y - r * 0.3)}L${n1(x)} ${n1(y - r * 1.1)}L${n1(x + r * 0.42)} ${n1(y - r * 0.3)}z" fill="#f4f7f5" opacity="0.9"/>` : ''}`;
  const house = (x: number, y: number, wall: string, roof: string) => `<path d="M${n1(x - 6)} ${n1(y)}v-6l6 -5l6 5v6z" fill="${wall}" stroke="${INK}" stroke-width="0.9" stroke-linejoin="round"/><path d="M${n1(x - 7.5)} ${n1(y - 5.5)}l7.5 -6.3l7.5 6.3" fill="none" stroke="${roof}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const rock = (x: number, y: number, k: number) => `<path d="M${n1(x - k)} ${n1(y)}q${n1(k * 0.2)} ${n1(-k * 1.1)} ${n1(k)} ${n1(-k * 1.2)}q${n1(k * 0.9)} ${n1(k * 0.2)} ${n1(k)} ${n1(k * 1.2)}z" fill="#8f8a7c" stroke="${INK}" stroke-width="0.8"/>`;

  let s = `<defs>
<radialGradient id="sea" cx="38%" cy="52%" r="75%"><stop offset="0" stop-color="#1f5a72"/><stop offset="0.6" stop-color="#153f58"/><stop offset="1" stop-color="#0e2a40"/></radialGradient>
<radialGradient id="lake" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="#5fb2c8"/><stop offset="0.7" stop-color="#8fd0de"/><stop offset="1" stop-color="#b5e3ea"/></radialGradient>
<linearGradient id="shade" x1="0.15" y1="0.1" x2="0.85" y2="0.9"><stop offset="0" stop-color="#fff8dc" stop-opacity="0.22"/><stop offset="0.5" stop-color="#fff8dc" stop-opacity="0"/><stop offset="1" stop-color="#1b2a3a" stop-opacity="0.24"/></linearGradient>
<clipPath id="isle"><path d="${isle}"/></clipPath>
<filter id="b38" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="34"/></filter>
<filter id="b14" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="14"/></filter>
<filter id="b6" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="2"/><feColorMatrix values="0 0 0 0 0.1  0 0 0 0 0.1  0 0 0 0 0.12  0 0 0 0.5 -0.12"/></filter>
<filter id="wash" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="${seed + 6}"/><feColorMatrix values="0 0 0 0 0.16  0 0 0 0 0.2  0 0 0 0 0.12  0 0 0 0.9 -0.32"/></filter>
<filter id="shadow" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#0b1a24" flood-opacity="0.45"/></filter>
</defs>
<rect width="1240" height="1000" fill="url(#sea)"/>`;

  // ---------- the sea: swell, depth lines, surf, rocks
  let waves = '';
  for (let i = 0; i < 170; i++) {
    const x = 20 + rnd() * 1210, y = 20 + rnd() * 960, w = 8 + rnd() * 8;
    const dx = (x - CX) / RX, dy = (y - CY) / RY;
    if (dx * dx + dy * dy < 1.45) continue;
    waves += `M${n0(x)} ${n0(y)}q${n1(w / 4)} -3 ${n1(w / 2)} 0t${n1(w / 2)} 0`;
  }
  s += `<path d="${waves}" fill="none" stroke="#5fa3b5" stroke-width="1.1" opacity="0.45" stroke-linecap="round"/>`;
  const ring = (f: number, wob = 0) => { const pts: Pt[] = []; for (let d = 0; d < 360; d += 6) pts.push(P(d, f + wob * Math.sin(d * 0.21 + f * 40))); return smoothClosed(pts); };
  s += `<path d="${ring(1.2, 0.02)}" fill="none" stroke="#6fb3c2" stroke-width="1" opacity="0.22"/><path d="${ring(1.11, 0.012)}" fill="none" stroke="#7cc4c8" stroke-width="1" opacity="0.3" stroke-dasharray="26 10"/>`;
  s += `<path d="${isle}" fill="none" stroke="#3d93a3" stroke-width="58" opacity="0.38" filter="url(#b14)"/><path d="${isle}" fill="none" stroke="#7cc4c8" stroke-width="18" opacity="0.55" filter="url(#b6)"/>`;
  s += `<path d="${ring(1.035, 0.006)}" fill="none" stroke="#eaf7f4" stroke-width="1.6" opacity="0.65" stroke-dasharray="14 9 5 12" stroke-linecap="round"/>`;
  for (let i = 0; i < 26; i++) { // rocks and stacks off the coast, most of them off the photography headland
    const a = i < 12 ? ang('photo') + (rnd() * 2 - 1) * 30 : rnd() * 360, [x, y] = P(a, 1.055 + rnd() * 0.09), k = i < 12 ? 4 + rnd() * 5 : 2.5 + rnd() * 3;
    s += `<ellipse cx="${n1(x)}" cy="${n1(y + 1)}" rx="${n1(k * 1.8)}" ry="${n1(k * 0.6)}" fill="#eaf7f4" opacity="0.55"/><path d="M${n1(x - k)} ${n1(y)}q${n1(k * 0.3)} ${n1(-k * (i < 12 ? 2.6 : 1.3))} ${n1(k)} ${n1(-k * (i < 12 ? 2.8 : 1.4))}q${n1(k * 0.8)} ${n1(k * 0.4)} ${n1(k)} ${n1(k * (i < 12 ? 2.8 : 1.4))}z" fill="#6f6a60" stroke="#2c2b28" stroke-width="0.8"/>`;
  }
  // a ship and something in the deep, as on any proper chart
  s += `<g transform="translate(96 912)" opacity="0.9"><path d="M-20 4q20 9 40 0l-5 9h-30z" fill="#7a4a21" stroke="#23263a" stroke-width="1.2"/><path d="M0 4v-32" stroke="#23263a" stroke-width="1.6"/><path d="M2 -27q15 6 15 26h-15zM-2 -22q-11 6 -12 21h12z" fill="#fff6dc" stroke="#23263a" stroke-width="1.1" stroke-linejoin="round"/><path d="M0 -28l9 -3l-9 -3z" fill="#c8433e"/><path d="M-30 16q6 -4 12 0t12 0t12 0t12 0t12 0" fill="none" stroke="#9fd3dc" stroke-width="1.3" opacity="0.8"/></g>`;
  s += `<g transform="translate(1168 236)" fill="none" stroke="#7fbfb5" stroke-width="5" stroke-linecap="round" opacity="0.7"><path d="M-30 6q7 -22 16 0M-6 6q7 -18 15 0"/><path d="M16 6q2 -20 14 -22q6 0 5 6" /><circle cx="33" cy="-12" r="0.8" stroke="#0e2a40" stroke-width="1.6"/><path d="M-38 10q6 -4 12 0t12 0t12 0t12 0t12 0t12 0" stroke="#9fd3dc" stroke-width="1.2" opacity="0.8"/></g>`;

  // ---------- the land itself
  s += `<path d="${isle}" fill="#a9b77c" stroke="#efe0b4" stroke-width="7" stroke-linejoin="round"/>`;
  s += '<g clip-path="url(#isle)"><g filter="url(#b38)">';
  for (const id of Object.keys(GROUND)) {
    const [a, b] = GROUND[id];
    const [x1, y1] = P(ang(id), 0.82), [x0, y0] = P(ang(id), 0.46);
    s += `<ellipse cx="${n0(x1)}" cy="${n0(y1)}" rx="190" ry="165" fill="${b}"/><ellipse cx="${n0(x0)}" cy="${n0(y0)}" rx="120" ry="105" fill="${a}"/>`;
  }
  s += `</g><ellipse cx="${CX}" cy="${CY}" rx="150" ry="118" fill="#b9cc86" opacity="0.8" filter="url(#b14)"/>`;
  s += '<rect width="1240" height="1000" filter="url(#wash)" opacity="0.5"/>'; // uneven wash, like watercolour
  s += `<path d="${isle}" fill="none" stroke="#e9d7a4" stroke-width="20" opacity="0.75" filter="url(#b6)"/>`; // beaches
  if (W) s += '<rect width="1240" height="1000" fill="#f4f7f5" opacity="0.42"/>';
  else if (A) s += '<rect width="1240" height="1000" fill="#c97a2a" opacity="0.14"/>';
  else if (SP) s += '<rect width="1240" height="1000" fill="#c8f0a8" opacity="0.13"/>';
  for (const f of [0.42, 0.56, 0.7, 0.84, 0.94]) s += `<path d="${ring(f, 0.014)}" fill="none" stroke="#4d5a3c" stroke-width="0.9" opacity="0.2"/>`;

  // streams run down between the regions to the lake; the bridges between hobbies cross them
  const order = LAND_ANGLES;
  order.forEach((a, i) => {
    const b = i === order.length - 1 ? order[0] + 360 : order[i + 1];
    if (a < 180 && b > 180) return; // the big river runs here
    const mid = (a + b) / 2, ph = rnd() * 6, pts = [];
    for (let f = 1.0; f >= 0.17; f -= 0.06) pts.push(P(mid + 3.5 * Math.sin(f * 11 + ph), f, 9 * Math.sin(f * 17 + ph)));
    const d = smoothOpen(pts);
    ground += `<path d="${d}" fill="none" stroke="#2f7f95" stroke-width="5.4" stroke-linecap="round" opacity="0.8"/><path d="${d}" fill="none" stroke="#9bd6e2" stroke-width="3.2" stroke-linecap="round"/>`;
  });

  // ---------- drawing: foothills, then peaks that get taller, all shaded in pencil strokes
  for (let i = 0; i < 16; i++) {
    const { x, y } = spot('drawing', 0.3, 0.52), k = 9 + rnd() * 7;
    put(y, `<path d="M${n1(x - k)} ${n1(y)}q${n1(k)} ${n1(-k * 1.25)} ${n1(k * 2)} 0z" fill="#cbb07e" stroke="#7a6240" stroke-width="0.9"/><path d="M${n1(x + k * 0.1)} ${n1(y - k * 0.5)}l${n1(k * 0.3)} ${n1(k * 0.4)}M${n1(x + k * 0.35)} ${n1(y - k * 0.42)}l${n1(k * 0.25)} ${n1(k * 0.35)}" stroke="#7a6240" stroke-width="0.8"/>`);
  }
  for (let i = 0; i < 46; i++) {
    const { x, y, f } = spot('drawing', 0.44, 1.02, 25), k = 9 + (f - 0.44) * 34 + rnd() * 7, h = k * 1.4;
    let m = `<path d="M${n1(x - k)} ${n1(y)}L${n1(x - k * 0.42)} ${n1(y - h * 0.5)}L${n1(x - k * 0.2)} ${n1(y - h * 0.62)}L${n1(x)} ${n1(y - h)}L${n1(x + k * 0.38)} ${n1(y - h * 0.52)}L${n1(x + k)} ${n1(y)}z" fill="#d6b78a" stroke="#6e5638" stroke-width="1" stroke-linejoin="round"/><path d="M${n1(x)} ${n1(y - h)}L${n1(x + k * 0.38)} ${n1(y - h * 0.52)}L${n1(x + k)} ${n1(y)}H${n1(x + k * 0.12)}L${n1(x - k * 0.05)} ${n1(y - h * 0.5)}z" fill="#9a774c"/>`;
    let hatch = '';
    for (let j = 0; j < 5; j++) hatch += `M${n1(x + k * (0.1 + j * 0.16))} ${n1(y - h * (0.62 - j * 0.12))}l${n1(k * 0.2)} ${n1(h * 0.24)}`;
    m += `<path d="${hatch}" stroke="#4f3c25" stroke-width="0.8" opacity="0.8"/>`;
    if (f > SNOW) m += `<path d="M${n1(x - k * 0.27)} ${n1(y - h * 0.7)}L${n1(x)} ${n1(y - h)}L${n1(x + k * 0.26)} ${n1(y - h * 0.68)}l${n1(-k * 0.14)} ${n1(h * 0.08)}l${n1(-k * 0.12)} ${n1(-h * 0.07)}l${n1(-k * 0.13)} ${n1(h * 0.09)}z" fill="#fbf6ea"/>`;
    put(y, m);
  }
  for (let i = 0; i < 44; i++) { const { x, y } = spot('drawing', 0.3, 0.9, 25); put(y, conifer(x, y, 4 + rnd() * 2.5, pick(['#4c6b4a', '#5b7a52', '#3f5c44']))); }
  { const [x, y] = P(ang('drawing') + 14, 0.72); ground += `<ellipse cx="${n0(x)}" cy="${n0(y)}" rx="24" ry="12" fill="#8fd0de" stroke="#2f7f95" stroke-width="1.6"/><path d="M${n0(x - 12)} ${n0(y - 2)}q6 -3 12 0" fill="none" stroke="#e9f8fb" stroke-width="1.2"/>`; }
  for (let i = 0; i < 40; i++) { const { x, y } = spot('drawing', 0.28, 0.98, 25); ground += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(0.8 + rnd() * 1.2)}" fill="#8a7358" opacity="0.7"/>`; }

  // ---------- photography: heather moor, wildflowers, wind-bent trees, then cliffs and stacks
  { const [x, y] = P(ang('photo'), 0.78); ground += `<ellipse cx="${n0(x)}" cy="${n0(y)}" rx="120" ry="90" fill="#ffd98a" opacity="0.32" filter="url(#b14)"/>`; }
  for (let i = 0; i < 110; i++) {
    const { x, y, f } = spot('photo', 0.28, 1.0, 25), k = 4 + rnd() * 3;
    ground += `<path d="M${n1(x - k)} ${n1(y)}q${n1(k * 0.4)} ${n1(-k * 1.4)} ${n1(k)} ${n1(-k * 1.4)}t${n1(k)} ${n1(k * 1.4)}z" fill="${leaf(f > 0.55 ? pick(['#b07cc0', '#c98fc4', '#9a6fb3', '#7fa889']) : pick(['#7fa889', '#6f9886', '#9fc08e']), x)}" opacity="0.9"/>`;
  }
  for (let i = 0; i < 150; i++) { const { x, y } = spot('photo', 0.28, 0.98, 25); ground += `<circle cx="${n1(x)}" cy="${n1(y)}" r="1.1" fill="${pick(['#fff6dc', '#ffd45e', '#f4a7c0', '#fff'])}"/>`; }
  for (let i = 0; i < 16; i++) {
    const { x, y } = spot('photo', 0.35, 0.95), r = 5 + rnd() * 3;
    put(y, `<path d="M${n1(x)} ${n1(y)}q1 ${n1(-r)} ${n1(r * 0.8)} ${n1(-r * 1.6)}" fill="none" stroke="#4a3320" stroke-width="1.8" stroke-linecap="round"/><ellipse cx="${n1(x + r * 1.1)}" cy="${n1(y - r * 1.8)}" rx="${n1(r * 1.2)}" ry="${n1(r * 0.7)}" fill="#557e5c" transform="rotate(-16 ${n1(x + r)} ${n1(y - r * 1.8)})"/>`);
  }
  for (let i = 0; i < 12; i++) { const { x, y } = spot('photo', 0.4, 0.98, 25); put(y, rock(x, y, 3 + rnd() * 4)); }
  let cliffs = '';
  for (let a = ang('photo') - 27; a <= ang('photo') + 27; a += 1.3) { const p = P(a, 1.0), q = P(a + 0.5, 0.955 - rnd() * 0.02); cliffs += `M${n1(p[0])} ${n1(p[1])}L${n1(q[0])} ${n1(q[1])}`; }
  ground += `<path d="${cliffs}" stroke="#5b4a3c" stroke-width="1.3" opacity="0.75"/>`;

  // ---------- cooking: kitchen beds by the lake, then fields, orchards and vineyards, then open wheat
  for (let i = 0; i < 22; i++) {
    const { x, y } = spot('cooking', 0.27, 0.42, 20), rot = -30 + rnd() * 60;
    ground += `<g transform="translate(${n0(x)} ${n0(y)}) rotate(${n0(rot)})"><rect x="-9" y="-5" width="18" height="10" rx="1.5" fill="#8a6a44" stroke="#5e472c" stroke-width="0.8"/><path d="M-6 -2h12M-6 2h12" stroke="${pick(['#6fae4a', '#9fce5a', '#d9603a'])}" stroke-width="2" stroke-dasharray="2 2"/></g>`;
  }
  for (let i = 0; i < 44; i++) {
    const { x, y, f } = spot('cooking', 0.4, 1.0, 25);
    const fw = 26 + f * 26 + rnd() * 18, fh = 16 + f * 14 + rnd() * 10, rot = -28 + rnd() * 46;
    const kind = rnd();
    const col = f > 0.72 ? pick(['#e8d06a', '#f0dc8a', '#dcc25c', '#e3d36a']) : pick(['#a8c458', '#8fb552', '#b9cf63', '#d8b85a', '#c9d86c', '#7fa84a']);
    let rows = '';
    if (kind < 0.16) { // orchard
      for (let cx = -fw / 2 + 5; cx < fw / 2 - 2; cx += 8) for (let cy = -fh / 2 + 5; cy < fh / 2 - 2; cy += 8) rows += `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="3" fill="#4f8650"/><circle cx="${n1(cx + 1)}" cy="${n1(cy - 1)}" r="0.9" fill="#c8433e"/>`;
      ground += `<g transform="translate(${n0(x)} ${n0(y)}) rotate(${n0(rot)})"><rect x="${n0(-fw / 2)}" y="${n0(-fh / 2)}" width="${n0(fw)}" height="${n0(fh)}" rx="2" fill="#b7d07a" stroke="#4f6f2c" stroke-width="1.2"/>${rows}</g>`;
    } else if (kind < 0.3) { // vineyard
      for (let j = 3; j < fh; j += 4) rows += `<path d="M${n0(-fw / 2 + 2)} ${n1(-fh / 2 + j)}h${n0(fw - 4)}" stroke="#4c7a3a" stroke-width="2" stroke-dasharray="3 1.4"/>`;
      ground += `<g transform="translate(${n0(x)} ${n0(y)}) rotate(${n0(rot)})"><rect x="${n0(-fw / 2)}" y="${n0(-fh / 2)}" width="${n0(fw)}" height="${n0(fh)}" rx="2" fill="#c9b58a" stroke="#6b5434" stroke-width="1.2"/>${rows}</g>`;
    } else {
      for (let j = 4; j < fh; j += 5) rows += `<path d="M${n0(-fw / 2)} ${n0(-fh / 2 + j)}h${n0(fw)}" stroke="#5f7a2e" stroke-width="0.8" opacity="0.45"/>`;
      ground += `<g transform="translate(${n0(x)} ${n0(y)}) rotate(${n0(rot)})"><rect x="${n0(-fw / 2)}" y="${n0(-fh / 2)}" width="${n0(fw)}" height="${n0(fh)}" rx="2" fill="${crop(kind > 0.93 ? '#d9603a' : col, x)}" stroke="#4f6f2c" stroke-width="1.3"/>${rows}</g>`;
    }
  }
  for (let i = 0; i < 12; i++) { const { x, y } = spot('cooking', 0.4, 0.96); put(y, house(x, y, pick(['#fff6dc', '#f3e6c6', '#e9795d']), pick(['#c8433e', '#7a4a21', '#23263a']))); }
  for (let i = 0; i < 26; i++) { const { x, y } = spot('cooking', 0.6, 1.0, 25); put(y, `<path d="M${n1(x - 3.5)} ${n1(y)}q3.5 -8 7 0z" fill="#e6b94a" stroke="#8a6a1f" stroke-width="0.7"/>`); }
  for (let i = 0; i < 18; i++) { const { x, y } = spot('cooking', 0.32, 0.95, 25); put(y, tree(x, y, 4 + rnd() * 2, leaf(pick(['#5f9a56', '#6fae4a']), x))); }
  for (let i = 0; i < 3; i++) { const { x, y } = spot('cooking', 0.45, 0.9); put(y, `<g transform="translate(${n0(x)} ${n0(y)})"><path d="M-11 0v-8q11 -9 22 0v8z" fill="#cfeef2" fill-opacity="0.85" stroke="#4f7f86" stroke-width="1"/><path d="M-11 -8h22M-4 0v-11.5M4 0v-11.5M0 0v-12.5" stroke="#4f7f86" stroke-width="0.7"/></g>`); }
  { const { x, y } = spot('cooking', 0.5, 0.8, 12); ground += `<ellipse cx="${n0(x)}" cy="${n0(y)}" rx="17" ry="9" fill="#8fd0de" stroke="#2f7f95" stroke-width="1.4"/>`; }

  // ---------- gaming: square-cut country, lit roads, a walled town, and a keep at the far end
  for (let i = 0; i < 120; i++) {
    const { x, y } = spot('gaming', 0.27, 1.0, 21), k = 8;
    ground += `<rect x="${n0(Math.round(x / k) * k)}" y="${n0(Math.round(y / k) * k)}" width="${k}" height="${k}" fill="${pick(['#bfa88f', '#d7c4ae', '#a99ac2', '#c4b7d8', '#9fb38a'])}" opacity="0.55"/>`;
  }
  const [gx, gy] = P(ang('gaming') - 2, 0.6);
  const road = (pts: Pt[], col: string) => { const d = smoothOpen(pts); return `<path d="${d}" fill="none" stroke="${col}" stroke-width="7" opacity="0.28" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linecap="round"/>`; };
  ground += road([P(ang('gaming') - 18, 0.3), [gx - 20, gy - 40], [gx, gy], P(ang('gaming') + 6, 0.8), P(ang('gaming') - 4, 0.97)], '#ff5fb0');
  ground += road([P(ang('gaming') + 19, 0.38), [gx + 30, gy - 10], [gx, gy], P(ang('gaming') - 17, 0.78), P(ang('gaming') - 21, 0.96)], '#3fd6e0');
  const cols = ['#b83280', '#23263a', '#f2c14e', '#3fa7a0', '#e9795d', '#6d3fc4'];
  let town = `<g transform="translate(${n0(gx)} ${n0(gy)})"><path d="M-62 -36L50 -46L74 4L44 46L-50 42L-76 2z" fill="#e6cdbb" stroke="#7c4a5e" stroke-width="3" stroke-linejoin="round"/>`;
  for (const [tx, ty] of [[-62, -36], [50, -46], [74, 4], [44, 46], [-50, 42], [-76, 2]]) town += `<rect x="${tx - 5}" y="${ty - 9}" width="10" height="12" fill="#cbb09c" stroke="#7c4a5e" stroke-width="1.5"/><path d="M${tx - 6} ${ty - 9}l6 -7l6 7z" fill="#b83280"/>`;
  for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) {
    const bx = -58 + c * 17 + r * 2, by = -34 + r * 15;
    if (rnd() < 0.14 || Math.abs(bx + 7) / 66 + Math.abs(by + 5) / 42 > 1.0) continue;
    const bh = 9 + Math.floor(rnd() * 3) * 4;
    town += `<rect x="${bx}" y="${by + 10 - bh}" width="12" height="${bh}" fill="${pick(cols)}"/><rect x="${bx}" y="${by + 10}" width="12" height="3" fill="#5a3745" opacity="0.6"/><rect x="${bx + 2}" y="${by + 13 - bh}" width="3" height="3" fill="#ffe9a3"/><rect x="${bx + 7}" y="${by + 13 - bh}" width="3" height="3" fill="#ffe9a3"/>`;
  }
  town += '<path d="M0 -40v-30l18 7l-18 7" fill="#f2c14e" stroke="#23263a" stroke-width="2" stroke-linejoin="round"/></g>';
  put(gy + 40, town);
  for (let i = 0; i < 46; i++) {
    const { x, y } = spot('gaming', 0.28, 1.0, 23), k = 5 + rnd() * 2;
    if (Math.abs(x - gx) < 80 && Math.abs(y - gy) < 52) continue;
    put(y, `<rect x="${n1(x - 1.2)}" y="${n1(y - 3)}" width="2.4" height="5" fill="#4a3320"/><rect x="${n1(x - k)}" y="${n1(y - 3 - k * 1.6)}" width="${n1(k * 2)}" height="${n1(k * 1.6)}" fill="${leaf(pick(['#5a8f5e', '#3f7a58', '#7aa05a']), x)}"/><rect x="${n1(x - k)}" y="${n1(y - 3 - k * 1.6)}" width="${n1(k * 2)}" height="2.4" fill="#a9d08a" opacity="0.7"/>`);
  }
  { // an arena ring, and a dark keep near the coast
    const [ax, ay] = P(ang('gaming') + 15, 0.74);
    ground += `<ellipse cx="${n0(ax)}" cy="${n0(ay)}" rx="26" ry="16" fill="#d9c7b4" stroke="#7c4a5e" stroke-width="3"/><ellipse cx="${n0(ax)}" cy="${n0(ay)}" rx="16" ry="9" fill="#e9795d" stroke="#7c4a5e" stroke-width="1.2"/><path d="M${n0(ax - 26)} ${n0(ay)}h52M${n0(ax)} ${n0(ay - 16)}v32" stroke="#7c4a5e" stroke-width="0.8" opacity="0.6"/>`;
    const [kx, ky] = P(ang('gaming') - 13, 0.88);
    put(ky, `<g transform="translate(${n0(kx)} ${n0(ky)})"><path d="M-14 0v-14h4v-4h4v4h4v-4h4v4h4v-4h4v4h4v14z" fill="#54506e" stroke="#23263a" stroke-width="1.2" stroke-linejoin="round"/><rect x="-3" y="-8" width="6" height="8" fill="#23263a"/><rect x="-10" y="-11" width="3" height="3" fill="#ff5fb0"/><rect x="7" y="-11" width="3" height="3" fill="#3fd6e0"/></g>`);
  }

  // ---------- reading: birch by the lake, mixed woods, then dark old forest, with sunlit clearings
  const clearings = [0, 1, 2].map(() => spot('reading', 0.42, 0.9, 15));
  for (const c of clearings) ground += `<ellipse cx="${n0(c.x)}" cy="${n0(c.y)}" rx="30" ry="19" fill="#d7e69a" opacity="0.9" filter="url(#b6)"/><ellipse cx="${n0(c.x)}" cy="${n0(c.y)}" rx="13" ry="8" fill="none" stroke="#c8433e" stroke-width="1.6" stroke-dasharray="1 4" stroke-linecap="round"/>`;
  const inClearing = (x: number, y: number) => clearings.some((c) => ((x - c.x) / 28) ** 2 + ((y - c.y) / 17) ** 2 < 1);
  for (let i = 0; i < 380; i++) {
    const { x, y, f } = spot('reading', 0.27, 1.03, 25);
    if (inClearing(x, y)) continue;
    const r = 4.5 + rnd() * 3.5 + f * 2;
    if (f < 0.42) put(y, `<path d="M${n1(x)} ${n1(y + 4)}v${n1(-r * 1.2)}" stroke="#f3efe2" stroke-width="2"/><path d="M${n1(x - 1)} ${n1(y + 1)}h2M${n1(x - 1)} ${n1(y - 2)}h2" stroke="#3b3a36" stroke-width="0.7"/><circle cx="${n1(x)}" cy="${n1(y - r)}" r="${n1(r * 0.8)}" fill="${leaf(pick(['#a9cf72', '#bcd97f', '#93c166']), x)}"/>`);
    else if (f > 0.7 && rnd() < 0.8) put(y, conifer(x, y, r * 0.85, pick(['#1f4f33', '#255c36', '#1a4530', '#2f6a3a'])));
    else put(y, tree(x, y, r, leaf(rnd() < 0.14 ? pick(['#d9801a', '#c8433e', '#e6b94a']) : pick(['#2f6a3a', '#3b7a44', '#48884a', '#5f9a56']), x), W ? '#ffffff' : '#8fbf7a'));
  }
  for (let i = 0; i < 12; i++) { const { x, y } = spot('reading', 0.35, 0.98); put(y, `${rock(x, y, 3 + rnd() * 3)}<path d="M${n1(x - 2)} ${n1(y - 3)}h4" stroke="#7fb36a" stroke-width="1.6" stroke-linecap="round"/>`); }

  // ---------- piano: terraces cut like a keyboard, one step for every grade
  const [px, py] = P(ang('piano'), 0.66);
  for (let i = 0; i < 9; i++) {
    const rx = 168 - i * 18, ry = rx * 0.62, oy = -i * 7;
    ground += `<ellipse cx="${n0(px)}" cy="${n0(py + oy + 5)}" rx="${rx}" ry="${n0(ry)}" fill="#565b40" opacity="0.7"/><ellipse cx="${n0(px)}" cy="${n0(py + oy)}" rx="${rx}" ry="${n0(ry)}" fill="${i % 2 === 0 ? '#f6f1e0' : '#dfe8e6'}" stroke="#555a45" stroke-width="1.2"/>`;
    let keys = '';
    const nk = Math.floor(rx / 4.2);
    for (let k = 0; k < nk; k++) {
      if (![0, 1, 3, 4, 5].includes(k % 7)) continue;
      const t = (12 + (k * 156) / nk) * (Math.PI / 180), ex = px + rx * Math.cos(t), ey = py + oy + ry * Math.sin(t);
      keys += `<path d="M${n1(ex)} ${n1(ey)}L${n1(ex - Math.cos(t) * 9)} ${n1(ey - Math.sin(t) * 6.5)}" stroke="#23263a" stroke-width="3.1"/>`;
    }
    ground += keys;
  }
  for (let i = 0; i < 26; i++) { const { x, y } = spot('piano', 0.3, 1.0, 25); put(y, `<path d="M${n1(x)} ${n1(y + 2)}v3" stroke="#3a2818" stroke-width="1.6"/><ellipse cx="${n1(x)}" cy="${n1(y - 6)}" rx="3.2" ry="9" fill="${pick(['#3f6b4a', '#4c7a52', '#2f5c40'])}"/>`); }
  for (let i = 0; i < 5; i++) { const { x, y } = spot('piano', 0.4, 0.95, 18); put(y, `<g transform="translate(${n0(x)} ${n0(y)})"><path d="M-8 0v-7M8 0v-7M0 0v-7" stroke="#23263a" stroke-width="1.6"/><path d="M-12 -7q12 -9 24 0z" fill="#23263a"/><path d="M-9 0h18" stroke="#f6f1e0" stroke-width="2"/></g>`); }

  // ---------- music creation: lavender rows, rings like sound spreading, and stone pipes that grow outward
  for (let i = 0; i < 12; i++) {
    const { x, y } = spot('music', 0.27, 0.55, 22), fw = 30 + rnd() * 20, fh = 16 + rnd() * 10;
    let rows = '';
    for (let j = 2; j < fh; j += 4) rows += `<path d="M${n0(-fw / 2 + 1)} ${n1(-fh / 2 + j)}h${n0(fw - 2)}" stroke="${pick(['#7b5fd0', '#9a7fe0', '#6a4fb3'])}" stroke-width="2.4" stroke-linecap="round"/>`;
    ground += `<g transform="translate(${n0(x)} ${n0(y)}) rotate(${n0(-30 + rnd() * 60)})"><rect x="${n0(-fw / 2)}" y="${n0(-fh / 2)}" width="${n0(fw)}" height="${n0(fh)}" rx="2" fill="#c9bfe6" stroke="#5a4a86" stroke-width="1"/>${rows}</g>`;
  }
  const [mx, my] = P(ang('music'), 0.66);
  for (let i = 0; i < 10; i++) {
    const rx = 22 + i * 20, pts: Pt[] = [];
    for (let d = 0; d < 360; d += 20) { const t = (d * Math.PI) / 180, k = 1 + 0.09 * Math.sin(3 * t + i) + 0.05 * Math.sin(5 * t + i * 2); pts.push([mx + rx * k * Math.cos(t), my + rx * 0.72 * k * Math.sin(t)]); }
    ground += `<path d="${smoothClosed(pts)}" fill="${i === 0 ? '#6fd0d6' : 'none'}" stroke="#5a3fae" stroke-width="${i % 2 === 0 ? 2.2 : 1.1}" opacity="${(0.8 - i * 0.05).toFixed(2)}"/>`;
  }
  for (let i = 0; i < 20; i++) {
    const { x, y, f } = spot('music', 0.38, 1.0, 24), n = 3 + Math.floor(rnd() * 4), top = 7 + f * 20;
    let pipes = '';
    for (let j = 0; j < n; j++) { const h = top * (0.55 + 0.45 * Math.sin(((j + 0.5) / n) * Math.PI)) + rnd() * 3; pipes += `<rect x="${n1(x + (j - n / 2) * 4.4)}" y="${n1(y - h)}" width="4" height="${n1(h)}" fill="${j % 2 ? '#6c5a9c' : '#8474b8'}" stroke="#3d3260" stroke-width="0.7"/><rect x="${n1(x + (j - n / 2) * 4.4)}" y="${n1(y - h)}" width="4" height="1.8" fill="#d9cff5"/>`; }
    put(y, pipes);
  }
  for (let i = 0; i < 12; i++) { const { x, y } = spot('music', 0.3, 0.95, 24); ground += `<path d="M${n1(x - 5)} ${n1(y)}q5 -7 10 0M${n1(x - 9)} ${n1(y + 1)}q9 -13 18 0M${n1(x - 13)} ${n1(y + 2)}q13 -19 26 0" fill="none" stroke="#fff6dc" stroke-width="1.1" opacity="0.6" stroke-linecap="round"/>`; }
  for (let i = 0; i < 14; i++) { const { x, y } = spot('music', 0.3, 0.98, 24); put(y, tree(x, y, 4 + rnd() * 2.5, leaf(pick(['#7d6bb8', '#9a86d6', '#5e8f86']), x), '#d9cff5')); }

  // ---------- the water: river, lake, reeds, lilies, and sandbars where the river meets the sea
  const rv = smoothOpen(river());
  ground += `<path d="${rv}" fill="none" stroke="#2f7f95" stroke-width="31" stroke-linecap="round"/><path d="${rv}" fill="none" stroke="#8fd0de" stroke-width="25" stroke-linecap="round"/><path d="${rv}" fill="none" stroke="#b9e6ee" stroke-width="7" stroke-linecap="round" stroke-dasharray="30 26" opacity="0.7"/>`;
  for (let y = 600; y < 930; y += 22 + rnd() * 26) { const side = rnd() < 0.5 ? -1 : 1, x = riverX(y) + side * (24 + rnd() * 10); put(y, `<path d="M${n1(x)} ${n1(y + 3)}v-6" stroke="#4a3320" stroke-width="1.6"/><path d="M${n1(x - 6)} ${n1(y)}q1 -11 6 -11t6 11q-3 -5 -6 -5t-6 5z" fill="#9cc37a" stroke="#5f8a4a" stroke-width="0.7"/>`); }
  const lake: Pt[] = [], [l1, l2] = lakePhase();
  for (let d = 0; d < 360; d += 20) { const t = (d * Math.PI) / 180, k = 1 + 0.07 * Math.sin(3 * t + l1) + 0.05 * Math.sin(4 * t + l2); lake.push([CX + 92 * k * Math.cos(t), CY + 60 * k * Math.sin(t)]); }
  ground += `<path d="${smoothClosed(lake)}" fill="url(#lake)" stroke="#2f7f95" stroke-width="3"/><path d="M${CX - 60} ${CY - 18}q14 -6 28 0 M${CX + 10} ${CY + 26}q14 -6 28 0 M${CX + 30} ${CY - 26}q10 -5 20 0" fill="none" stroke="#e9f8fb" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>`;
  if (W) ground += `<path d="${smoothClosed(lake.map(([x, y]) => [CX + (x - CX) * 0.9, CY + (y - CY) * 0.9]))}" fill="none" stroke="#f4fbfc" stroke-width="11" opacity="0.7"/>`;
  for (let i = 0; i < 18; i++) {
    const t = rnd() * Math.PI * 2, x = CX + 84 * Math.cos(t), y = CY + 52 * Math.sin(t);
    if (i % 2) ground += `<path d="M${n1(x)} ${n1(y)}v-9M${n1(x + 3)} ${n1(y + 1)}v-7M${n1(x - 3)} ${n1(y + 1)}v-6" stroke="#4f8650" stroke-width="1.4" stroke-linecap="round"/>`;
    else ground += `<path d="M${n1(x * 0.96 + CX * 0.04)} ${n1(y * 0.96 + CY * 0.04)}m-4 0a4 2.6 0 1 0 8 0a4 2.6 0 1 0 -8 0" fill="#6fae5a" stroke="#3f7a3a" stroke-width="0.7"/>`;
  }
  s += ground;
  tall.sort((a, b) => a[0] - b[0]);
  s += tall.map((t) => t[1]).join('');
  s += '<rect width="1240" height="1000" fill="url(#shade)"/></g>';
  for (let i = 0; i < 3; i++) { const x = riverX(940) + (i - 1) * 22 + rnd() * 8, y = 948 + i * 9; s += `<ellipse cx="${n0(x)}" cy="${n0(y)}" rx="${n0(9 + rnd() * 6)}" ry="3.6" fill="#efe0b4" stroke="#b9a777" stroke-width="0.8" opacity="0.9"/>`; }

  s += `<path d="${isle}" fill="none" stroke="#3b4a36" stroke-width="1.4" opacity="0.7"/>`;
  s += '<g transform="translate(516 486)" filter="url(#shadow)"><path d="M-14 4v-12l14 -9l14 9v12z" fill="#fff6dc" stroke="#23263a" stroke-width="1.6" stroke-linejoin="round"/><path d="M-17 -7l17 -11l17 11" fill="none" stroke="#0b7f8c" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><rect x="-4" y="-4" width="8" height="8" fill="#23263a"/></g>';
  s += '<rect width="1240" height="1000" filter="url(#grain)" opacity="0.5" style="mix-blend-mode: multiply"/>';
  s += '<g transform="translate(1168 96)" fill="none" stroke="#e8d9ae" stroke-width="1.4" opacity="0.9"><circle r="30"/><circle r="24" stroke-dasharray="1 4"/><path d="M0 -40L6 0L0 40L-6 0z" fill="#e8d9ae" fill-opacity="0.9"/><path d="M-40 0L0 -6L40 0L0 6z" fill="#e8d9ae" fill-opacity="0.35"/></g>';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1240 1000" width="1240" height="1000">${s}</svg>`;
}

// One picture per seed, made once and kept, so moving around never redraws the land.
const cache = new Map<string, string>();
/** The address of the land's picture (kept for as long as the window is open). */
export function terrainURL(seed: number, season: Season = 'summer'): string {
  const key = `${seed}-${season}`;
  let url = cache.get(key);
  if (!url) { url = URL.createObjectURL(new Blob([terrainSVG(seed, season)], { type: 'image/svg+xml' })); cache.set(key, url); }
  return url;
}
