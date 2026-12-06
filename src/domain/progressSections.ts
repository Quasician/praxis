// The combined app's Progress (docs/combined-app-checklist.md): one side list of sections, each with a line that says
// where it stands, worked out from what Arete's side already tells Praxis (its file, or its engine). Pure.
import type { AreteSync, AreteToday } from "./arete";
import type { AreteTraining } from "./training";

export const PROGRESS_SECTIONS = ["overview", "planning", "habits", "training", "sleep", "body", "food", "reading", "connections"] as const;
export type ProgressSection = (typeof PROGRESS_SECTIONS)[number];

export const SECTION_NAMES: Record<ProgressSection, string> = {
  overview: "Overview", planning: "Planning", habits: "Habits", training: "Training", sleep: "Sleep", body: "Body", food: "Food", reading: "Reading", connections: "Connections",
};

/** The services each section reads from, for the chips under its title and the dots in the side list. */
export type ServiceId = "todoist" | "hevy" | "concept2" | "garmin" | "withings" | "claude" | "obsidian";
export const SECTION_SOURCES: Record<ProgressSection, ServiceId[]> = {
  overview: [], planning: ["todoist"], habits: ["todoist", "hevy", "concept2", "garmin"], training: ["hevy", "concept2", "garmin"], sleep: ["garmin"],
  body: ["withings"], food: ["claude"], reading: ["todoist", "obsidian"], connections: [],
};
export const SERVICE_NAMES: Record<ServiceId, string> = {
  todoist: "Todoist", hevy: "Hevy", concept2: "Concept2", garmin: "Garmin", withings: "Withings", claude: "Claude", obsidian: "Obsidian",
};

/** A service as Arete last synced it: fine, failing, or not heard from (not connected, or never synced). */
export type ServiceState = "ok" | "failed" | "none";
export function serviceState(sync: AreteToday["sync"] | undefined, id: ServiceId): ServiceState {
  if (id === "claude" || id === "obsidian") return "none";
  const s: AreteSync | undefined = sync?.[id];
  return !s ? "none" : s.ok ? "ok" : "failed";
}

const hm = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, "0")}m`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * One line per Arete section, from Arete's side of today and its training history: what you'd want to know before
 * opening it. Empty when there's nothing to say yet. `today` is YYYY-MM-DD; weeks start on Monday.
 */
export function sectionLines(arete: AreteToday | null, training: AreteTraining | null, today: string): Partial<Record<ProgressSection, string>> {
  const out: Partial<Record<ProgressSection, string>> = {};
  if (arete) {
    const due = arete.habits.filter((h) => h.scheduledToday);
    const done = due.filter((h) => h.doneToday !== "none").length;
    const keep = arete.week?.keeping?.length ?? 0;
    const formedOrSticking = arete.habits.filter((h) => h.stage === "formed" || h.stage === "sticking").length;
    if (arete.habits.length) {
      out.habits = [due.length ? `${done} of ${due.length} done today` : "None due today",
        keep ? `${plural(keep, "to keep first", "to keep first")}` : formedOrSticking ? `${formedOrSticking} sticking or formed` : ""].filter(Boolean).join(" · ");
    }
    const body = arete.week?.body;
    if (body?.sleep?.nights) out.sleep = `${hm(body.sleep.avgMinutes)} a night · ${body.sleep.atGoal} of ${body.sleep.nights} at your goal`;
    if (body?.weight) {
      const c = body.weight.change;
      out.body = `${body.weight.trend.toFixed(1)} ${body.weight.units}${c === null ? "" : ` · ${c > 0 ? "+" : c < 0 ? "−" : "±"}${Math.abs(c).toFixed(1)} a week`}`;
    }
    out.food = arete.food.meals ? `${plural(arete.food.meals, "meal")} logged today` : "Nothing logged today";
    if (body?.food?.kcal) out.food += ` · about ${body.food.kcal.toLocaleString("en-US")} kcal a day`;
    const syncs = Object.values(arete.sync ?? {});
    const failed = syncs.filter((s) => !s.ok).length;
    if (syncs.length) out.connections = failed ? `${plural(failed, "sync")} failing` : `${syncs.length} syncing fine`;
  }
  const t = sessionsThisWeek(training, today);
  if (t) {
    const program = arete?.program ? ` · ${arete.program.name}, week ${arete.program.week} of ${arete.program.weeks}` : "";
    out.training = `${t.planned ? `${t.sessions} of ${t.planned} sessions this week` : `${plural(t.sessions, "session")} this week`}${program}`;
  }
  return out;
}

/** Sessions since Monday (weeks start on Monday) and how many the weekly plan has, or null with no training history. */
function sessionsThisWeek(training: AreteTraining | null, today: string): { sessions: number; planned: number } | null {
  if (!training?.days.length) return null;
  const d = new Date(`${today}T12:00:00`), monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const from = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  const sessions = training.days.filter((x) => x.date >= from && x.date <= today).reduce((n, x) => n + x.sessions.length, 0);
  return { sessions, planned: training.plan.reduce((n, kinds) => n + kinds.length, 0) };
}

/**
 * The combined app's Week recap: training, sleep and weight beside what got done, one short piece each (`b` in bold,
 * then `rest`), in that order and only those with data.
 */
export function weekRecap(arete: AreteToday | null, training: AreteTraining | null, today: string): { key: string; b: string; rest: string }[] {
  const out: { key: string; b: string; rest: string }[] = [];
  const t = sessionsThisWeek(training, today);
  if (t) out.push({ key: "sessions", b: t.planned ? `${t.sessions} of ${t.planned}` : String(t.sessions), rest: t.sessions === 1 && !t.planned ? "session" : "sessions" });
  const body = arete?.week?.body;
  if (body?.sleep?.nights) out.push({ key: "sleep", b: hm(body.sleep.avgMinutes), rest: "a night" });
  if (body?.weight) {
    const c = body.weight.change;
    out.push({ key: "weight", b: `${body.weight.trend.toFixed(1)} ${body.weight.units}`, rest: c === null ? "trend" : `${c > 0 ? "+" : c < 0 ? "−" : "±"}${Math.abs(c).toFixed(1)} a week` });
  }
  return out;
}
