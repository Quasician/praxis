// The body at shutdown: the habits still open today, how the day's food stands against its targets, when to be
// asleep to get your night in, and what training tomorrow holds. Pure: the shutdown dialog hands it what Arete's
// engine knows (dayView's habits, foodTargets, the sleep goals, the training plan) and shows the lines it returns.
import { fmtSpan } from "../lib/dates";
import type { AreteHabit } from "./arete";
import { kindLabel } from "./training";

export interface EveningInput {
  /** Minutes since midnight now. */
  now: number;
  habits: AreteHabit[];
  /** What's eaten today and the day's targets (null without a weight goal or a weigh-in). */
  food: { eaten: { kcal: number; proteinG: number; meals: number }; targets: { kcal: number; proteinG: number } | null } | null;
  /** "HH:MM" goals from Arete's settings. */
  bedtime: string | null;
  wake: string | null;
  /** Time asleep a night you're aiming for, minutes. */
  sleepGoal: number | null;
  /** Training kinds planned tomorrow (row, lift…). */
  tomorrow: string[];
}

export interface EveningHabit { id: string; name: string; taskId: string | null; minimum: string; missTwice: boolean }
export interface Evening {
  habits: { due: number; done: number; open: EveningHabit[] } | null;
  food: { text: string; tone: "ok" | "warn" | null } | null;
  bed: { text: string; tone: "ok" | "warn" | null } | null;
  training: { text: string } | null;
}

const toMin = (t: string | null): number | null => {
  const m = t ? /^(\d{1,2}):(\d{2})$/.exec(t) : null;
  if (!m) return null;
  const h = Number(m[1]), mm = Number(m[2]);
  return h < 24 && mm < 60 ? h * 60 + mm : null;
};
const clock = (min: number) => { const x = ((Math.round(min) % 1440) + 1440) % 1440, h = Math.floor(x / 60), m = x % 60; return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`; };
const n = (x: number) => Math.round(x).toLocaleString("en-US");

/** The evening's lines; each is null when there's nothing to say about it. */
export function evening(i: EveningInput): Evening {
  // Habits: the ones scheduled today, with those still open first (a don't-miss-twice one before the rest).
  const due = i.habits.filter((h) => h.scheduledToday);
  const open = due.filter((h) => h.doneToday === "none")
    .sort((a, b) => Number(b.dontMissTwice) - Number(a.dontMissTwice))
    .map((h) => ({ id: h.id, name: h.name, taskId: h.taskIds[0] ?? null, minimum: h.minimum, missTwice: h.dontMissTwice }));
  const habits = due.length ? { due: due.length, done: due.length - open.length, open } : null;

  // Food: against the targets when there are some, else just what's logged.
  let food: Evening["food"] = null;
  if (i.food) {
    const { eaten, targets } = i.food;
    if (targets) {
      const left = targets.kcal - eaten.kcal, protein = targets.proteinG - eaten.proteinG;
      const kcal = left > 100 ? `${n(left)} kcal under your ${n(targets.kcal)} target` : left < -100 ? `${n(-left)} kcal over your ${n(targets.kcal)} target` : `right on your ${n(targets.kcal)} kcal target`;
      const pro = protein > 10 ? `${n(protein)} g of protein short` : "protein covered";
      food = {
        text: eaten.meals ? `${n(eaten.kcal)} kcal and ${n(eaten.proteinG)} g protein logged: ${kcal}, ${pro}.${protein > 25 && left > 150 ? " A protein-heavy snack would close both." : ""}`
          : `No meals logged today. Log them now while you remember (target ${n(targets.kcal)} kcal, ${n(targets.proteinG)} g protein).`,
        tone: !eaten.meals || left < -100 ? "warn" : protein <= 10 && left >= -100 ? "ok" : null,
      };
    } else if (eaten.meals) {
      food = { text: `${eaten.meals} meal${eaten.meals === 1 ? "" : "s"} logged today: ${n(eaten.kcal)} kcal, ${n(eaten.proteinG)} g protein.`, tone: null };
    } else food = { text: "No meals logged today. Log them now while you remember.", tone: "warn" };
  }

  // Bedtime: asleep by the bedtime goal, or early enough for the night's goal before the wake goal, whichever is earlier.
  let bed: Evening["bed"] = null;
  // Every time on one evening axis, from 5 AM today: 10 PM is 1320, midnight 1440, 1 AM tomorrow 1500.
  const tonight = (t: number) => { const x = ((t % 1440) + 1440) % 1440; return x < 300 ? x + 1440 : x; };   // till 5 AM it's still tonight
  const b = toMin(i.bedtime), w = toMin(i.wake);
  const options = [...(b != null ? [tonight(b)] : []), ...(w != null && i.sleepGoal ? [tonight(w - i.sleepGoal)] : [])];
  if (options.length) {
    const asleepBy = Math.min(...options);
    const left = asleepBy - tonight(i.now);
    const goal = w != null ? ` for ${fmtSpan(tonight(w) + (tonight(w) < asleepBy ? 1440 : 0) - asleepBy)} before ${clock(w)}` : "";
    bed = left > 180 ? { text: `Asleep by ${clock(asleepBy)}${goal}.`, tone: null }
      : left > 45 ? { text: `Asleep by ${clock(asleepBy)}${goal}: start winding down in ${fmtSpan(left - 30)}.`, tone: null }
      : left > 0 ? { text: `Asleep by ${clock(asleepBy)}${goal}: time to wind down now.`, tone: "warn" }
      : { text: `It's past ${clock(asleepBy)}, your time to be asleep${goal}. Close the day and go to bed.`, tone: "warn" };
  }

  // Tomorrow's training.
  const kinds = [...new Set(i.tomorrow)];
  const training = kinds.length
    ? { text: `Tomorrow: ${kinds.map((k) => kindLabel(k)).join(" and ")}. Lay out what you need tonight.` }
    : i.habits.some((h) => h.context === "body") ? { text: "Tomorrow is a rest day for training." } : null;

  return { habits, food, bed, training };
}
