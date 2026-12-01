// Small pieces shared by every schema that checks outside data (Valibot). Parse at the edge, keep reads tolerant
// (unknown fields are kept, optional ones may be missing or null), and describe a failure without echoing the value,
// so an error message or a log line never carries a task name, a note or a key.
import * as v from "valibot";

/** A JSON object (not a list or null). Valibot's record() turns a list into {}, so this checks first. */
export const plainObject = v.custom<Record<string, unknown>>((x) => !!x && typeof x === "object" && !Array.isArray(x), "an object");

/** An optional string (missing or null is fine), cut to `max` characters. */
export const optText = (max: number) => v.pipe(v.nullish(v.string()), v.transform((s) => (s == null ? undefined : s.slice(0, max))));

/** An optional finite number (missing or null is fine). */
export const optNum = v.pipe(v.nullish(v.number()), v.transform((n) => (n == null || !Number.isFinite(n) ? undefined : n)));

/** An optional list of strings, each cut to `each` characters, at most `max` kept. */
export const optTexts = (max: number, each: number) =>
  v.pipe(v.nullish(v.array(v.string()), []), v.transform((xs) => (xs || []).map((x) => x.slice(0, each)).slice(0, max)));

/** The issues in a schema check, as one short line for an error message or a log: where and what was expected, never the value. */
export function describeIssues(issues: readonly v.BaseIssue<unknown>[]): string {
  return issues.slice(0, 3).map((i) => {
    const where = (i.path || []).map((p) => String(p.key)).join(".") || "body";
    return `${where}: expected ${i.expected ?? i.type}`;
  }).join("; ");
}

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** Runs a schema over parsed JSON: the value it gives back, or a one-line reason. Never throws. */
export function check<S extends v.GenericSchema>(schema: S, data: unknown): Checked<v.InferOutput<S>> {
  const r = v.safeParse(schema, data);
  return r.success ? { ok: true, value: r.output } : { ok: false, error: describeIssues(r.issues) };
}
