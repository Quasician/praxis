// The combined app's "+ Log" in the top bar: a meal, a weigh-in or a session in a few words, handed to Arete's engine.
// Pure: which meal a time of day is, and what was typed, checked.

export type LogKind = "meal" | "weight" | "session";
export type MealSlotName = "breakfast" | "lunch" | "dinner" | "snack";

/** The meal a time of day most likely is: breakfast before 11, lunch before 3 PM, dinner from 5 to 9 PM, else a snack. */
export function slotAt(d: Date): MealSlotName {
  const h = d.getHours();
  if (h >= 4 && h < 11) return "breakfast";
  if (h >= 11 && h < 15) return "lunch";
  if (h >= 17 && h < 21) return "dinner";
  return "snack";
}

/** A weigh-in as typed ("181.4", "181,4 lb"): a number in a believable range for the units, or null. */
export function weightOf(text: string, units: "lb" | "kg"): number | null {
  const m = /^\s*(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:lbs?|kg)?\s*$/i.exec(text);
  const v = m?.[1] ? Number(m[1].replace(",", ".")) : NaN;
  const [lo, hi] = units === "lb" ? [60, 700] : [27, 320];
  return Number.isFinite(v) && v >= lo && v <= hi ? v : null;
}

/** A session's length as typed ("45", "45 min", "1h 10m", "1:10"): whole minutes from 1 to 600, or null. */
export function minutesOf(text: string): number | null {
  const t = text.trim().toLowerCase();
  let min: number | null = null;
  const hm = /^(\d{1,2})\s*(?:h|:)\s*(\d{1,2})?\s*m?(?:in)?$/.exec(t);
  const m = /^(\d{1,3})\s*(?:m|min|mins|minutes)?$/.exec(t);
  if (hm?.[1]) min = Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  else if (m?.[1]) min = Number(m[1]);
  return min !== null && min >= 1 && min <= 600 ? min : null;
}
