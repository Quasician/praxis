// The small pictures of hidden finds. Which place hides what is the seed's to say (findFor, src/domain/atlas.ts).
import type { FindType } from "../domain/atlas";

const O = 'stroke="#23263a" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"';
const SHAPES: Record<FindType, string> = {
  falls: `<path d="M-8 8V-7q8 -5 16 0V8z" fill="#9aa39a" ${O}/><path d="M-3 -8V7M1 -9V7M5 -7V7" stroke="#bfe6ef" stroke-width="2.2"/><ellipse cx="1" cy="9" rx="9" ry="3" fill="#8fd0de" ${O}/>`,
  ruin: `<path d="M-8 8V-5M-1 8V-7M6 8V-3" stroke="#f3e6c6" stroke-width="3.6"/><path d="M-8 8V-5M-1 8V-7M6 8V-3" fill="none" ${O}/><path d="M-10 -6h12" stroke="#23263a" stroke-width="2.4"/><path d="M-11 8h20" ${O}/>`,
  stones: `<path d="M-9 8l1 -11q2 -2 4 0l1 11zM-1 8l1 -15q2 -2 4 0l1 15zM6 8l0.6 -8q1.6 -2 3.2 0l0.6 8z" fill="#9aa39a" ${O}/>`,
  mill: `<path d="M-4 8l1.6 -12h4.8l1.6 12z" fill="#fff6dc" ${O}/><path d="M0 -5l-8 -5M0 -5l8 -5M0 -5l-5 8M0 -5l5 8" stroke="#23263a" stroke-width="1.8"/><circle cx="0" cy="-5" r="1.6" fill="#c8433e"/>`,
  tower: `<path d="M-4 8V-6h-1.5v-3h2v1.6h2V-9h1v1.6h2V-9h2v3H5V8z" fill="#e8d9ae" ${O}/><path d="M0 -9v-6l6 2.4l-6 2.4" fill="#c8433e" ${O}/>`,
  cabin: `<path d="M-7 8V0l7 -6l7 6v8z" fill="#c59f6c" ${O}/><path d="M-9 1l9 -8l9 8" fill="none" stroke="#7a4a21" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/><rect x="-2" y="2" width="4" height="6" fill="#23263a"/>`,
  cave: `<path d="M-10 8q1 -15 10 -15t10 15z" fill="#8a8d80" ${O}/><path d="M-4 8q0 -8 4 -8t4 8z" fill="#23263a"/>`,
  pond: `<ellipse cx="0" cy="4" rx="10" ry="5" fill="#8fd0de" ${O}/><path d="M6 2v-9M8.5 3v-7M-7 2v-6" stroke="#4f8650" stroke-width="1.6" stroke-linecap="round"/>`,
  orchard: `<path d="M-6 8v-5M1 8v-6M7 8v-4" stroke="#4a3320" stroke-width="1.8"/><circle cx="-6" cy="0" r="4.4" fill="#4f8650" ${O}/><circle cx="1" cy="-2" r="5" fill="#5f9a56" ${O}/><circle cx="7" cy="1" r="4" fill="#4f8650" ${O}/><circle cx="-7" cy="-1" r="1.1" fill="#c8433e"/><circle cx="2" cy="-3" r="1.1" fill="#c8433e"/><circle cx="8" cy="1" r="1.1" fill="#c8433e"/>`,
  camp: `<path d="M-9 8l6 -12l6 12z" fill="#d9801a" ${O}/><path d="M-3 8l0 -5" stroke="#23263a" stroke-width="1.3"/><path d="M6 8q-2 -4 1.5 -7q2.5 3.5 0.5 7z" fill="#ffd45e" ${O}/>`,
  well: `<rect x="-5" y="1" width="10" height="7" rx="1" fill="#9aa39a" ${O}/><path d="M-5 1v-7M5 1v-7" stroke="#4a3320" stroke-width="1.6"/><path d="M-8 -5l8 -5l8 5z" fill="#7a4a21" ${O}/>`,
  shrine: `<path d="M-6 8V-4M6 8V-4" stroke="#c8433e" stroke-width="2.6" stroke-linecap="round"/><path d="M-10 -6q10 -4 20 0" fill="none" stroke="#c8433e" stroke-width="2.8" stroke-linecap="round"/><path d="M-7 -1h14" stroke="#c8433e" stroke-width="2"/>`,
  jetty: `<path d="M-9 2h16M-9 6h16" stroke="#7a4a21" stroke-width="3"/><path d="M-6 1v8M0 1v8M6 1v8" stroke="#4a3320" stroke-width="1.6"/>`,
  buoy: `<path d="M-4 6l2 -10h4l2 10z" fill="#c8433e" ${O}/><path d="M-3 0h6" stroke="#fff6dc" stroke-width="2.2"/><circle cx="0" cy="-6" r="1.8" fill="#ffd45e" ${O}/>`,
  boat: `<path d="M-9 2h18l-3 6h-12z" fill="#fff6dc" ${O}/><path d="M0 2V-9l7 8z" fill="#c8433e" ${O}/>`,
};

// The glyph for a find, centred on x, y. `extra` carries attributes for the wrapping group.
export function glyph(type: FindType, x: number, y: number, scale = 1, extra = '') {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale})" ${extra}><ellipse cx="0" cy="9" rx="10" ry="2.4" fill="#23263a" opacity="0.22"/>${SHAPES[type]}</g>`;
}
