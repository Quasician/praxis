// The shape of Claude's answers in Arete (the meal estimate), checked before anything is shown or saved. Claude Code
// and the API both promise JSON that follows the schema, but a model can still leave a field out or send text where a
// number goes, so the answer is read tolerantly and a missing calorie figure is the only thing that fails it.
import * as v from 'valibot'
import { finite, orNull } from './validate.ts'

/** The meal estimate as Claude writes it. */
export const EstimateReply = v.looseObject({
  kcal: finite,
  kcal_low: orNull(finite),
  kcal_high: orNull(finite),
  protein_g: orNull(finite),
  note: orNull(v.string())
})

/** What the Messages API sends back around the answer: its content blocks (a text block holds the JSON). */
export const MessagesReply = v.looseObject({
  content: v.fallback(v.array(v.looseObject({ type: v.string(), text: v.fallback(v.optional(v.string()), undefined) })), [])
})

/** Claude Code's JSON output: the structured answer, when there is one, and its result text otherwise. */
export const ClaudeCodeOutput = v.looseObject({
  structured_output: v.fallback(v.optional(v.custom<Record<string, unknown>>((x) => !!x && typeof x === 'object' && !Array.isArray(x))), undefined),
  result: v.fallback(v.optional(v.string()), undefined),
  authMethod: v.fallback(v.optional(v.string()), undefined)
})
