// 5.2 Contexts: what kind of headspace a task needs (money on the computer, chores around the flat, creative, body…).
// Switching between them is where the day leaks: some attention stays on the last thing. So the plan keeps the same
// context together, caps how many contexts a day holds, leaves a short seam when it changes, and each block starts
// with its tiny first step, your note on where you left off, and the things it needs already open.
import type { Task } from "../lib/types";

export type Ctx = "money" | "home" | "kitchen" | "body" | "creative" | "people" | "career" | "errands";

export const CONTEXTS: Record<Ctx, { name: string; hint: string }> = {
  money: { name: "Money", hint: "bills, accounts, investing" },
  home: { name: "Home", hint: "chores and upkeep" },
  kitchen: { name: "Kitchen", hint: "groceries and cooking" },
  body: { name: "Body", hint: "training, rowing, walks" },
  creative: { name: "Creative", hint: "art, music, reading" },
  people: { name: "People", hint: "calls and keeping in touch" },
  career: { name: "Career", hint: "work on your career" },
  errands: { name: "Quick errands", hint: "inbox odds and ends" },
};
export const CTX_KEYS = Object.keys(CONTEXTS) as Ctx[];

const has = (t: Task, l: string) => (t.labels || []).some((x) => x.toLowerCase() === l);

/**
 * A task's context. A label like @ctx-money wins; then its labels (chores, cook-day…); then its project's name;
 * then words in the task itself (an Inbox "Pay xfinity bill" is money). Anything else is a quick errand.
 */
export function contextOf(t: Task, projectName = ""): Ctx {
  for (const l of t.labels || []) {
    const m = l.toLowerCase().match(/^ctx-([a-z]+)$/);
    if (m?.[1] && m[1] in CONTEXTS) return m[1] as Ctx;
  }
  if (has(t, "chores")) return "home";
  if (has(t, "cook-day") || has(t, "groceries") || has(t, "grocery-autopilot")) return "kitchen";
  const p = projectName.toLowerCase(), c = (t.content || "").toLowerCase();
  if (/financ|money|budget|tax|invest|bill/.test(p)) return "money";
  if (/grocer|meal|cook|kitchen/.test(p)) return "kitchen";
  if (/train|rowing|workout|exercise|fitness|gym|lift|hik|climb/.test(p)) return "body";
  if (/hobb|reading|book|art|music|piano|draw/.test(p)) return "creative";
  if (/people|family|friend/.test(p)) return "people";
  if (/career|job|resume|portfolio/.test(p)) return "career";
  if (/^home$|chore|clean|apartment/.test(p)) return "home";
  // The Inbox and other catch-alls: go by the words.
  if (/\b(pay|bill|rent|net worth|etrade|401k|ira|back ?door|invoice|refund|bank|card)\b/.test(c)) return "money";
  if (/\b(call|text|birthday|wish|whats ?app|email \w+ back)\b/.test(c)) return "people";
  if (/\b(clean|vacuum|laundry|filter|wipe|trash|dishes|sweep|towel|oil the)\b/.test(c)) return "home";
  if (/\b(cook|groceries|whole foods|meal prep|roast)\b/.test(c)) return "kitchen";
  if (/\b(linkedin|resume|interview|portfolio)\b/.test(c)) return "career";
  if (/\b(row|lift|walk|run|stretch|climb|hike|workout)\b/.test(c)) return "body";
  return "errands";
}

/** The first link in a task's description or title: what to open when its block starts (https only). */
export function firstLink(t: Pick<Task, "content" | "description">): string | null {
  const text = `${t.content || ""}\n${t.description || ""}`;
  const m = text.match(/\]\((https:\/\/[^)\s]+)\)/) || text.match(/\bhttps:\/\/[^\s)>\]]+/);
  const url = m ? (m[1] || m[0]) : null;
  if (!url) return null;
  try { return new URL(url).protocol === "https:" ? url : null; } catch { return null; }
}

/** A playlist link that's safe to open: Spotify's web links or its app's spotify: links. */
export function musicLink(s: string | null | undefined): string | null {
  const v = (s || "").trim();
  if (/^spotify:(playlist|album|artist|track|show):[A-Za-z0-9]+$/.test(v)) return v;
  try { const u = new URL(v); return u.protocol === "https:" && /(^|\.)spotify\.com$/.test(u.hostname) ? v : null; } catch { return null; }
}

/**
 * 5.2.1: the playlist for a task. An activity rule wins (any of its comma-separated words in the task's title, e.g.
 * "walk" or "row, lift"), then the context's playlist. Only valid Spotify links come back.
 */
export function musicFor(t: Pick<Task, "content">, ctx: Ctx, cfg: { contextMusic?: Partial<Record<Ctx, string>>; activityMusic?: { match: string; link: string }[] } | null | undefined): string | null {
  const title = (t.content || "").toLowerCase().replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  for (const r of cfg?.activityMusic || []) {
    const words = (r.match || "").toLowerCase().split(",").map((w) => w.trim()).filter(Boolean);
    if (words.some((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(title))) {
      const link = musicLink(r.link);
      if (link) return link;
    }
  }
  return musicLink(cfg?.contextMusic?.[ctx]);
}

/** "15:30-18:00" → [930, 1080], or null. */
export function parseWindow(s: string | null | undefined): [number, number] | null {
  const m = (s || "").trim().match(/^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const [, ah, am, zh, zm] = m.map(Number);
  if (ah === undefined || am === undefined || zh === undefined || zm === undefined) return null;
  const a = ah * 60 + am, z = zh * 60 + zm;
  return a < z && z <= 24 * 60 ? [a, z] : null;
}
