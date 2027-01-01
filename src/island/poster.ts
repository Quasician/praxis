// The yearly poster: the island as it stands at the end of the year, with the year's numbers under it.
import type { AtlasStats, Season } from "../domain/atlas";
import { esc } from "./geom";

export interface PosterView {
  /** The island's overlay, as renderAtlas draws it for the poster. */
  atlas: string;
  /** The address of the land's picture. */
  terrain: string;
  stats: AtlasStats;
  seed: number;
  season: Season;
  /** "1 January 2027". */
  date: string;
  year: number;
  yearEnd: boolean;
  hobbies: { name: string; col: string; found: number; total: number }[];
}

export function renderPoster(p: PosterView): string {
  const X = 300, W = 640, MX = X + 28, MW = W - 56, MH = (MW * 1000) / 1240, MY = 150;
  const ink = '#1d2433';
  let s = `<rect width="1240" height="1000" fill="url(#p-wall)"/><ellipse cx="620" cy="470" rx="560" ry="460" fill="url(#p-light)"/>`;
  s += `<g filter="url(#p-shadow)"><rect x="${X - 12}" y="16" width="${W + 24}" height="968" rx="4" fill="#2a1c12"/><rect x="${X}" y="28" width="${W}" height="944" fill="#f7f0dc"/></g>`;
  s += `<rect x="${X + 12}" y="40" width="${W - 24}" height="920" fill="none" stroke="${ink}" stroke-width="1.2" opacity="0.5"/>`;
  s += `<g text-anchor="middle" fill="${ink}"><text class="isl-display" x="620" y="112" font-size="30" font-weight="700">The island, ${p.year}</text><text x="620" y="138" font-size="13" font-style="italic">${p.yearEnd ? `as it stood on ${esc(p.date)}` : `so far, on ${esc(p.date)}`}</text></g>`;
  // the map itself: the same picture and the same overlay as the island view, at poster size
  s += `<g clip-path="url(#p-map)"><image href="${p.terrain}" x="${MX}" y="${MY}" width="${MW}" height="${MH.toFixed(1)}" preserveAspectRatio="none"/>${p.atlas.replace(/^<svg [^>]*>/, `<svg x="${MX}" y="${MY}" width="${MW}" height="${MH.toFixed(1)}" viewBox="0 0 1240 1000">`)}</g>`;
  s += `<rect x="${MX}" y="${MY}" width="${MW}" height="${MH.toFixed(1)}" rx="8" fill="none" stroke="${ink}" stroke-width="2"/>`;
  // the year in numbers
  const st = p.stats, nums: [number, string][] = [[st.places, 'places uncovered'], [st.finds, 'hidden finds'], [st.spans, 'crossings'], [st.lookouts, 'lookouts raised'], [st.gates, 'gates opened']];
  const y0 = MY + MH + 46;
  nums.forEach(([n, label], i) => {
    const cx = MX + (MW / nums.length) * (i + 0.5);
    s += `<g text-anchor="middle" fill="${ink}"><text x="${cx.toFixed(1)}" y="${y0.toFixed(1)}" class="isl-display" font-size="30" font-weight="700">${n}</text><text x="${cx.toFixed(1)}" y="${(y0 + 19).toFixed(1)}" font-size="12">${label}</text></g>`;
  });
  s += `<path d="M${MX} ${(y0 + 36).toFixed(1)}h${MW}" stroke="${ink}" stroke-width="1" opacity="0.4"/>`;
  // one line per hobby
  const colW = MW / 2, y1 = y0 + 62;
  p.hobbies.forEach((h, i) => {
    const cx = MX + (i % 2) * colW, cy = y1 + Math.floor(i / 2) * 31, bw = colW - 170;
    const col = h.col === '#23263a' ? '#4a4f7a' : h.col;
    s += `<g><circle cx="${cx + 6}" cy="${cy - 4}" r="5" fill="${col}"/><text x="${cx + 18}" y="${cy}" font-size="13" font-weight="700" fill="${ink}">${esc(h.name)}</text><rect x="${cx + 18}" y="${cy + 6}" width="${bw}" height="5" rx="2.5" fill="${ink}" opacity="0.14"/><rect x="${cx + 18}" y="${cy + 6}" width="${((bw * h.found) / h.total).toFixed(1)}" height="5" rx="2.5" fill="${col}"/><text x="${cx + colW - 18}" y="${cy}" text-anchor="end" font-size="12" fill="${ink}">${h.found} of ${h.total}</text></g>`;
  });
  s += `<text x="620" y="946" text-anchor="middle" font-size="12" fill="${ink}" opacity="0.75">Island no. ${p.seed} · grown once, never reshuffled · ${esc(p.season)}</text>`;
  return `<svg viewBox="0 0 1240 1000" role="group" aria-label="The yearly poster: the island as it stands, with this year's numbers.">
<defs><linearGradient id="p-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#20384a"/><stop offset="1" stop-color="#2c4a5c"/></linearGradient><radialGradient id="p-light" cx="50%" cy="45%" r="50%"><stop offset="0" stop-color="#ffe9a3" stop-opacity="0.22"/><stop offset="1" stop-color="#ffe9a3" stop-opacity="0"/></radialGradient><filter id="p-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="8" stdDeviation="9" flood-color="#081620" flood-opacity="0.6"/></filter><clipPath id="p-map"><rect x="${MX}" y="${MY}" width="${MW}" height="${MH.toFixed(1)}" rx="8"/></clipPath></defs>
${s}</svg>`;
}
