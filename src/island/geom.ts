// Small drawing helpers shared by the atlas's views. Everything returns SVG markup as a string; text that comes from
// outside (a place's name, a note) goes through `esc` first.
import { rng } from "../domain/atlas";

export type Pt = [number, number];
/** How a place is drawn: P proven, F fading, T tonight, X next up, N still under the mist. */
export type Mark = "P" | "F" | "T" | "X" | "N";

export const CX = 600, CY = 520, RX = 500, RY = 405;

// The island's shape comes from a seed: the same seed always gives the same coast, lake and river.
let AMP = [0.055, 0.04, 0.028, 0.016];
let PH = [1.1, 0.3, 2.0, 4.0];
let RIVER: Pt[] = [[606, 566], [622, 622], [598, 680], [628, 742], [606, 806], [620, 866], [610, 930], [616, 1000]];
let LAKE_PH: Pt = [0.6, 2];
export function setSeed(seed: number) {
  if (seed === 1) {
    AMP = [0.055, 0.04, 0.028, 0.016]; PH = [1.1, 0.3, 2.0, 4.0]; LAKE_PH = [0.6, 2];
    RIVER = [[606, 566], [622, 622], [598, 680], [628, 742], [606, 806], [620, 866], [610, 930], [616, 1000]];
    return;
  }
  const r = rng(seed * 7919 + 13);
  AMP = [0.04 + r() * 0.03, 0.028 + r() * 0.024, 0.018 + r() * 0.018, 0.01 + r() * 0.012];
  PH = PH.map(() => r() * Math.PI * 2);
  LAKE_PH = [r() * 6, r() * 6];
  RIVER = [566, 622, 680, 742, 806, 866, 930, 1000].map((y, i): Pt => [i === 0 ? 606 : 611 + (r() - 0.5) * 46, y]);
}
export const river = () => RIVER;
export const lakePhase = () => LAKE_PH;
// The river's x at a given y, for things that sit on or beside it.
export function riverX(y: number) {
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [x0, y0] = RIVER[i] as Pt, [x1, y1] = RIVER[i + 1] as Pt;
    if (y <= y1) return x0 + ((x1 - x0) * Math.max(0, y - y0)) / (y1 - y0);
  }
  return (RIVER[RIVER.length - 1] as Pt)[0];
}

// Radius of the island's coast at a compass angle (degrees, clockwise from north), as a fraction.
export function R(deg: number) {
  const t = (deg * Math.PI) / 180;
  return 1 + AMP[0] * Math.sin(3 * t + PH[0]) + AMP[1] * Math.sin(5 * t + PH[1]) + AMP[2] * Math.sin(7 * t + PH[2]) + AMP[3] * Math.sin(11 * t + PH[3]);
}

// A point on the island: angle, fraction of the way from the lake to the coast, sideways offset in px.
export function P(deg: number, f: number, perp = 0): Pt {
  const t = (deg * Math.PI) / 180;
  const r = R(deg);
  return [CX + f * RX * r * Math.sin(t) + perp * Math.cos(t), CY - f * RY * r * Math.cos(t) + perp * Math.sin(t)];
}

export function islandPath() {
  const pts: Pt[] = [];
  for (let d = 0; d < 360; d += 6) pts.push(P(d, 1));
  return smoothClosed(pts);
}

const n1 = (v: number) => v.toFixed(1);

export function smoothOpen(pts: readonly Pt[]) {
  let d = `M${n1(pts[0][0])} ${n1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
    d += `C${n1(p1[0] + (p2[0] - p0[0]) / 6)} ${n1(p1[1] + (p2[1] - p0[1]) / 6)} ${n1(p2[0] - (p3[0] - p1[0]) / 6)} ${n1(p2[1] - (p3[1] - p1[1]) / 6)} ${n1(p2[0])} ${n1(p2[1])}`;
  }
  return d;
}

export function smoothClosed(pts: readonly Pt[]) {
  const n = pts.length;
  let d = `M${n1(pts[0][0])} ${n1(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${n1(p1[0] + (p2[0] - p0[0]) / 6)} ${n1(p1[1] + (p2[1] - p0[1]) / 6)} ${n1(p2[0] - (p3[0] - p1[0]) / 6)} ${n1(p2[1] - (p3[1] - p1[1]) / 6)} ${n1(p2[0])} ${n1(p2[1])}`;
  }
  return d + 'Z';
}

export function esc(s: string | number) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Attributes that make an SVG group act as a link the keyboard can reach.
export function go(target: string, label: string) {
  return `data-go="${target}" tabindex="0" role="link" aria-label="${esc(label)}"`;
}

// Shared paint: gradients and filters every view uses.
export const DEFS = `
<radialGradient id="g-sea" cx="38%" cy="60%" r="85%"><stop offset="0" stop-color="#215f77"/><stop offset="0.6" stop-color="#153f58"/><stop offset="1" stop-color="#0e2a40"/></radialGradient>
<linearGradient id="g-beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffe9a3" stop-opacity="0.75"/><stop offset="1" stop-color="#ffe9a3" stop-opacity="0"/></linearGradient>
<filter id="f-b6" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
<filter id="f-shadow" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#0b1a24" flood-opacity="0.45"/></filter>
<filter id="f-shadow-lg" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="5" stdDeviation="5" flood-color="#081620" flood-opacity="0.55"/></filter>
<filter id="f-mist" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="34" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="10"/></filter>
<filter id="f-wisp" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="2" seed="9" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="30" xChannelSelector="G" yChannelSelector="R" result="d"/><feGaussianBlur in="d" stdDeviation="7"/></filter>
<filter id="f-sil" x="-20%" y="-20%" width="140%" height="140%"><feColorMatrix values="0 0 0 0 0.16  0 0 0 0 0.21  0 0 0 0 0.3  0 0 0 0.46 0"/><feGaussianBlur stdDeviation="0.9"/></filter>
<filter id="f-soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="9"/></filter>
<filter id="f-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 0.1  0 0 0 0 0.1  0 0 0 0 0.12  0 0 0 0.5 -0.12"/></filter>`;

// One place marker, shared by the island and the hobby view.
export function marker(x: number, y: number, s: Mark, col: string, r = 6.5) {
  const X = n1(x), Y = n1(y);
  if (s === 'P') return `<circle cx="${X}" cy="${Y}" r="${r}" fill="#fffdf6" stroke="${col}" stroke-width="${n1(r * 0.46)}"/>`;
  if (s === 'X') return `<circle cx="${X}" cy="${Y}" r="${r + 1.5}" fill="${col}" stroke="#fffdf6" stroke-width="${n1(r * 0.4)}"/>`;
  if (s === 'F') return `<circle cx="${X}" cy="${Y}" r="${r}" fill="#cfd3c4" stroke="#7f8577" stroke-width="${n1(r * 0.37)}" stroke-dasharray="3.2 2.5"/>`;
  if (s === 'T') return `<circle cx="${X}" cy="${Y}" r="${r * 4.4}" fill="#ffd45e" opacity="0.5" filter="url(#f-b6)"/><circle cx="${X}" cy="${Y}" r="${r * 2}" fill="none" stroke="#ffc928" stroke-width="3"/><circle cx="${X}" cy="${Y}" r="${r + 0.5}" fill="#fffdf6" stroke="${col}" stroke-width="${n1(r * 0.46)}"/>`;
  return `<circle cx="${X}" cy="${Y}" r="${r - 1.5}" fill="#fffdf6" fill-opacity="0.8" stroke="${col}" stroke-width="2" stroke-dasharray="2 2.6"/>`;
}

export function pill(x: number, y: number, text: string, opts: { fill?: string; color?: string; size?: number; anchor?: string; h?: number } = {}) {
  const { fill = '#23263a', color = '#fff6dc', size = 12, anchor = 'middle', h = 22 } = opts;
  const tw = text.length * size * 0.56 + 20;
  const x0 = anchor === 'middle' ? x - tw / 2 : anchor === 'end' ? x - tw : x;
  return `<rect x="${n1(x0)}" y="${n1(y - h / 2)}" width="${n1(tw)}" height="${h}" rx="${h / 2}" fill="${fill}"/><text x="${n1(x0 + tw / 2)}" y="${n1(y + size * 0.35)}" text-anchor="middle" font-size="${size}" font-weight="700" fill="${color}">${esc(text)}</text>`;
}
