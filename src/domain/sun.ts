// Sunrise and sunset for the Horizon's sky (NOAA's simple solar formula; a few minutes' accuracy is plenty here).
// 6.4: the place comes from the computer's time zone (a city in that zone, or a guess from its offset), so the sky is
// right wherever you travel, with nothing to set. It only needs to feel right, not navigate a ship.

const rad = Math.PI / 180;
/** The Bay Area: where Pacific time puts the sky, and the place when there is no time zone at all. */
export const DEFAULT_LAT = 37.4, DEFAULT_LNG = -121.9;

export interface Place { lat: number; lng: number }

// A city for each common time zone: [lat, lng]. Pacific time keeps the Bay Area.
const ZONES: Record<string, readonly [number, number]> = {
  "America/Los_Angeles": [DEFAULT_LAT, DEFAULT_LNG], "America/Vancouver": [49.3, -123.1], "America/Tijuana": [32.5, -117],
  "America/Phoenix": [33.4, -112.1], "America/Denver": [39.7, -105], "America/Boise": [43.6, -116.2],
  "America/Edmonton": [53.5, -113.5], "America/Chicago": [41.9, -87.6], "America/Mexico_City": [19.4, -99.1],
  "America/Winnipeg": [49.9, -97.1], "America/New_York": [40.7, -74], "America/Toronto": [43.7, -79.4],
  "America/Detroit": [42.3, -83], "America/Indiana/Indianapolis": [39.8, -86.2], "America/Halifax": [44.6, -63.6],
  "America/St_Johns": [47.6, -52.7], "America/Anchorage": [61.2, -149.9], "Pacific/Honolulu": [21.3, -157.9],
  "America/Puerto_Rico": [18.5, -66.1], "America/Bogota": [4.7, -74.1], "America/Lima": [-12, -77],
  "America/Santiago": [-33.4, -70.7], "America/Argentina/Buenos_Aires": [-34.6, -58.4], "America/Sao_Paulo": [-23.5, -46.6],
  "Europe/London": [51.5, -0.1], "Europe/Dublin": [53.3, -6.3], "Europe/Lisbon": [38.7, -9.1], "Europe/Madrid": [40.4, -3.7],
  "Europe/Paris": [48.9, 2.4], "Europe/Brussels": [50.8, 4.4], "Europe/Amsterdam": [52.4, 4.9], "Europe/Berlin": [52.5, 13.4],
  "Europe/Zurich": [47.4, 8.5], "Europe/Rome": [41.9, 12.5], "Europe/Vienna": [48.2, 16.4], "Europe/Prague": [50.1, 14.4],
  "Europe/Copenhagen": [55.7, 12.6], "Europe/Oslo": [59.9, 10.8], "Europe/Stockholm": [59.3, 18.1], "Europe/Warsaw": [52.2, 21],
  "Europe/Helsinki": [60.2, 24.9], "Europe/Athens": [38, 23.7], "Europe/Istanbul": [41, 29], "Europe/Kiev": [50.5, 30.5],
  "Europe/Kyiv": [50.5, 30.5], "Europe/Moscow": [55.8, 37.6], "Africa/Cairo": [30, 31.2], "Africa/Lagos": [6.5, 3.4],
  "Africa/Nairobi": [-1.3, 36.8], "Africa/Johannesburg": [-26.2, 28], "Africa/Casablanca": [33.6, -7.6],
  "Asia/Dubai": [25.2, 55.3], "Asia/Jerusalem": [31.8, 35.2], "Asia/Tehran": [35.7, 51.4], "Asia/Karachi": [24.9, 67],
  "Asia/Kolkata": [19.1, 72.9], "Asia/Calcutta": [19.1, 72.9], "Asia/Kathmandu": [27.7, 85.3], "Asia/Dhaka": [23.8, 90.4],
  "Asia/Bangkok": [13.8, 100.5], "Asia/Jakarta": [-6.2, 106.8], "Asia/Ho_Chi_Minh": [10.8, 106.7], "Asia/Singapore": [1.35, 103.8],
  "Asia/Kuala_Lumpur": [3.1, 101.7], "Asia/Manila": [14.6, 121], "Asia/Shanghai": [31.2, 121.5], "Asia/Hong_Kong": [22.3, 114.2],
  "Asia/Taipei": [25, 121.5], "Asia/Seoul": [37.6, 127], "Asia/Tokyo": [35.7, 139.7], "Australia/Perth": [-31.9, 115.9],
  "Australia/Adelaide": [-34.9, 138.6], "Australia/Brisbane": [-27.5, 153], "Australia/Sydney": [-33.9, 151.2],
  "Australia/Melbourne": [-37.8, 145], "Pacific/Auckland": [-36.8, 174.8],
};
// Zones in the southern hemisphere's regions, for a zone the table doesn't name.
const SOUTH = /^(Australia|Antarctica)\/|^America\/(Argentina|Santiago|Montevideo|Asuncion|Sao_Paulo|La_Paz|Lima)|^Africa\/(Johannesburg|Maputo|Harare|Windhoek|Gaborone|Lusaka)|^Pacific\/(Auckland|Fiji|Tahiti|Noumea)/;

/**
 * Where the sky is drawn for a time zone: its city when the table knows it, otherwise the longitude its UTC offset
 * implies (15° an hour, `offsetMin` minutes east of UTC as in winter) at a middling latitude on the right side of the
 * equator. No zone (or "UTC") with no offset is the Bay Area.
 */
export function placeFor(zone: string | undefined, offsetMin?: number): Place {
  const known = zone ? ZONES[zone] : undefined;
  if (known) return { lat: known[0], lng: known[1] };
  if (offsetMin === undefined || !Number.isFinite(offsetMin)) return { lat: DEFAULT_LAT, lng: DEFAULT_LNG };
  const lng = Math.max(-180, Math.min(180, offsetMin / 4));
  return { lat: zone && SOUTH.test(zone) ? -30 : 40, lng };
}

/** This computer's place, from its time zone right now (follows a time zone changed while the app runs). */
export function herePlace(at = new Date()): Place {
  let zone: string | undefined;
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { zone = undefined; }
  // The standard (winter) offset: the larger gap of January's and July's, so summer time doesn't shift the guess.
  const y = at.getFullYear();
  const std = -Math.max(new Date(y, 0, 1).getTimezoneOffset(), new Date(y, 6, 1).getTimezoneOffset());
  return placeFor(zone, zone === "UTC" || zone === "Etc/UTC" ? undefined : std);
}

/** Minutes after local midnight of sunrise and sunset on that date, by default where this computer's time zone is. */
export function sunTimes(date: Date, lat?: number, lng?: number): { rise: number; set: number } {
  if (lat === undefined || lng === undefined) { const p = herePlace(date); lat ??= p.lat; lng ??= p.lng; }
  const start = new Date(date.getFullYear(), 0, 0);
  const doy = Math.floor((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - start.getTime()) / 864e5);
  const g = (2 * Math.PI / 365) * (doy - 1);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosHa = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl);
  const ha = Math.acos(Math.max(-1, Math.min(1, cosHa))) / rad;
  const tz = -date.getTimezoneOffset();                       // minutes east of UTC, DST included
  const noon = 720 - 4 * lng - eqTime + tz;
  return { rise: Math.round(noon - 4 * ha), set: Math.round(noon + 4 * ha) };
}

/** Sky colour stops across the timeline (as % of its span), from the real sunrise and sunset. */
export function skyStops(rise: number, set: number, from: number, to: number) {
  const pct = (m: number) => Math.max(0, Math.min(100, ((m - from) / (to - from)) * 100));
  return [
    ["--sky-night", pct(rise - 70)], ["--sky-dawn", pct(rise)], ["--sky-day", pct(rise + 90)],
    ["--sky-day", pct(set - 100)], ["--sky-gold", pct(set - 35)], ["--sky-dusk", pct(set + 15)], ["--sky-night", pct(set + 70)],
  ] as const;
}
