// 5.0 One thing asking at a time. Praxis has several things that want your attention: the check-in when blocks end, the
// note about yesterday's leftovers, what's new after an update. In the app they take turns in one spot, most important
// first, and wait while a ritual (morning, shutdown, review…) is open. On the desktop, reminders take turns the same way
// (electron/main.ts): one at a time, gentle ones spaced out, nothing while the block gate is up.

// the Catch up card (data/catchup.ts) took the place of the leftovers note and the missed-routines note, and comes
// before the day's own spreading: what was left behind is sorted first.
// 6.15 "decide" (tasks that need a decision) joined them, so everything that needs you is one list in one place.
export type AskKind = "check-in" | "catch-up" | "overload" | "stale" | "decide" | "whats-new";
export const ASK_ORDER: AskKind[] = ["check-in", "catch-up", "overload", "stale", "decide", "whats-new"];

/** Which ask shows now (null: none, or held while a ritual is open), and how many wait behind it. */
export function pickAsk(due: Partial<Record<AskKind, boolean>>, hold = false): { now: AskKind | null; waiting: number } {
  const list = ASK_ORDER.filter((k) => due[k]);
  if (hold || !list.length) return { now: null, waiting: hold ? list.length : 0 };
  return { now: list[0] ?? null, waiting: list.length - 1 };
}

/**
 * 6.15 One list for what needs you: everything due, most important first, and the one that's open (the one you
 * picked while it's still due, else the first). Nothing while a routine is open.
 */
export function needsYou(due: Partial<Record<AskKind, boolean>>, picked: AskKind | null = null, hold = false): { list: AskKind[]; open: AskKind | null } {
  if (hold) return { list: [], open: null };
  const list = ASK_ORDER.filter((k) => due[k]);
  return { list, open: picked && list.includes(picked) ? picked : list[0] ?? null };
}

/** Each thing that needs you, in plain words, for the list. `n` is how many (tasks, check-ins). */
export function needLabel(kind: AskKind, n = 1, version = ""): string {
  const s = n === 1 ? "" : "s";
  switch (kind) {
    case "check-in": return n > 1 ? `How did ${n} tasks go?` : "How did it go?";
    case "catch-up": return "What Praxis moved while you were behind";
    case "overload": return "Today was too full";
    case "stale": return n > 1 ? `${n} tasks keep getting pushed back` : "A task keeps getting pushed back";
    case "decide": return `${n} task${s} to decide on`;
    case "whats-new": return version ? `What's new in ${version}` : "What's new";
  }
}

/** Desktop reminders: the kinds that can wait their turn (the others are tied to a moment and go first). */
export const GENTLE = new Set(["heads-up", "time-check", "block-end", "wind-down"]);
export const GENTLE_GAP = 90_000;   // at least this long between two gentle reminders

/** Which reminder to show now, given what's due, whether you're looking at Praxis, and when the last one showed. */
export function pickNudge<T extends { kind: string }>(list: T[], o: { looking: boolean; gateOpen: boolean; sinceLast: number }): { show: T | null; settle: T[] } {
  // Looking at Praxis already: the gentle ones are answered in the app, so they're settled without showing.
  const settle = o.looking ? list.filter((n) => GENTLE.has(n.kind)) : [];
  if (o.gateOpen) return { show: null, settle };
  const rest = list.filter((n) => !settle.includes(n));
  const first = rest.find((n) => !GENTLE.has(n.kind)) || rest[0] || null;
  if (first && GENTLE.has(first.kind) && o.sinceLast < GENTLE_GAP) return { show: null, settle };
  return { show: first, settle };
}
