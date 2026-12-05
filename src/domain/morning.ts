// The combined app's "This morning" on Day (above the record): last night's sleep, the weight trend, what you've eaten
// today and what the morning means for today's plan, from Arete's side. Pure: the window hands in what it read.

/** Last night as Arete keeps it (arete/src/shared/readiness.ts Night): only what's shown here. */
export interface MorningNight { date: string; minutes: number | null; hrvAvg: number | null }
/** A meal as Arete keeps it: only its calories. */
export interface MorningMeal { kcal: number | null }

export interface MorningStat { value: string; label: string }
export interface Morning { stats: MorningStat[]; ready: { full: boolean; text: string } | null }

const hm = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, "0")}m`;

/**
 * What "This morning" says: up to three numbers (last night's sleep with its HRV, the weight trend, today's calories) and
 * the readiness line. A night counts as last night when it ended today or yesterday (`today` is YYYY-MM-DD). Null when
 * there's nothing to say, so the block stays out of the way.
 */
export function morningOf(input: {
  today: string;
  nights: readonly MorningNight[];
  meals: readonly MorningMeal[];
  weight: { trend: number; units: "lb" | "kg" } | null | undefined;
  readiness: { suggest: "full" | "low"; why: string; hasSleep: boolean } | null | undefined;
}): Morning | null {
  const { today, nights, meals, weight, readiness } = input;
  const y = new Date(`${today}T12:00:00`); y.setDate(y.getDate() - 1);
  const yesterday = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
  const last = [...nights].filter((n) => (n.date === today || n.date === yesterday) && n.minutes !== null).sort((a, b) => b.date.localeCompare(a.date))[0];
  const stats: MorningStat[] = [];
  if (last?.minutes != null) stats.push({ value: hm(last.minutes), label: last.hrvAvg != null ? `slept · HRV ${Math.round(last.hrvAvg)}` : "slept" });
  if (weight) stats.push({ value: weight.trend.toFixed(1), label: `${weight.units}, trend` });
  const counted = meals.filter((m) => m.kcal !== null);
  if (counted.length) stats.push({ value: Math.round(counted.reduce((s, m) => s + (m.kcal ?? 0), 0)).toLocaleString("en-US"), label: "kcal today" });
  const ready = readiness?.hasSleep ? { full: readiness.suggest === "full", text: readiness.why } : null;
  return stats.length || ready ? { stats, ready } : null;
}
