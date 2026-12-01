// What the local server will pass on to Todoist. The window only ever asks for the handful of Todoist endpoints below,
// so the relay forwards those and refuses everything else: a mistake (or a page that got into the window) can't reach
// the rest of your Todoist account through it, and "Todoist is your real task list" is enforced by code, not by care.
// Sync requests are checked too: only the kinds of command Praxis sends, each with an id and its arguments.
import * as v from "valibot";

/** A Todoist id in a path (v1 ids are short letters and digits). */
const ID = "[A-Za-z0-9_-]{1,64}";

/** Every Todoist endpoint the window uses, by method. Paths are relative to the v1 API base. */
const ALLOWED: { method: "GET" | "POST"; path: RegExp }[] = [
  { method: "GET", path: /^\/projects$/ },
  { method: "GET", path: /^\/labels$/ },
  { method: "GET", path: /^\/tasks$/ },
  { method: "GET", path: /^\/tasks\/filter$/ },
  { method: "GET", path: /^\/tasks\/completed\/by_completion_date$/ },
  { method: "GET", path: /^\/activities$/ },
  { method: "GET", path: new RegExp(`^/tasks/${ID}$`) },
  { method: "POST", path: /^\/sync$/ },
  { method: "POST", path: /^\/tasks$/ },
  { method: "POST", path: /^\/tasks\/quick$/ },
  { method: "POST", path: new RegExp(`^/tasks/${ID}$`) },
  { method: "POST", path: new RegExp(`^/tasks/${ID}/(close|reopen)$`) },
];

export type RelayVerdict = { ok: true; path: string } | { ok: false; status: number; error: string };

/**
 * Whether a request to `/api/todoist<path>` may go on to Todoist, and the Todoist path to call if so.
 * `pathname` is what follows `/api/todoist` (already decoded into a URL's pathname, so `%2F` stays encoded and fails).
 */
export function relayRoute(method: string, pathname: string, search = ""): RelayVerdict {
  if (method !== "GET" && method !== "POST") return { ok: false, status: 405, error: "Method not allowed" };
  if (!ALLOWED.some((a) => a.method === method && a.path.test(pathname))) return { ok: false, status: 403, error: "Praxis doesn't use that part of Todoist." };
  return { ok: true, path: pathname + search };
}

/** The sync commands Praxis sends (see src/data and src/lib/api.ts). Anything else is refused before it reaches Todoist. */
export const SYNC_COMMANDS = ["item_add", "item_update", "item_move", "item_close", "note_add"] as const;

/** A JSON object (not a list or null). Valibot's record() turns a list into {}, so this checks first. */
export const plainObject = v.custom<Record<string, unknown>>((x) => !!x && typeof x === "object" && !Array.isArray(x), "an object");

const SyncCommandSchema = v.looseObject({
  type: v.picklist(SYNC_COMMANDS),
  uuid: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  temp_id: v.optional(v.pipe(v.string(), v.maxLength(100))),
  args: plainObject,
});
const SyncBodySchema = v.looseObject({ commands: v.pipe(v.array(SyncCommandSchema), v.minLength(1), v.maxLength(500)) });

/** The issues in a schema check, as one short line for an error message or a log: where and what was expected, never the value. */
export function describeIssues(issues: readonly v.BaseIssue<unknown>[]): string {
  return issues.slice(0, 3).map((i) => {
    const where = (i.path || []).map((p) => String(p.key)).join(".") || "body";
    return `${where}: expected ${i.expected ?? i.type}`;
  }).join("; ");
}

/**
 * Checks a request body the window sends to Todoist (`pathname` as given to relayRoute). Only /sync has a fixed shape
 * we check; other bodies must be a JSON object or empty.
 */
export function checkRelayBody(pathname: string, text: string): { ok: true } | { ok: false; error: string } {
  const isSync = pathname === "/sync";
  if (!text) return isSync ? { ok: false, error: "A sync needs commands." } : { ok: true };
  let body: unknown;
  try { body = JSON.parse(text); } catch { return { ok: false, error: "Invalid JSON" }; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Expected a JSON object." };
  if (!isSync) return { ok: true };
  const r = v.safeParse(SyncBodySchema, body);
  return r.success ? { ok: true } : { ok: false, error: `Not a sync Praxis sends (${describeIssues(r.issues)}).` };
}
