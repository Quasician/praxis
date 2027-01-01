// The shape of Claude's answers (server/claude.ts), checked before anything reaches the window. Claude answers by filling
// in a tool's input; the API and Claude Code both promise that it follows the tool's JSON schema, but a model can still
// leave a field out or put a number where a string goes. So each answer is read tolerantly: a list item that can't be
// used is dropped (and counted), a field of the wrong type is left out, and only a missing list fails the whole answer.
import * as v from "valibot";

/** A field that is dropped (undefined) when it has the wrong type, instead of failing its item. */
const maybe = <S extends v.GenericSchema>(s: S) => v.fallback(v.optional(s), undefined);
const text = (max: number) => v.pipe(v.string(), v.transform((s) => s.trim().slice(0, max)), v.minLength(1));
const maybeText = (max: number) => maybe(text(max));
const int = v.pipe(v.number(), v.transform(Math.round), v.finite());

export interface ListResult<T> { items: T[]; dropped: number }

/** A list whose items are each checked on their own: the good ones are kept, the rest counted as dropped. */
export function readList<S extends v.GenericSchema>(item: S, data: unknown): ListResult<v.InferOutput<S>> | null {
  if (!Array.isArray(data)) return null;
  const items: v.InferOutput<S>[] = [];
  for (const x of data) { const r = v.safeParse(item, x); if (r.success) items.push(r.output); }
  return { items, dropped: data.length - items.length };
}

// ---------- each tool's list items ----------
export const SortedTask = v.looseObject({
  content: text(500),
  source_id: maybeText(100), description: maybeText(4000), project_id: maybeText(100),
  date: maybeText(10), time: maybeText(5), recurring: maybeText(200), deadline: maybeText(10),
  duration_min: maybe(int), willpower: maybe(v.picklist(["deep", "medium", "light"])), priority: maybe(v.picklist([1, 2, 3, 4])),
  labels: maybe(v.array(v.string())), note: maybeText(200), first_step: maybeText(300),
});
export const Question = text(300);
export const FirstStep = v.looseObject({ id: text(100), step: text(400) });
export const BacklogDecision = v.looseObject({
  id: text(100), action: v.picklist(["keep", "someday", "merge", "drop"]), merge_into: maybeText(100), reason: maybeText(200),
});
export const TinyVersion = v.looseObject({ id: text(100), tiny: text(300) });
export const ConstellationStep = v.looseObject({ title: text(300), minutes: maybe(int), effort: maybe(v.picklist(["light", "medium", "deep"])) });
/** One line of a redrawn hobby; the atlas fits the names itself (domain/atlasRedraw.ts). */
export const ChartLine = v.looseObject({ name: text(200), places: v.array(v.unknown()) });
export const NextMove = v.looseObject({ move: text(200), why: maybeText(100) });
export const MottoTag = v.object({ name: v.string(), time: v.picklist(["morning", "day", "evening", "night", "any"]) });
export const Legend = v.looseObject({ legend: v.pipe(v.string(), v.transform((s) => s.replace(/\s+/g, " ").trim().slice(0, 180)), v.minLength(1)) });
export const Paragraph = v.pipe(v.string(), v.transform((s) => s.trim().slice(0, 600)), v.minLength(1));

const COMMAND_KINDS = ["move", "unschedule", "done", "skip", "focus", "stop", "add", "open", "none"] as const;
const OPEN_WHAT = ["plan", "morning", "shutdown", "review", "settings", "dump", "day", "week", "sky", "help"] as const;
/** The command bar's one action. Only the fields Praxis knows are passed on to the window. */
export const Command = v.object({
  kind: v.picklist(COMMAND_KINDS),
  taskId: maybe(v.pipe(v.string(), v.maxLength(100))), time: maybe(v.pipe(v.string(), v.regex(/^\d{1,2}:\d{2}$/))),
  day: maybe(int), minutes: maybe(int), reason: maybeText(300), text: maybeText(500),
  what: maybe(v.picklist(OPEN_WHAT)), say: maybeText(300),
});

// ---------- the API's reply around the answer ----------
/** What the Messages API sends back: the stop reason and the content blocks (a tool_use block carries the answer). */
export const MessagesReply = v.looseObject({
  stop_reason: maybe(v.string()),
  content: v.fallback(v.array(v.looseObject({ type: v.string(), name: maybe(v.string()), input: maybe(v.unknown()) })), []),
});
/** An API error's message, if there is one. */
export const ErrorReply = v.looseObject({ error: maybe(v.looseObject({ message: maybe(v.string()) })) });
