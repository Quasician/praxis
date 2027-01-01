// Inside one place: its wall, where the proof hangs. And the gate at the end of a level.
import type { AtlasLook, Find, Hobby, Place, Proof } from "../domain/atlas";
import { esc, DEFS } from "./geom";
import { glyph } from "./finds";
import { lookOf } from "./look";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2027-01-03T19:40" as "3 Jan 2027". */
export const dayWords = (at: string) => `${Number(at.slice(8, 10))} ${MONTHS[Number(at.slice(5, 7)) - 1] ?? ""} ${at.slice(0, 4)}`;
const FROM = { rowing: "From your rowing", lifting: "From your lifting" } as const;

/** Breaks a note into lines that fit a frame; the last line ends in an ellipsis when there was more. */
export function wrap(text: string, width: number, most: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word;
    if (next.length <= width) { cur = next; continue; }
    if (cur) lines.push(cur);
    cur = word.length > width ? `${word.slice(0, width - 1)}…` : word;
  }
  if (cur) lines.push(cur);
  if (lines.length <= most) return lines;
  const kept = lines.slice(0, most), last = kept[most - 1] ?? "";
  kept[most - 1] = `${last.slice(0, Math.max(0, width - 1))}…`;
  return kept;
}

function frame(x: number, y: number, w: number, h: number, p: Proof, tilt: number) {
  const cx = x + w / 2, lines = wrap(p.note ?? "", Math.floor((w - 44) / 8.2), 4);
  const from = p.from ? FROM[p.from] : "";
  let s = `<g transform="rotate(${tilt} ${cx} ${y})" filter="url(#f-shadow-lg)"><path d="M${cx - 40} ${y}L${cx} ${y - 26}L${cx + 40} ${y}" fill="none" stroke="#1b2a36" stroke-width="2"/><circle cx="${cx}" cy="${y - 26}" r="4" fill="#e8d9ae" stroke="#1b2a36" stroke-width="1.5"/>`;
  s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#3f2a19" stroke="#1b1208" stroke-width="2"/><rect x="${x + 10}" y="${y + 10}" width="${w - 20}" height="${h - 20}" fill="#fffdf6"/>`;
  s += `<text class="isl-display" x="${x + 24}" y="${y + 42}" font-size="18" font-weight="700" fill="#1d2433">${esc(dayWords(p.at))}</text>`;
  lines.forEach((l, i) => { s += `<text x="${x + 24}" y="${y + 70 + i * 21}" font-size="15" fill="#1d2433">${esc(l)}</text>`; });
  if (!lines.length && !from) s += `<text x="${x + 24}" y="${y + 70}" font-size="15" fill="#5d584c">Proven this day.</text>`;
  if (from) s += `<text x="${x + 24}" y="${y + h - 24}" font-size="13" font-weight="700" fill="#0b7f8c">${from}</text>`;
  return `${s}</g>`;
}

/** The wall of one place: every piece of proof hung there, newest first; an empty frame while there is none. */
export function renderWall(look: AtlasLook, place: Place, find: Find | null): string {
  const paint = lookOf(place.hobby.id), state = look.state(place.id), charted = look.charted(place.id);
  const proofs = look.proofs(place.id);
  let s = `<rect width="1240" height="1000" fill="url(#g-room)"/>`;
  s += `<ellipse cx="620" cy="420" rx="560" ry="380" fill="url(#g-light)"/>`;
  s += `<rect x="0" y="724" width="1240" height="18" fill="url(#g-paper)"/><rect x="0" y="742" width="1240" height="14" fill="#e8d9ae"/><rect x="0" y="756" width="1240" height="244" fill="url(#g-floor)"/>`;
  if (proofs.length) {
    const shown = proofs.slice(0, 6), cols = Math.min(3, shown.length), rows = Math.ceil(shown.length / 3);
    const w = rows > 1 ? 320 : 360, h = rows > 1 ? 210 : 250, gap = 44;
    shown.forEach((p, i) => {
      const r = Math.floor(i / 3), inRow = Math.min(cols, shown.length - r * 3), c = i % 3;
      const x0 = 620 - (inRow * w + (inRow - 1) * gap) / 2;
      s += frame(x0 + c * (w + gap), (rows > 1 ? 150 : 250) + r * (h + 70), w, h, p, ((i * 7) % 5) - 2);
    });
    if (proofs.length > shown.length) s += `<text x="620" y="722" text-anchor="middle" font-size="15" fill="#fff6dc">and ${proofs.length - shown.length} more before these</text>`;
  } else if (!charted) {
    s += `<g fill="#eef2ea" opacity="0.92" filter="url(#f-mist)"><circle cx="360" cy="330" r="190"/><circle cx="620" cy="280" r="230"/><circle cx="880" cy="340" r="190"/><circle cx="500" cy="520" r="170"/><circle cx="760" cy="520" r="170"/></g>`;
    s += `<text class="isl-display" x="620" y="420" text-anchor="middle" font-size="30" font-weight="700" fill="#1d2433">Not charted yet</text>`;
  } else {
    const line = state === "proven" ? "Yours before the map began" : look.found(place.id) ? "Cleared from the other side" : "Nothing hangs here yet";
    s += `<rect x="440" y="230" width="360" height="260" rx="4" fill="none" stroke="#e8d9ae" stroke-width="3" stroke-dasharray="10 8" opacity="0.8"/><text x="620" y="368" text-anchor="middle" font-size="18" fill="#fff6dc">${line}</text>`;
  }
  if (find && look.found(place.id)) {
    s += `<g filter="url(#f-shadow-lg)"><rect x="470" y="792" width="300" height="78" rx="8" fill="#fff6dc" stroke="#23263a" stroke-width="2"/><rect x="484" y="802" width="58" height="58" rx="8" fill="#b9cc86"/>${glyph(find.type, 513, 834, 1.5)}<text x="556" y="826" font-size="13" fill="#5d584c">Found here</text><text class="isl-display" x="556" y="850" font-size="18" font-weight="700" fill="#1d2433">${esc(find.name)}</text></g>`;
  }
  s += `<rect width="1240" height="1000" filter="url(#f-grain)" opacity="0.45" style="mix-blend-mode: multiply" pointer-events="none"/>`;
  return `<svg viewBox="0 0 1240 1000" role="img" aria-label="${esc(`${place.name}: the proof that hangs here.`)}">
<defs>${DEFS}<linearGradient id="g-room" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#20384a"/><stop offset="1" stop-color="#2c4a5c"/></linearGradient><linearGradient id="g-paper" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${paint.wall[0]}"/><stop offset="1" stop-color="${paint.wall[1]}"/></linearGradient><radialGradient id="g-light" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffe9a3" stop-opacity="0.3"/><stop offset="0.55" stop-color="#ffe9a3" stop-opacity="0.12"/><stop offset="1" stop-color="#ffe9a3" stop-opacity="0"/></radialGradient><linearGradient id="g-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a6a4c"/><stop offset="1" stop-color="#5f4631"/></linearGradient></defs>
${s}</svg>`;
}

/** A gate: the end of a level. It only opens for one finished piece. `status` is none when every gate is open. */
export function renderGate(h: Hobby, status: "none" | "reach" | "far"): string {
  const open = status === "none", paint = lookOf(h.id);
  let s = `<rect width="1240" height="1000" fill="url(#g-room)"/>`;
  s += `<rect x="0" y="0" width="1240" height="1000" fill="url(#g-stone)"/>`;
  for (let y = 60; y < 900; y += 56) for (let x = (y / 56) % 2 ? -60 : 0; x < 1240; x += 120) s += `<rect x="${x}" y="${y}" width="118" height="54" rx="4" fill="none" stroke="#1b2a36" stroke-width="2" opacity="0.5"/>`;
  s += `<ellipse cx="620" cy="560" rx="430" ry="400" fill="url(#g-light)"/>`;
  // the arch, and what shows through it
  s += `<path d="M380 900V470a240 240 0 0 1 480 0v430z" fill="#1b2a36" stroke="#e8d9ae" stroke-width="14" stroke-linejoin="round"/>`;
  s += `<path d="M402 900V470a218 218 0 0 1 436 0v430z" fill="url(#g-beyond)"/>`;
  s += `<g clip-path="url(#c-arch)"><ellipse cx="620" cy="930" rx="330" ry="150" fill="${paint.top[0]}"/><ellipse cx="500" cy="760" rx="150" ry="70" fill="${paint.top[1]}" opacity="0.8"/><ellipse cx="730" cy="700" rx="170" ry="80" fill="${paint.top[0]}" opacity="0.7"/><g fill="#eef2ea" opacity="0.9" filter="url(#f-mist)"><circle cx="470" cy="560" r="90"/><circle cx="620" cy="500" r="110"/><circle cx="770" cy="570" r="95"/><circle cx="560" cy="660" r="80"/><circle cx="700" cy="680" r="80"/></g></g>`;
  if (!open) {
    // two doors, banded in iron
    s += `<path d="M402 900V470a218 218 0 0 1 218 -218V900z" fill="#7a4a21" stroke="#23263a" stroke-width="5"/><path d="M838 900V470a218 218 0 0 0 -218 -218V900z" fill="#6b3f1c" stroke="#23263a" stroke-width="5"/>`;
    for (const y of [420, 600, 780]) s += `<path d="M402 ${y}h436" stroke="#23263a" stroke-width="16"/><path d="M402 ${y}h436" stroke="#4a4f66" stroke-width="9"/>`;
    for (let x = 430; x < 830; x += 38) for (const y of [420, 600, 780]) s += `<circle cx="${x}" cy="${y}" r="3" fill="#c9cde0"/>`;
    s += `<circle cx="590" cy="640" r="15" fill="none" stroke="#ffd45e" stroke-width="6"/><circle cx="650" cy="640" r="15" fill="none" stroke="#ffd45e" stroke-width="6"/>`;
    if (status === 'reach') s += `<circle cx="620" cy="640" r="70" fill="none" stroke="#ffd45e" stroke-width="5"/>`;
  }
  s += `<path d="M590 214h60l14 34h-88z" fill="#ffd45e" stroke="#23263a" stroke-width="4" stroke-linejoin="round"/>`;
  s += `<rect x="0" y="892" width="1240" height="14" fill="#e8d9ae"/><rect x="0" y="906" width="1240" height="94" fill="url(#g-floor)"/>`;
  if (!open) {
    const piece = h.gatePiece, tw = Math.max(420, piece.length * 9.4 + 60);
    s += `<g filter="url(#f-shadow-lg)"><rect x="${620 - tw / 2}" y="300" width="${tw}" height="84" rx="8" fill="#fff6dc" stroke="#23263a" stroke-width="3"/><text x="620" y="332" text-anchor="middle" font-size="13" fill="#7a4a21">${status === "reach" ? "In reach. This gate opens for" : "This gate opens for"}</text><text class="isl-display" x="620" y="362" text-anchor="middle" font-size="18" font-weight="700" fill="#1d2433">${esc(piece)}</text></g>`;
  }
  s += `<rect width="1240" height="1000" filter="url(#f-grain)" opacity="0.45" style="mix-blend-mode: multiply" pointer-events="none"/>`;
  return `<svg viewBox="0 0 1240 1000" role="img" aria-label="${esc(open ? `Every gate in ${h.name} is open` : `A gate in ${h.name}`)}">
<defs>${DEFS}<linearGradient id="g-room" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#20384a"/><stop offset="1" stop-color="#2c4a5c"/></linearGradient><linearGradient id="g-stone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a5568"/><stop offset="1" stop-color="#2a4254"/></linearGradient><radialGradient id="g-light" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffe9a3" stop-opacity="0.28"/><stop offset="1" stop-color="#ffe9a3" stop-opacity="0"/></radialGradient><linearGradient id="g-beyond" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd3e6"/><stop offset="1" stop-color="#e6f3dc"/></linearGradient><linearGradient id="g-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a6a4c"/><stop offset="1" stop-color="#5f4631"/></linearGradient><clipPath id="c-arch"><path d="M402 900V470a218 218 0 0 1 436 0v430z"/></clipPath></defs>
${s}</svg>`;
}
