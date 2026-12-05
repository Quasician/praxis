// Estimates a meal's calories and protein from a plain description, using Claude: through Claude Code on this PC
// (your Claude subscription) when it's signed in, else an Anthropic API key. The key is read in the main process only.
import * as v from 'valibot'
import { askClaudeCode, claudeCodeStatus } from './claudeCode.ts'
import { EstimateReply, MessagesReply } from '../shared/claudeAnswers.ts'

const MODEL = 'claude-haiku-5-5'
const PORTION_HINT = {
  small: 'a smaller than usual portion',
  normal: 'a normal portion for an adult man',
  large: 'a larger than usual portion'
} as const

export interface MealEstimate {
  kcal: number
  kcalLow: number
  kcalHigh: number
  proteinG: number
  note: string
}

const SYSTEM = `You estimate the nutrition of meals from short descriptions for a personal food log.
Reply with one JSON object and nothing else:
{"kcal": number, "kcal_low": number, "kcal_high": number, "protein_g": number, "note": string}
- kcal is your best estimate for the whole meal as described; kcal_low and kcal_high bracket it.
- protein_g is grams of protein.
- note is at most 12 words naming the main assumption (portion sizes, cooking fat, a guessed item).
- Assume typical restaurant or cafeteria portions unless the description says otherwise.
- Never refuse; if the description is vague, give a wide range.`

const SCHEMA = {
  type: 'object',
  properties: {
    kcal: { type: 'number' },
    kcal_low: { type: 'number' },
    kcal_high: { type: 'number' },
    protein_g: { type: 'number' },
    note: { type: 'string' }
  },
  required: ['kcal', 'kcal_low', 'kcal_high', 'protein_g', 'note']
}

type MealInput = { description: string; portion: keyof typeof PORTION_HINT; slot: string }
const ask = (meal: MealInput) => `Meal (${meal.slot}, ${PORTION_HINT[meal.portion]}): ${meal.description}`

/** How Arete can reach Claude right now: Claude Code first (no key, no API cost), else the API key. */
export async function estimateWith(apiKey: string | null): Promise<'claude-code' | 'api' | null> {
  if ((await claudeCodeStatus()).loggedIn) return 'claude-code'
  return apiKey ? 'api' : null
}

export async function estimateMeal(meal: MealInput, apiKey: string | null): Promise<MealEstimate> {
  const via = await estimateWith(apiKey)
  if (via === 'claude-code') return parseEstimate(JSON.stringify(await askClaudeCode(SYSTEM, ask(meal), SCHEMA)))
  if (via === 'api') return estimateWithKey(apiKey!, meal)
  throw new Error('Sign in to Claude Code on this PC (or add an Anthropic API key in Settings) to estimate calories.')
}

async function estimateWithKey(
  apiKey: string,
  meal: MealInput
): Promise<MealEstimate> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 300,
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: ask(meal)
        }
      ]
    }),
    signal: AbortSignal.timeout(30_000)
  })
  if (res.status === 401 || res.status === 403) throw new Error('Anthropic rejected the API key. Check it in Settings.')
  if (res.status === 429) throw new Error('Anthropic is rate-limiting requests. Try again in a minute.')
  if (!res.ok) throw new Error(`The estimate failed (Anthropic returned ${res.status}).`)
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    // not JSON: read as an empty answer below
  }
  const reply = v.safeParse(MessagesReply, body)
  const text = (reply.success && reply.output.content.find((c) => c.type === 'text')?.text) || ''
  return parseEstimate(text)
}

/** Pull the JSON object out of the reply and sanity-check it. */
export function parseEstimate(text: string): MealEstimate {
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) throw new Error("The estimate came back in an unexpected form. Try again.")
  let json: unknown
  try {
    json = JSON.parse(match[0])
  } catch {
    throw new Error("The estimate came back in an unexpected form. Try again.")
  }
  const r = v.safeParse(EstimateReply, json)
  const kcal = r.success ? Math.round(r.output.kcal) : null
  if (!r.success || kcal == null || kcal < 0 || kcal > 10_000) throw new Error("The estimate didn't include sensible calories. Try again.")
  const round = (n: number | null | undefined) => (n == null ? null : Math.round(n))
  const low = round(r.output.kcal_low) ?? kcal
  const high = round(r.output.kcal_high) ?? kcal
  return {
    kcal,
    kcalLow: Math.max(0, Math.min(low, kcal)),
    kcalHigh: Math.min(10_000, Math.max(high, kcal)),
    proteinG: Math.max(0, Math.min(500, round(r.output.protein_g) ?? 0)),
    note: (r.output.note ?? '').slice(0, 120)
  }
}
