// Proof that needs no typing: places on the water clear from the workouts Praxis already holds (rows from Concept2,
// lifts from Hevy, your weight). Each rule reads the numbers and names the day it was first true.
// Pure: the window asks for the workouts (src/data/atlas.ts) and passes them in.
import type { Proof, ProofFrom } from "./atlas";

/** One row on the machine. */
export interface RowDone { date: string; distanceM: number | null; durationSec: number | null; strokeRate?: number | undefined }
/** The best set of one lift in one session. */
export interface LiftDone { date: string; name: string; topKg: number | null }
export interface WeighIn { date: string; kg: number }
export interface Measured { rows: readonly RowDone[]; lifts: readonly LiftDone[]; weights: readonly WeighIn[] }

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
const km = (m: number) => `${(m / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })} km`;
const byDate = <T extends { date: string }>(xs: readonly T[]) => [...xs].sort((a, b) => a.date.localeCompare(b.date));

type Hit = { date: string; note: string } | null;

/** The first row of at least `metres` done in `seconds` or less. A longer row counts at its average pace over the distance. */
function rowUnder(rows: readonly RowDone[], metres: number, seconds: number): Hit {
  for (const r of byDate(rows)) {
    if (r.distanceM === null || r.durationSec === null || r.distanceM < metres || r.durationSec <= 0) continue;
    const at = (r.durationSec * metres) / r.distanceM;
    if (at <= seconds) return { date: r.date, note: `${metres.toLocaleString("en-US")} m in ${clock(at)}` };
  }
  return null;
}
function rowFor(rows: readonly RowDone[], test: (r: RowDone) => boolean, say: (r: RowDone) => string): Hit {
  const r = byDate(rows).find(test);
  return r ? { date: r.date, note: say(r) } : null;
}
/** The weight you were on a day: the last weigh-in on or before it, else the first after. */
function weightOn(weights: readonly WeighIn[], date: string): number | null {
  const sorted = byDate(weights);
  const before = sorted.filter((w) => w.date <= date).pop();
  return (before ?? sorted[0])?.kg ?? null;
}
// The lift itself, as Hevy names it ("Squat (Barbell)"): not a variation ("Front Squat"), and with a bar.
const SQUAT = /^squat\b/i, BENCH = /^bench press\b/i, DEADLIFT = /^deadlift\b/i;
const OTHER_KIT = /dumbbell|kettlebell|machine|smith|band|cable/i;

/** Four weeks in a row, each with a row in it: the day of the row that made the fourth. */
function rowEveryWeek(rows: readonly RowDone[], weeks: number): Hit {
  const week = (date: string) => Math.floor((Date.parse(`${date}T00:00:00Z`) / 86_400_000 + 3) / 7);   // weeks start on Monday
  let run = 0, last = Number.NaN;
  for (const r of byDate(rows)) {
    const w = week(r.date);
    if (w === last) continue;
    run = w === last + 1 ? run + 1 : 1;
    last = w;
    if (run >= weeks) return { date: r.date, note: `A row in each of ${weeks} weeks` };
  }
  return null;
}

/** Each measured place, and the rule that clears it. */
const RULES: Record<string, { from: ProofFrom; hit: (m: Measured) => Hit }> = {
  "rowing-0-0": { from: "rowing", hit: (m) => rowFor(m.rows, (r) => (r.durationSec ?? 0) >= 600 && r.strokeRate !== undefined && r.strokeRate > 0 && r.strokeRate <= 20, (r) => `${Math.round((r.durationSec ?? 0) / 60)} minutes at ${Math.round(r.strokeRate ?? 0)} strokes a minute`) },
  "rowing-0-1": { from: "rowing", hit: (m) => rowUnder(m.rows, 2000, 510) },
  "rowing-0-2": { from: "rowing", hit: (m) => rowUnder(m.rows, 2000, 480) },
  "rowing-0-3": { from: "rowing", hit: (m) => rowUnder(m.rows, 5000, 1260) },
  "rowing-0-4": { from: "rowing", hit: (m) => rowUnder(m.rows, 2000, 450) },
  "rowing-1-0": { from: "lifting", hit: (m) => {
    const seen = new Set<string>();
    for (const l of byDate(m.lifts)) {
      for (const [k, re] of [["squat", SQUAT], ["bench", BENCH], ["deadlift", DEADLIFT]] as const) if (re.test(l.name)) seen.add(k);
      if (seen.size === 3) return { date: l.date, note: "Squat, bench press and deadlift all logged" };
    }
    return null;
  } },
  "rowing-1-1": { from: "lifting", hit: (m) => liftAt(m, SQUAT, 1) },
  "rowing-1-2": { from: "lifting", hit: (m) => liftAt(m, BENCH, 1) },
  "rowing-1-3": { from: "lifting", hit: (m) => liftAt(m, DEADLIFT, 1.5) },
  "rowing-1-4": { from: "lifting", hit: (m) => liftAt(m, SQUAT, 1.5) },
  "rowing-2-0": { from: "rowing", hit: (m) => rowFor(m.rows, (r) => (r.durationSec ?? 0) >= 1800, (r) => `${Math.round((r.durationSec ?? 0) / 60)} minutes, ${km(r.distanceM ?? 0)}`) },
  "rowing-2-1": { from: "rowing", hit: (m) => rowFor(m.rows, (r) => (r.distanceM ?? 0) >= 10_000, (r) => `${km(r.distanceM ?? 0)} in ${clock(r.durationSec ?? 0)}`) },
  "rowing-2-2": { from: "rowing", hit: (m) => rowEveryWeek(m.rows, 4) },
  "rowing-2-3": { from: "rowing", hit: (m) => rowFor(m.rows, (r) => (r.durationSec ?? 0) >= 3600, (r) => `${Math.round((r.durationSec ?? 0) / 60)} minutes, ${km(r.distanceM ?? 0)}`) },
  "rowing-2-4": { from: "rowing", hit: (m) => rowFor(m.rows, (r) => (r.distanceM ?? 0) >= 21_097, (r) => `${km(r.distanceM ?? 0)} in ${clock(r.durationSec ?? 0)}`) },
};
export const MEASURED_PLACES = Object.keys(RULES);

/** The proof your workouts hold, one piece per place, dated the day it was first true (at noon: a workout has a day,
 *  and the map needs no more). */
export function measuredProofs(m: Measured): Proof[] {
  const out: Proof[] = [];
  for (const [place, rule] of Object.entries(RULES)) {
    const hit = rule.hit(m);
    if (hit && /^\d{4}-\d{2}-\d{2}$/.test(hit.date)) out.push({ place, at: `${hit.date}T12:00`, note: hit.note, from: rule.from });
  }
  return out;
}
/** The first session where a lift's top set reached `times` your bodyweight. */
function liftAt(m: Measured, lift: RegExp, times: number): Hit {
  for (const l of byDate(m.lifts)) {
    if (l.topKg === null || !lift.test(l.name) || OTHER_KIT.test(l.name)) continue;
    const kg = weightOn(m.weights, l.date);
    if (kg !== null && kg > 0 && l.topKg >= kg * times) return { date: l.date, note: `${l.name}: ${l.topKg} kg at ${kg.toFixed(1)} kg bodyweight` };
  }
  return null;
}
