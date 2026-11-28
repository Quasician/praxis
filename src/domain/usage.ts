// 5.6 Which parts of Praxis you actually use, so the ones you don't can go. Each feature keeps the days it was used
// (the last 60), recorded at most once a day; nothing else (no task names, no times). Pure.

export type Usage = Record<string, string[]>;

/** What's tracked, in the order the report lists it. Views and dialogs are recorded when opened. */
export const FEATURES: Record<string, string> = {
  "view:week": "Week view", "view:areas": "Areas view", "view:progress": "Progress",
  "dialog:planner": "Week planner", "dialog:triage": "Triage", "dialog:morning": "Morning check-in", "dialog:shutdown": "Shutdown",
  "dialog:review": "Weekly review", "dialog:letter": "Letters", "dialog:backlog": "Backlog", "dialog:fresh": "Fresh start",
  "dialog:heal": "Heal notes", "dialog:dump": "Brain dump", "dialog:claude": "Ask Claude", "dialog:constellation": "Constellations",
  "dialog:reminders": "Reminders", "dialog:calendars": "Calendars",
  "ask:overload": "Day-limit card", "ask:stale": "Stale-task card", "review:spread": "Spread repeats",
};
const KEEP = 60;

/** The usage with today added for this feature, or null when today is already there (so nothing needs saving). */
export function recordUse(usage: Usage | undefined, key: string, today: string): Usage | null {
  const days = usage?.[key] || [];
  if (days.includes(today)) return null;
  return { ...(usage || {}), [key]: [...days, today].sort().slice(-KEEP) };
}

export interface UsageRow { key: string; name: string; days30: number; last: string | null }

/**
 * Each tracked feature with how many of the last 30 days it was used. `since` is when tracking began (the first day
 * anything was recorded): a feature only counts as unused once tracking has run for 14 days, so a new install isn't
 * told everything is unused.
 */
export function usageReport(usage: Usage | undefined, today: string): { used: UsageRow[]; unused: UsageRow[]; ready: boolean; since: string | null } {
  const from = shift(today, -29);
  const all = Object.values(usage || {}).flat().sort();
  const since = all[0] || null;
  const rows = Object.entries(FEATURES).map(([key, name]) => {
    const days = (usage?.[key] || []).filter((d) => d >= from && d <= today);
    return { key, name, days30: days.length, last: (usage?.[key] || []).slice(-1)[0] || null };
  });
  return {
    used: rows.filter((r) => r.days30).sort((a, b) => b.days30 - a.days30),
    unused: rows.filter((r) => !r.days30),
    ready: !!since && since <= shift(today, -14),
    since,
  };
}

function shift(day: string, n: number) {
  const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
