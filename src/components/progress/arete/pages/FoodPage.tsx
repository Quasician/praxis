import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, toLocalDate } from '@shared/logic'
import { MEAL_SLOTS, type Meal, type MealSlot, type Portion } from '@shared/types'
import { api, errorText, keys, useClaudeStatus, useInvalidate } from '../api'
import { longDate } from '../format'
import { useUi } from '../store'
import { recipeFor, recipeSlug, searchRecipes, type Recipe } from '@shared/cookbook'
import { plannedEaten, plannedToOffer, REASONS, recipeAnchor, type PlanDay, type PlanMeal, type PlannedMeal, type Reason, type Verdict } from '@shared/menu'
import { Icon } from '../../../Icon'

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
  const claude = useClaudeStatus().data
  const canEstimate = !!claude?.via
  const setPage = useUi((s) => s.setPage)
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
            <Icon name="arrow-left" /> Previous day
          </button>
          <button className="button ghost" onClick={() => setDate(today)} disabled={date === today}>
            Today
          </button>
          <button className="button ghost" onClick={() => setDate(addDays(date, 1))} disabled={date >= today}>
            Next day <Icon name="arrow-right" />
          </button>
        </div>
      </header>

      {claude && !canEstimate && (
        <div className="banner muted">
          Calories and protein aren't estimated until Claude is connected, so type them in for now.{' '}
          <button className="link" onClick={() => setPage('settings')}>Open Connections</button>
        </div>
      )}

      {list.error && <p className="error">{errorText(list.error)}</p>}

      <FromPlan date={date} meals={meals} />

      <MealPlan today={today} />

      <Cookbook />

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

/** The cookbook on claude.ai: only a fallback now, for a dish whose recipe hasn't reached Praxis yet. */
const COOKBOOK_URL = 'https://claude.ai/artifact/DbHEHfrdAa6sfUeYoD7WKG'

/** The cookbook's recipes (from Todoist, through the engine), shared by the plan and the Cookbook card. */
function useCookbook(): Recipe[] {
  return useQuery({ queryKey: ['cookbook'], queryFn: () => api.cookbook(), staleTime: 10 * 60_000 }).data ?? []
}

/** Opens a recipe in the Cookbook card below (and scrolls to it). */
function openRecipe(id: string): void {
  window.dispatchEvent(new CustomEvent('arete:open-recipe', { detail: id }))
}

/** "**Move them to a plate** then…": the cookbook's bold, as <strong>, and nothing else of markdown. */
function richText(text: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))
}

const recipeMeta = (r: Recipe) =>
  [r.cuisine, r.kcal != null ? `${r.kcal} kcal` : '', r.proteinG != null ? `${r.proteinG} g protein` : '', r.time]
    .filter(Boolean)
    .join(' · ')

/** One recipe in full: its note, ingredients and numbered steps. */
function RecipeView({ recipe }: { recipe: Recipe }) {
  return (
    <div className="recipe" data-recipe={recipe.id}>
      {recipe.note && <p className="recipe-note">{richText(recipe.note)}</p>}
      {recipe.ingredients.length > 0 && (
        <>
          <h4>Ingredients</h4>
          <ul className="recipe-ingredients">
            {recipe.ingredients.map((i, n) => <li key={n}>{richText(i)}</li>)}
          </ul>
        </>
      )}
      {recipe.steps.length > 0 && (
        <>
          <h4>Steps</h4>
          <ol className="recipe-steps">
            {recipe.steps.map((st, n) => <li key={n}>{richText(st)}</li>)}
          </ol>
        </>
      )}
    </div>
  )
}

const MEAL_FILTERS = ['breakfast', 'lunch', 'dinner', 'snack', 'prep']

/** The cookbook itself, inside Praxis: search by name, cuisine or ingredient, filter by meal, open a recipe. */
function Cookbook() {
  const recipes = useCookbook()
  const [query, setQuery] = useState('')
  const [meal, setMeal] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      setQuery('')
      setMeal('')
      setOpen(id)
      requestAnimationFrame(() => ref.current?.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
    }
    window.addEventListener('arete:open-recipe', onOpen)
    return () => window.removeEventListener('arete:open-recipe', onOpen)
  }, [])
  if (!recipes.length) return null
  const meals = MEAL_FILTERS.filter((m) => recipes.some((r) => r.meal === m))
  const found = searchRecipes(recipes, query, meal)
  return (
    <section className="card cookbook" id="cookbook" ref={ref}>
      <div className="row between">
        <h2>Cookbook</h2>
        <span className="subtle">{recipes.length} recipes</span>
      </div>
      <div className="row cookbook-tools">
        <input
          id="cookbook-search"
          type="search"
          placeholder="Search by dish, cuisine or ingredient"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="row cookbook-meals" role="group" aria-label="Meal">
          {['', ...meals].map((m) => (
            <button key={m || 'all'} type="button" className={`chip ${meal === m ? 'on' : ''}`} aria-pressed={meal === m} onClick={() => setMeal(m)}>
              {m ? m[0]!.toUpperCase() + m.slice(1) : 'All'}
            </button>
          ))}
        </div>
      </div>
      {found.length === 0 ? (
        <p className="subtle">No recipe has all of those words.</p>
      ) : (
        <ul className="cookbook-list">
          {found.map((r) => (
            <li key={r.id} data-id={r.id} className={open === r.id ? 'open' : ''}>
              <button type="button" className="cookbook-head" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                <span className="cookbook-name">{r.name}</span>
                <span className="subtle">{[r.meal, recipeMeta(r)].filter(Boolean).join(' · ')}</span>
              </button>
              {open === r.id && <RecipeView recipe={r} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * Today's meals from the grocery plan, one tap each, with the plan's numbers. Hidden when there's no plan.
 * Skipped, and More of this / Not again once eaten: each goes to the menu task as a comment, so the grocery
 * autopilot brings favourites back and retires what you skip or don't like.
 */
function FromPlan({ date, meals }: { date: string; meals: Meal[] }) {
  const invalidate = useInvalidate()
  const planned = useQuery({ queryKey: ['planned', date], queryFn: () => api.plannedMeals(date), staleTime: 5 * 60_000 })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const recipes = useCookbook()
  const all = planned.data ?? []
  const offer = plannedToOffer(all, meals, date)
  const eaten = plannedEaten(all, meals, date)
  if (!offer.length && !eaten.length) return null

  async function tell(p: PlannedMeal, verdict: Verdict) {
    if (!p.taskId) return
    await api.mealFeedback({ taskId: p.taskId, date: p.date, slot: p.slot, description: p.description, verdict })
  }
  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(null)
      invalidate('planned')
    }
  }
  async function why(p: PlannedMeal, reason: Reason, on: boolean) {
    if (!p.taskId) return
    await api.mealReason({ taskId: p.taskId, date: p.date, slot: p.slot, reason, on })
  }
  const ate = (p: PlannedMeal) =>
    run(p.slot, async () => {
      await api.addMeal({ date, slot: p.slot, description: p.description, portion: 'normal', kcal: p.kcal, proteinG: p.proteinG, fromPlan: true })
      invalidate('meals')
      await tell(p, 'ate').catch(() => undefined) // the meal is logged either way
    })
  const macros = (p: PlannedMeal) =>
    [p.kcal != null ? `${p.kcal} kcal` : '', p.proteinG != null ? `${p.proteinG} g protein` : ''].filter(Boolean).join(' · ')

  return (
    <section className="card from-plan" id="from-plan">
      <div className="row between">
        <h2>From your grocery plan</h2>
      </div>
      {offer.length > 0 && (
        <ul className="plan-meals">
          {offer.map((p) => (
            <li key={p.slot} data-slot={p.slot}>
              <span className="plan-slot">{SLOT_LABEL[p.slot]}</span>
              {recipeFor(recipes, p.description) ? (
                <button type="button" className="plan-what link" title="Open the recipe" onClick={() => openRecipe(recipeSlug(p.description))}>
                  {p.description}
                </button>
              ) : (
                <a className="plan-what" href={`${COOKBOOK_URL}#${recipeAnchor(p.description)}`} target="_blank" rel="noreferrer" title="Open the recipe">
                  {p.description}
                </a>
              )}
              <span className="subtle">{macros(p)}</span>
              <span className="row">
                <button className="button" disabled={busy === p.slot} onClick={() => void ate(p)}>
                  Ate this
                </button>
                <button className="button ghost" disabled={busy === p.slot || !p.taskId} onClick={() => void run(p.slot, () => tell(p, 'skipped'))}>
                  Skipped
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {eaten.length > 0 && (
        <>
          <p className="subtle">How was it? Favourites come back more often; Not again takes a dish out of the plan.</p>
          <ul className="plan-meals rated">
            {eaten.map((p) => (
              <li key={`r-${p.slot}`} data-rate={p.slot}>
                <span className="plan-slot">{SLOT_LABEL[p.slot]}</span>
                <span className="plan-what">{p.description}</span>
                <span />
                <span className="row">
                  <button
                    className={`button ${p.feedback?.score === 1 ? '' : 'ghost'}`}
                    aria-pressed={p.feedback?.score === 1}
                    disabled={busy === `r-${p.slot}` || !p.taskId}
                    onClick={() => void run(`r-${p.slot}`, () => tell(p, 'up'))}
                  >
                    More of this
                  </button>
                  <button
                    className={`button ${p.feedback?.score === -1 ? '' : 'ghost'}`}
                    aria-pressed={p.feedback?.score === -1}
                    disabled={busy === `r-${p.slot}` || !p.taskId}
                    onClick={() => void run(`r-${p.slot}`, () => tell(p, 'down'))}
                  >
                    Not again
                  </button>
                </span>
                {p.feedback?.score && (
                  <span className="chips" aria-label="Why">
                    {REASONS.map((r) => {
                      const on = !!p.feedback?.reasons?.includes(r)
                      return (
                        <button
                          key={r}
                          className={`chip ${on ? 'on' : ''}`}
                          aria-pressed={on}
                          disabled={busy === `c-${p.slot}` || !p.taskId}
                          onClick={() => void run(`c-${p.slot}`, () => why(p, r, !on))}
                        >
                          {r}
                        </button>
                      )
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {offer.length > 0 && <p className="subtle">Ate something else, or a different amount? Log it below instead.</p>}
      {error && <p className="error">{error}</p>}
    </section>
  )
}

const shortDay = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString([], { weekday: 'short' })
const dayTitle = (ymd: string, today: string) =>
  ymd === today ? 'Today' : ymd === addDays(today, 1) ? 'Tomorrow' : ymd === addDays(today, -1) ? 'Yesterday' : new Date(`${ymd}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })

/**
 * The week's meal plan, a row per day from today on. Each meal opens its cooking instructions when you focus or
 * pick it: the notes of the @cook-day task that makes it, matched by the dish's name. Hidden when there's no plan.
 */
function MealPlan({ today }: { today: string }) {
  const plan = useQuery({ queryKey: ['mealPlan', today], queryFn: () => api.mealPlan(today), staleTime: 5 * 60_000 })
  const [open, setOpen] = useState<string | null>(null)
  const recipes = useCookbook()
  const days: PlanDay[] = plan.data ?? []
  if (!days.length) return null
  const past = days.filter((d) => d.past)
  const ahead = days.filter((d) => !d.past)
  const day = (d: PlanDay) => (
    <li key={d.date} className={`plan-day ${d.date === today ? 'today' : ''} ${d.past ? 'past' : ''}`} data-date={d.date}>
      <h3>{dayTitle(d.date, today)}</h3>
      <ul className="plan-day-meals">
        {d.meals.map((m) => {
          const key = `${m.date}|${m.slot}`
          return (
            <PlanMealRow
              key={key}
              meal={m}
              recipe={recipeFor(recipes, m.description)}
              open={open === key}
              onOpen={() => setOpen(key)}
              onToggle={() => setOpen(open === key ? null : key)}
              onClose={() => setOpen(null)}
            />
          )
        })}
        {d.prep.map((p) => (
          <li key={`prep-${p.taskId}`} className="plan-prep">
            <span className="plan-slot">Prep</span>
            <span className="plan-what">
              {p.title}
              {p.steps && <span className="plan-steps">{p.steps}</span>}
            </span>
          </li>
        ))}
      </ul>
    </li>
  )
  return (
    <section className="card meal-plan" id="meal-plan">
      <div className="row between">
        <h2>This week's meal plan</h2>
      </div>
      <p className="subtle">Pick a meal to see its recipe.</p>
      {past.length > 0 && (
        <details className="plan-earlier" id="plan-earlier">
          <summary>
            Earlier this grocery week ({past.length === 1 ? dayTitle(past[0]!.date, today) : `${past.length} days`})
          </summary>
          <ol className="plan-days">{past.map(day)}</ol>
        </details>
      )}
      <ol className="plan-days">{ahead.map(day)}</ol>
    </section>
  )
}

function PlanMealRow({
  meal,
  recipe,
  open,
  onOpen,
  onToggle,
  onClose
}: {
  meal: PlanMeal
  recipe: Recipe | undefined
  open: boolean
  onOpen: () => void
  onToggle: () => void
  onClose: () => void
}) {
  const wasOpen = useRef(false)
  const macros = [meal.kcal != null ? `${meal.kcal} kcal` : '', meal.proteinG != null ? `${meal.proteinG} g protein` : ''].filter(Boolean).join(' · ')
  const id = `plan-how-${meal.date}-${meal.slot}`
  return (
    <li className={`plan-meal ${open ? 'open' : ''}`} data-slot={meal.slot}>
      <button
        type="button"
        className="plan-meal-head"
        aria-expanded={open}
        aria-controls={id}
        onFocus={onOpen}
        // A click focuses first (which opens it): remember whether it was open before, so a second click closes it.
        onMouseDown={() => { wasOpen.current = open }}
        onClick={(e) => {
          if (e.detail === 0) onToggle() // Enter or Space
          else if (wasOpen.current) onClose()
          else onOpen()
        }}
      >
        <span className="plan-slot">{SLOT_LABEL[meal.slot]}</span>
        <span className="plan-what">{meal.description}</span>
        <span className="subtle">{macros}</span>
      </button>
      {open && (
        <div className="plan-how" id={id}>
          {meal.madeOn && <p className="subtle">Made on {shortDay(meal.madeOn)}: reheat a portion.</p>}
          {meal.cook && (
            <>
              <p className="plan-cook-title">{meal.cook.title}</p>
              {meal.cook.steps && <p className="plan-steps">{meal.cook.steps}</p>}
            </>
          )}
          {recipe ? (
            <RecipeView recipe={recipe} />
          ) : (
            <>
              {!meal.cook && !meal.madeOn && <p className="subtle">Nothing to cook ahead for this one.</p>}
              <a className="plan-recipe" href={`${COOKBOOK_URL}#${recipeAnchor(meal.description)}`} target="_blank" rel="noreferrer">
                Recipe: ingredients and steps in the cookbook <Icon name="arrow-up-right" />
              </a>
            </>
          )}
        </div>
      )}
    </li>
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
