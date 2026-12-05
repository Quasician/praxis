// Small pieces shared by every schema that checks outside data (Valibot, the same library Praxis uses). Parse at the
// edge, keep reads tolerant (unknown fields kept, a field of the wrong type left out), and describe a failure without
// echoing the value, so a log line never carries a meal, a weight, a note or a key.
import * as v from 'valibot'

/** A field read as `null` when it is missing, null or of the wrong type, instead of failing its record. */
export const orNull = <S extends v.GenericSchema>(s: S) => v.fallback(v.nullish(s), null)

/** A finite number. */
export const finite = v.pipe(v.number(), v.finite())

/** A JSON object (not a list or null). */
export const plainObject = v.custom<Record<string, unknown>>((x) => !!x && typeof x === 'object' && !Array.isArray(x), 'an object')

export interface ListResult<T> {
  items: T[]
  dropped: number
}

/** A list whose items are each checked on their own: the good ones are kept, the rest counted as dropped. Not a list: empty. */
export function readList<S extends v.GenericSchema>(item: S, data: unknown): ListResult<v.InferOutput<S>> {
  if (!Array.isArray(data)) return { items: [], dropped: data == null ? 0 : 1 }
  const items: v.InferOutput<S>[] = []
  for (const x of data) {
    const r = v.safeParse(item, x)
    if (r.success) items.push(r.output)
  }
  return { items, dropped: data.length - items.length }
}

/** The issues in a schema check, as one short line: where and what was expected, never the value. */
export function describeIssues(issues: readonly v.BaseIssue<unknown>[]): string {
  return issues
    .slice(0, 3)
    .map((i) => `${(i.path || []).map((p) => String(p.key)).join('.') || 'value'}: expected ${i.expected ?? i.type}`)
    .join('; ')
}

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string }

/** Runs a schema over parsed JSON: the value it gives back, or a one-line reason. Never throws. */
export function check<S extends v.GenericSchema>(schema: S, data: unknown): Checked<v.InferOutput<S>> {
  const r = v.safeParse(schema, data)
  return r.success ? { ok: true, value: r.output } : { ok: false, error: describeIssues(r.issues) }
}
