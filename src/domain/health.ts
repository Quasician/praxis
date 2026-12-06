// 5.6 Connections: one place that says whether each thing Praxis depends on is working, so a quiet failure (a signed-out
// service, a weather check that stopped) shows up in red instead of being found by accident. Pure.
import type { AreteToday } from "./arete";

export type Health = "ok" | "warn" | "error" | "off";
export interface Row { id: string; name: string; state: Health; detail: string; fix?: string }

const HOUR = 3600e3;
const ago = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60e3));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

export interface HealthInput {
  now: number;
  todoist: { connected: boolean; error?: string | null; at?: number };
  calendars?: { calendars: number; errors: { name: string; error: string }[] } | null;
  wallpaper?: { enabled?: boolean; useWeather?: boolean; weather?: { at?: string } | null; error?: string | null; last?: { at?: string } | null } | null;
  claude?: boolean;
  /** writtenAt (5.16): when Arete last wrote its file, whatever day; null when there's no file. */
  arete?: { bridge: boolean; arete: AreteToday | null; writtenAt?: string | null } | null;
}

const NAMES = { hevy: "Hevy", concept2: "Concept2", todoist: "Todoist habits (Arete)", withings: "Withings", garmin: "Garmin" } as const;

export function connections(i: HealthInput): Row[] {
  const rows: Row[] = [];
  // Todoist: everything in Praxis comes from it.
  if (!i.todoist.connected) rows.push({ id: "todoist", name: "Todoist", state: "error", detail: "Not connected.", fix: "Connect Todoist in App and help." });
  else if (i.todoist.error) rows.push({ id: "todoist", name: "Todoist", state: "error", detail: i.todoist.error });
  else rows.push({ id: "todoist", name: "Todoist", state: "ok", detail: i.todoist.at ? `Up to date (${ago(i.now - i.todoist.at)})` : "Connected" });
  // Calendars.
  const c = i.calendars;
  if (c && c.calendars > 0) {
    rows.push(c.errors.length
      ? { id: "calendars", name: "Calendars", state: "error", detail: c.errors.map((e) => `${e.name}: ${e.error}`).join(" · ").slice(0, 200), fix: "Check the link under Calendars below." }
      : { id: "calendars", name: "Calendars", state: "ok", detail: `${c.calendars} calendar${c.calendars === 1 ? "" : "s"}` });
  }
  // The wallpaper and its weather.
  const w = i.wallpaper;
  if (w?.enabled) {
    rows.push(w.error ? { id: "wallpaper", name: "Wallpaper", state: "error", detail: w.error } : { id: "wallpaper", name: "Wallpaper", state: "ok", detail: w.last?.at ? `Drawn ${ago(i.now - Date.parse(w.last.at))}` : "On" });
    if (w.useWeather !== false) {
      const at = w.weather?.at ? Date.parse(w.weather.at) : NaN;
      rows.push(!Number.isFinite(at)
        ? { id: "weather", name: "Weather", state: "warn", detail: "No reading yet." }
        : i.now - at > 3 * HOUR
          ? { id: "weather", name: "Weather", state: "error", detail: `Last reading ${ago(i.now - at)}. The weather box is hidden until a new one comes in.` }
          : { id: "weather", name: "Weather", state: "ok", detail: `Read ${ago(i.now - at)}` });
    }
  }
  // Claude (brain dump, command bar, letters).
  if (i.claude !== undefined) rows.push(i.claude ? { id: "claude", name: "Claude", state: "ok", detail: "Connected" } : { id: "claude", name: "Claude", state: "off", detail: "Not connected (optional).", fix: "Set it up under Claude below." });
  // Arete, and what Arete syncs.
  const a = i.arete;
  if (a?.bridge) {
    const at = a.arete?.writtenAt ? Date.parse(a.arete.writtenAt) : NaN;
    // 5.16: no file at all is Arete not installed here (optional), not a failure; an old one says how old.
    const last = a.writtenAt ? Date.parse(a.writtenAt) : NaN;
    if (!a.arete && a.writtenAt === null) rows.push({ id: "arete", name: "Arete", state: "off", detail: "Not found on this PC (optional)." });
    else if (!a.arete) rows.push({ id: "arete", name: "Arete", state: "warn", detail: Number.isFinite(last) ? `Last heard from ${ago(i.now - last)}. Is it running?` : "No word from Arete today. Is it running?" });
    else rows.push(Number.isFinite(at) && i.now - at > 2 * HOUR
      ? { id: "arete", name: "Arete", state: "warn", detail: `Last heard from ${ago(i.now - at)}. Is it running?` }
      : { id: "arete", name: "Arete", state: "ok", detail: `v${a.arete.appVersion || "?"} · heard from ${Number.isFinite(at) ? ago(i.now - at) : "today"}` });
    for (const k of ["withings", "garmin", "hevy", "concept2", "todoist"] as const) {
      const s = a.arete?.sync?.[k];
      if (!s) continue;
      const age = i.now - Date.parse(s.at);
      rows.push(!s.ok
        ? { id: `arete-${k}`, name: NAMES[k], state: "error", detail: s.message || "The last sync failed.", fix: "Check it in Arete's Settings." }
        : age > (k === "garmin" ? 30 : 3) * HOUR
          ? { id: `arete-${k}`, name: NAMES[k], state: "warn", detail: `Last synced ${ago(age)}.` }
          : { id: `arete-${k}`, name: NAMES[k], state: "ok", detail: `${s.message || "Synced"} (${ago(age)})` });
    }
  }
  return rows;
}

/** 6.2 Sync now: what Arete's syncs answered, in a line. `null`: Arete's side didn't sync here (it isn't in Praxis). */
export function syncSaid(results: Partial<Record<keyof typeof NAMES, { ok: boolean; message?: string }>> | null): string {
  const done = "Todoist and calendars are up to date.";
  if (!results) return done;
  const order = (["withings", "garmin", "hevy", "concept2", "todoist"] as const).filter((k) => results[k]);
  if (!order.length) return `${done} Arete's syncs run in Arete for now.`;
  const ok = order.filter((k) => results[k]!.ok).map((k) => NAMES[k]);
  const bad = order.filter((k) => !results[k]!.ok);
  const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const said = [ok.length ? `Synced ${list(ok)}.` : ""];
  for (const k of bad) said.push(`${NAMES[k]} didn't sync: ${(results[k]!.message || "it failed").slice(0, 160)}`);
  return said.filter(Boolean).join(" ");
}

/** The worst state, for the top bar's dot. */
export const worst = (rows: Row[]): Health => (rows.some((r) => r.state === "error") ? "error" : rows.some((r) => r.state === "warn") ? "warn" : "ok");
