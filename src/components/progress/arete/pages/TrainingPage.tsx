// 0.22 Training: everything about working out in one tab, in four parts. Log (what you did, and active minutes against
// your goal), Strength (lifts over time, strength goals, the block and Hevy progression), Cardio (rowing pace and
// VO2max) and Plan (the weekly plan, the training program and typical session lengths). These were the Activity,
// Progress and Goals pages and three cards in Settings.
import { useQuery } from '@tanstack/react-query'
import { toLocalDate } from '@shared/logic'
import { api, errorText, keys, useSettings } from '../api'
import { useUi, type TrainingTab } from '../store'
import { ActivityLog, RowingPaceCard } from './ActivityPage'
import { AerobicCard, MinutesCard, StrengthCard } from './ProgressPage'
import { StrengthGoals } from './GoalsPage'
import { ActiveGoalCard, PlanCard, ProgramCard, TypicalMinutesCard } from './SettingsPage'

const ALL = '1900-01-01'
const TABS: { id: TrainingTab; label: string; about: string }[] = [
  { id: 'log', label: 'Log', about: 'What you did, and your active minutes against your weekly goal.' },
  { id: 'strength', label: 'Strength', about: 'Your lifts over time, your strength goals and the block, and the progression Praxis writes into Hevy.' },
  { id: 'cardio', label: 'Cardio', about: 'Rowing pace and your estimated VO2max from Concept2 tests.' },
  { id: 'plan', label: 'Plan', about: 'What you plan on each day, the training program, and how long a session usually takes when a source leaves it out.' }
]

export function TrainingPage() {
  const today = toLocalDate(new Date())
  const settings = useSettings().data
  const { trainingTab: tab, setTrainingTab } = useUi()
  const activities = useQuery({ queryKey: keys.activities(ALL, today), queryFn: () => api.listActivities(ALL, today) })
  const weights = useQuery({ queryKey: keys.weights(ALL, today), queryFn: () => api.listWeights(ALL, today), enabled: tab === 'cardio' })
  const current = TABS.find((t) => t.id === tab) ?? TABS[0]

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Training</h1>
          <p className="subtle">{current.about}</p>
        </div>
        <div className="segmented" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={t.id === tab} className={t.id === tab ? 'active' : ''} onClick={() => setTrainingTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </header>
      {activities.error && <p className="error">{errorText(activities.error)}</p>}
      {!settings ? null : tab === 'log' ? (
        <div className="area-grid">
          <div className="col">
            <MinutesCard activities={activities.data ?? []} settings={settings} today={today} />
            <ActiveGoalCard settings={settings} />
          </div>
          <div className="col">
            <ActivityLog />
          </div>
        </div>
      ) : tab === 'strength' ? (
        <>
          <StrengthCard activities={activities.data ?? []} settings={settings} />
          <StrengthGoals />
        </>
      ) : tab === 'cardio' ? (
        <div className="area-grid">
          <div className="col">
            <RowingPaceCard />
          </div>
          <div className="col">
            <AerobicCard activities={activities.data ?? []} weights={weights.data ?? []} settings={settings} />
          </div>
        </div>
      ) : (
        <div className="area-grid">
          <div className="col">
            <PlanCard plan={settings.plan} />
          </div>
          <div className="col">
            <ProgramCard program={settings.program} />
            <TypicalMinutesCard settings={settings} />
          </div>
        </div>
      )}
    </div>
  )
}
