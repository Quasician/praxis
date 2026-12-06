// 6.7 The whole day on "Your day": besides your blocks, the strip shows the rest of your day from Arete's side: last
// night's sleep and when you woke, the day's meals (planned by the grocery autopilot, or eaten), the workouts you
// actually did at the times you did them, and tonight's bedtime. Pure: Arete's answers in, things to draw out.

export type MealSlotName = "breakfast" | "lunch" | "dinner" | "snack";

/** What the strip reads from Arete's engine for one day (shapes trimmed to what is used). */
export interface DayLifeInput {
  /** Meals logged that day. */
  meals: { slot: string; description: string; kcal: number | null }[];
  /** The grocery autopilot's menu for that day. */
  planned: { slot: string; description: string; kcal: number | null }[];
  /** Sessions done that day: training and practices, from any source. */
  sessions: { kind: string; source: string; startedAt: string | null; durationSec: number | null; title: string | null }[];
  /** The night that ended that morning: minutes asleep, fell asleep and woke ("HH:MM", local), each when known. */
  night: { minutes: number | null; start?: string | null | undefined; end?: string | null | undefined } | null;
  /** When you aim to be asleep, "HH:MM". */
  bedtime: string | null;
}

export type LifeKind = "sleep" | "meal" | "workout" | "bed";

/** One thing on the strip: minutes of the day (start, end), a short label and a longer tooltip. */
export interface LifeItem {
  key: string;
  kind: LifeKind;
  start: number;
  end: number;
  label: string;
  title: string;
  /** done: it happened (slept, eaten, trained); planned: the menu's meal not logged yet, or tonight's bedtime. */
  state: "done" | "planned";
}

export interface DayLife {
  items: LifeItem[];
  /** Sessions done with no time of day (logged by hand): shown beside the strip rather than at a made-up time. */
  untimed: { key: string; label: string }[];
}

/** Physical training kinds (Arete's TRAINING_KINDS): the strip's workouts. Practices like piano or reading aren't. */
const TRAINING = new Set(["lift", "row", "climb", "hike", "run", "walk", "other"]);
const KIND_WORD: Record<string, string> = { lift: "Lift", row: "Row", climb: "Climb", hike: "Hike", run: "Run", walk: "Walk", other: "Workout" };
const SLOT_WORD: Record<MealSlotName, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };
/** When each meal usually is, minutes of the day. Breakfast moves later on a late morning (see `mealAt`). */
export const MEAL_AT: Record<MealSlotName, number> = { breakfast: 8 * 60, lunch: 12 * 60 + 30, snack: 15 * 60 + 30, dinner: 18 * 60 + 30 };
const SLOTS: MealSlotName[] = ["breakfast", "lunch", "snack", "dinner"];
/** The shortest a thing is drawn, so a 10-minute walk or a meal is still something you can point at. */
const MIN_LEN = 30;

const isSlot = (s: string): s is MealSlotName => (SLOTS as string[]).includes(s);

/** "HH:MM" as minutes of the day, or null when it isn't a time. */
export function clockMin(hhmm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? "");
  if (!m?.[1] || !m[2]) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

const fmt = (min: number) => {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return `${(h % 12) || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const fmtLen = (min: number) => {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
};
const short = (s: string, n = 28) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** When a meal goes on the strip: its usual time, except breakfast, which is never before half an hour after you woke. */
export function mealAt(slot: MealSlotName, wake: number | null): number {
  if (slot !== "breakfast" || wake === null) return MEAL_AT[slot];
  return Math.min(10 * 60 + 30, Math.max(MEAL_AT.breakfast, wake + 30));
}

/**
 * The rest of the day, ready to draw. `day` is the local date (YYYY-MM-DD) the input describes, so a session's start
 * time is read on that day's clock.
 */
export function dayLife(input: DayLifeInput, day: string): DayLife {
  const items: LifeItem[] = [];
  const untimed: DayLife["untimed"] = [];

  // Last night: asleep until you woke, drawn from the start of the strip; the length when the watch knows it.
  const wake = clockMin(input.night?.end);
  const slept = input.night?.minutes ?? null;
  if (input.night && (wake !== null || slept !== null)) {
    const fell = clockMin(input.night.start);
    const len = slept !== null ? `Slept ${fmtLen(slept)}` : "Slept";
    items.push({
      key: "sleep", kind: "sleep", state: "done", start: 0, end: wake ?? 0,
      label: wake !== null ? `${len} · up ${fmt(wake)}` : len,
      title: [len, fell !== null ? `asleep ${fmt(fell)}` : "", wake !== null ? `woke ${fmt(wake)}` : ""].filter(Boolean).join(" · "),
    });
  }

  // Meals: what you logged for each slot, else what the menu planned for it (dashed until you log it).
  for (const slot of SLOTS) {
    const eaten = input.meals.filter((m) => m.slot === slot);
    const planned = input.planned.filter((m) => isSlot(m.slot) && m.slot === slot);
    const at = mealAt(slot, wake);
    const show = eaten.length ? eaten : planned;
    show.forEach((m, i) => {
      const done = eaten.length > 0;
      const kcal = m.kcal ? ` · ${m.kcal} kcal` : "";
      items.push({
        key: `meal:${slot}:${i}`, kind: "meal", state: done ? "done" : "planned",
        // A second meal in the same slot (two snacks) sits a little later, so the two don't cover each other.
        start: at + i * 45, end: at + i * 45 + MIN_LEN,
        label: `${SLOT_WORD[slot]} · ${short(m.description)}`,
        title: `${SLOT_WORD[slot]}: ${m.description}${kcal}${done ? "" : " · planned, not logged yet"}`,
      });
    });
  }

  // Workouts at the time you did them, as long as they took. One logged by hand has no time: it goes beside the strip.
  input.sessions.forEach((s, i) => {
    if (!TRAINING.has(s.kind)) return;
    const word = KIND_WORD[s.kind] ?? "Workout";
    const mins = s.durationSec ? Math.round(s.durationSec / 60) : null;
    const name = s.title && s.title.toLowerCase() !== word.toLowerCase() ? `${word} · ${short(s.title, 22)}` : word;
    const startedAt = s.startedAt ? new Date(s.startedAt) : null;
    const onDay = startedAt && !Number.isNaN(startedAt.getTime()) && localYmd(startedAt) === day;
    if (!onDay || !startedAt) {
      // A habit check-in is already a finished block on the strip; anything else logged without a time is listed.
      if (s.source !== "habit") untimed.push({ key: `w${i}`, label: mins ? `${name} · ${fmtLen(mins)}` : name });
      return;
    }
    const start = startedAt.getHours() * 60 + startedAt.getMinutes();
    items.push({
      key: `w${i}`, kind: "workout", state: "done", start, end: Math.min(24 * 60, start + Math.max(MIN_LEN, mins ?? 0)),
      label: mins ? `${name} · ${fmtLen(mins)}` : name,
      title: `${name}${mins ? ` · ${fmtLen(mins)}` : ""} · started ${fmt(start)}${s.source !== "manual" && s.source !== "habit" ? ` (${sourceWord(s.source)})` : ""}`,
    });
  });

  // Tonight's bedtime: a bedtime after midnight sits at the end of the strip.
  const bed = clockMin(input.bedtime);
  if (bed !== null) {
    const at = bed < 12 * 60 ? 24 * 60 - 1 : bed;
    items.push({ key: "bed", kind: "bed", state: "planned", start: at, end: at, label: `Bed ${fmt(bed)}`, title: `Tonight's bedtime: asleep by ${fmt(bed)}` });
  }

  items.sort((a, b) => a.start - b.start || a.key.localeCompare(b.key));
  return { items, untimed };
}

const localYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const sourceWord = (s: string) => ({ hevy: "Hevy", concept2: "Concept2", garmin: "Garmin" } as Record<string, string>)[s] ?? s;
