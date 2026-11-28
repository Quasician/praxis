import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, toLocalDate } from '@shared/logic'
import { MEAL_SLOTS, type Meal, type MealSlot, type Portion } from '@shared/types'
import { api, errorText, keys, useClaudeStatus, useInvalidate } from '../api'
import { longDate } from '../format'
import { plannedToOffer, type PlannedMeal } from '@shared/menu'

const SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks'
}

export function FoodPage() {
  const today = toLocalDate(new Date())
  const [date, setDate] = useState(today)
  const list = useQuery({ queryKey: keys.meals(date), queryFn: () => api.listMeals(date) })
  const meals = list.data ?? []
  const canEstimate = !!useClaudeStatus().data?.via
  const counted = meals.filter((m) => m.kcal != null)
  const kcal = counted.reduce((s, m) => s + (m.kcal ?? 0), 0)
  const protein = meals.reduce((s, m) => s + (m.proteinG ?? 0), 0)

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{longDate(date)}</h1>
          <p className="subtle">
            {meals.length === 0
              ? 'Nothing logged for this day.'
              : `${kcal.toLocaleString()} kcal · ${protein} g protein` +
                (counted.length < meals.length ? ` · ${meals.length - counted.length} without numbers` : '')}
          </p>
        </div>
        <div className="row">
          <button className="button ghost" onClick={() => setDate(addDays(date, -1))}>
            ← Previous day
          </button>
          <button className="button ghost" onClick={() => setDate(today)} disabled={date === today}>
            Today
          </button>
          <button className="button ghost" onClick={() => setDate(addDays(date, 1))} disabled={date >= today}>
            Next day →
          </button>
        </div>
      </header>

      <div className="banner muted">
        Describe what you ate in plain words.{' '}
        {canEstimate
          ? 'Arete estimates calories and protein from the description; type numbers yourself if you know them.'
          : 'Sign in to Claude Code on this PC (as Praxis uses it) and Arete will estimate calories and protein from the description.'}
      </div>

      {list.error && <p className="error">{errorText(list.error)}</p>}

      <FromPlan date={date} meals={meals} />

      <div className="meal-grid">
        {MEAL_SLOTS.map((slot) => (
          <MealSlotCard
            key={slot}
            slot={slot}
            date={date}
            meals={meals.filter((m) => m.slot === slot)}
            canEstimate={canEstimate}
          />
        ))}
      </div>
    </div>
  )
}

/** 0.15: today's meals from the grocery plan, one tap each, with the plan's numbers. Hidden when there's no plan. */
function FromPlan({ date, meals }: { date: string; meals: Meal[] }) {
  const invalidate = useInvalidate()
  const planned = useQuery({ queryKey: ['planned', date], queryFn: () => api.plannedMeals(date), staleTime: 5 * 60_000 })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const offer = plannedToOffer(planned.data ?? [], meals, date)
  if (!offer.length) return null
  async function log(p: PlannedMeal) {
    setBusy(p.slot)
    setError(null)
    try {
      await api.addMeal({ date, slot: p.slot, description: p.description, portion: 'normal', kcal: p.kcal, proteinG: p.proteinG, fromPlan: true })
      invalidate('meals')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(null)
    }
  }
  return (
    <section className="card from-plan" id="from-plan">
      <h2>From your grocery plan</h2>
      <ul className="plan-meals">
        {offer.map((p) => (
          <li key={p.slot} data-slot={p.slot}>
            <span className="plan-slot">{SLOT_LABEL[p.slot]}</span>
            <span className="plan-what">{p.description}</span>
            <span className="subtle">{[p.kcal != null ? `${p.kcal} kcal` : '', p.proteinG != null ? `${p.proteinG} g protein` : ''].filter(Boolean).join(' · ')}</span>
            <button className="button" disabled={busy === p.slot} onClick={() => void log(p)}>
              Ate this
            </button>
          </li>
        ))}
      </ul>
      <p className="subtle">Ate something else, or a different amount? Log it below instead.</p>
      {error && <p className="error">{error}</p>}
    </section>
  )
}

function MealSlotCard({
  slot,
  date,
  meals,
  canEstimate
}: {
  slot: MealSlot
  date: string
  meals: Meal[]
  canEstimate: boolean
}) {
  const invalidate = useInvalidate()
  const [estimating, setEstimating] = useState<number | null>(null)

  async function estimate(id: number) {
    setEstimating(id)
    setError(null)
    try {
      await api.estimateMeal(id)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setEstimating(null)
      invalidate('meals')
    }
  }
  const [description, setDescription] = useState('')
  const [portion, setPortion] = useState<Portion>('normal')
  const [kcal, setKcal] = useState('')
  const [protein, setProtein] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      const added = await api.addMeal({
        date,
        slot,
        description,
        portion,
        kcal: kcal ? Math.round(Number(kcal)) : null,
        proteinG: protein ? Math.round(Number(protein)) : null
      })
      setDescription('')
      setKcal('')
      setProtein('')
      setPortion('normal')
      invalidate('meals')
      if (added.kcal == null && canEstimate) void estimate(added.id)
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <section className="card">
      <h2>{SLOT_LABEL[slot]}</h2>
      {meals.map((m) => (
        <div key={m.id} className="meal">
          <div>
            <div>{m.description}</div>
            <div className="subtle small">
              {m.portion !== 'normal' && `${m.portion} portion · `}
              {estimating === m.id
                ? 'Estimating…'
                : m.kcal != null
                  ? m.source === 'estimate'
                    ? `≈ ${m.kcal} kcal (${m.kcalLow}–${m.kcalHigh})`
                    : `${m.kcal} kcal`
                  : 'no calories yet'}
              {m.proteinG != null && estimating !== m.id && ` · ${m.source === 'estimate' ? '≈ ' : ''}${m.proteinG} g protein`}
              {m.kcal == null && canEstimate && estimating !== m.id && (
                <>
                  {' · '}
                  <button className="link" onClick={() => estimate(m.id)}>
                    Estimate
                  </button>
                </>
              )}
            </div>
            {m.note && m.source === 'estimate' && <div className="subtle small note">{m.note}</div>}
          </div>
          <button
            className="link danger"
            onClick={async () => {
              await api.deleteMeal(m.id)
              invalidate('meals')
            }}
          >
            Remove
          </button>
        </div>
      ))}
      <form className="meal-form" onSubmit={submit}>
        <input
          value={description}
          maxLength={500}
          placeholder="e.g. chicken, rice, roasted vegetables"
          onChange={(e) => setDescription(e.target.value)}
          required
        />
        <div className="form-row tight">
          <div className="segmented">
            {(['small', 'normal', 'large'] as Portion[]).map((p) => (
              <button
                type="button"
                key={p}
                className={p === portion ? 'active' : ''}
                onClick={() => setPortion(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <input
            type="number"
            min="0"
            placeholder="kcal"
            value={kcal}
            onChange={(e) => setKcal(e.target.value)}
            className="narrow"
          />
          <input
            type="number"
            min="0"
            placeholder="protein g"
            value={protein}
            onChange={(e) => setProtein(e.target.value)}
            className="narrow"
          />
          <button className="button small" type="submit">
            Add
          </button>
        </div>
        {error && <p className="error small">{error}</p>}
      </form>
    </section>
  )
}
