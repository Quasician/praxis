import { useState } from 'react'
import { bridgeQuiet, quietFor } from '@shared/bridgeQuiet'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, errorText, useSettings, useSyncRefresh, useUpdateStatus } from './api'
import { useUi, type Page } from './store'
import { timeAgo } from './format'
import { SOURCE_NAMES, type SyncSource } from '@shared/types'
import { WeekPage } from './pages/WeekPage'
import { TrainingPage } from './pages/TrainingPage'
import { FoodPage } from './pages/FoodPage'
import { BodyPage } from './pages/WeightPage'
import { SettingsPage } from './pages/SettingsPage'
import { SleepPage } from './pages/SleepPage'
import { HabitsPage } from './pages/HabitsPage'
import { ReadingPage } from './pages/ReadingPage'
import icon from './assets/icon.png'
import { useThemeController } from './theme'
import { BACKUPS_KEY } from './components/BackupCard'
import { machineName } from '@shared/backupMove'

// 0.22: one tab per area. (0.24: Reading.) Each holds that area's latest numbers, trend, goal and history.
const NAV: { page: Page; label: string }[] = [
  // 0.24: what you act on first (Food is the one you log by hand), what fills itself from syncs lower down.
  { page: 'week', label: 'Week' },
  { page: 'habits', label: 'Habits' },
  { page: 'food', label: 'Food' },
  { page: 'training', label: 'Training' },
  { page: 'reading', label: 'Reading' },
  { page: 'sleep', label: 'Sleep' },
  { page: 'body', label: 'Body' },
  { page: 'settings', label: 'Settings' }
]

export function App() {
  const { page, setPage } = useUi()
  const settings = useSettings().data
  useSyncRefresh()
  useThemeController(settings)

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-mark" src={icon} alt="" />
          <span>Arete</span>
        </div>
        <nav>
          {NAV.map((item) => (
            <button
              key={item.page}
              className={item.page === page ? 'nav-item active' : 'nav-item'}
              onClick={() => setPage(item.page)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <SyncPanel />
      </aside>
      <main className="content">
        <MovedIn />
        {page === 'week' && <WeekPage />}
        {page === 'habits' && <HabitsPage />}
        {page === 'training' && <TrainingPage />}
        {page === 'food' && <FoodPage />}
        {page === 'body' && <BodyPage />}
        {page === 'sleep' && <SleepPage />}
        {page === 'reading' && <ReadingPage />}
        {page === 'settings' && <SettingsPage />}
      </main>
    </div>
  )
}


function SyncPanel() {
  const settings = useSettings().data
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const version = useQuery({ queryKey: ['appInfo'], queryFn: () => api.appInfo() }).data?.version

  const hasKeys = settings && (settings.secrets.hevy || settings.secrets.concept2 || settings.secrets.todoist || settings.secrets.withingsToken || settings.secrets.garmin)
  const statuses = settings ? Object.entries(settings.lastSync) : []

  async function syncNow() {
    setBusy(true)
    setError(null)
    try {
      await api.syncNow()
      await qc.invalidateQueries()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sync-panel">
      {hasKeys ? (
        <>
          <button className="button small" onClick={syncNow} disabled={busy}>
            {busy ? 'Syncing…' : 'Sync now'}
          </button>
          {statuses.map(([source, s]) => (
            <div key={source} className={s.ok ? 'sync-line' : 'sync-line bad'} title={s.message}>
              {SOURCE_NAMES[source as SyncSource] ?? source.charAt(0).toUpperCase() + source.slice(1)}: {s.ok ? timeAgo(s.at) : 'needs attention'}
            </div>
          ))}
        </>
      ) : (
        <div className="sync-line">Connect Hevy, Concept2, Todoist, Withings or Garmin in Settings.</div>
      )}
      {error && <div className="sync-line bad">{error}</div>}
      <PraxisQuiet />
      <UpdateNotice />
      <NewerCopyNotice />
      {version && <div className="version">v{version}</div>}
    </div>
  )
}

/** When this window opened: Praxis gets a few minutes to write before its silence counts. */
const OPENED = Date.now()
const DISMISSED = 'arete.praxisQuietDismissed'

/**
 * Praxis has stopped writing its bridge file (closed for days, or removed): one quiet line, so you know why Arete isn't
 * seeing your plan or Praxis's ticks. Nothing when Praxis was never installed here. Dismissed until Praxis writes again.
 */
function PraxisQuiet() {
  const seen = useQuery({ queryKey: ['praxisSeen'], queryFn: () => api.praxisSeen(), refetchInterval: 60_000 }).data
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try {
      return localStorage.getItem(DISMISSED)
    } catch {
      return null
    }
  })
  const now = Date.now()
  const q = bridgeQuiet(seen?.writtenAt, now, OPENED)
  if (q.state !== 'quiet' || dismissed === seen?.writtenAt) return null
  const dismiss = () => {
    const w = seen?.writtenAt ?? ''
    setDismissed(w)
    try {
      localStorage.setItem(DISMISSED, w)
    } catch {
      // only for this session, then
    }
  }
  return (
    <div
      className="sync-line quiet-line"
      title="Arete keeps working on its own: habits, syncs and Todoist as usual. It just isn't seeing Praxis's plan or ticks until Praxis runs again."
    >
      Praxis last wrote {quietFor(q.at, now)} ago.
      <button className="link" aria-label="Dismiss" onClick={dismiss}>
        Dismiss
      </button>
    </div>
  )
}

/** 0.33: your other computer made a newer copy of your data (coming back from a trip): say so, and go to Backups. */
function NewerCopyNotice() {
  const setPage = useUi((s) => s.setPage)
  const backups = useQuery({ queryKey: BACKUPS_KEY, queryFn: () => api.getBackups(), refetchInterval: 10 * 60_000 })
  const copy = backups.data?.newerCopy
  if (!copy) return null
  return (
    <div className="update-ready" id="newer-copy-notice">
      <div>{machineName(copy.kind).replace(/^your/, 'Your')} has newer data.</div>
      <button className="button small" onClick={() => setPage('settings')}>
        See Backups
      </button>
    </div>
  )
}

function UpdateNotice() {
  const status = useUpdateStatus()
  if (status?.state === 'downloading')
    return (
      <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={status.percent}>
        <div className="sync-line">Downloading update {status.version}… {status.percent}%</div>
        <div className="update-bar"><span style={{ width: `${Math.max(2, status.percent)}%` }} /></div>
      </div>
    )
  if (status?.state === 'available')
    return (
      <div className="update-ready">
        <div>Version {status.version} is out.</div>
        <button className="button small" onClick={() => api.installUpdate()}>
          Download
        </button>
      </div>
    )
  if (status?.state !== 'ready') return null
  return (
    <div className="update-ready">
      <div>Version {status.version} is ready.</div>
      <button className="button small" onClick={() => api.installUpdate()}>
        Restart to update
      </button>
    </div>
  )
}

/**
 * 0.34: once Arete has moved into Praxis, a banner says so on every page: Praxis syncs and looks after your habit tasks
 * now, and nothing changes here. "Use Arete again" takes it all back (Praxis stops its own until you move in again).
 */
function MovedIn() {
  const qc = useQueryClient()
  const state = useQuery({ queryKey: ['owner'], queryFn: () => api.ownerState(), refetchInterval: 30_000 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!state.data?.quiet) return null
  const back = async () => {
    setBusy(true)
    setError('')
    try {
      qc.setQueryData(['owner'], await api.useAreteAgain())
      void qc.invalidateQueries()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="banner moved-in" id="moved-in">
      <strong>Arete has moved into Praxis.</strong> Your habits, training, sleep, body, food and reading are in Praxis's
      Progress now, and Praxis syncs and looks after your habit tasks. This window shows what's here but changes nothing.{' '}
      <button className="link" id="use-arete-again" disabled={busy} onClick={() => void back()}>
        Use Arete again
      </button>
      {error && <span className="error"> {error}</span>}
    </div>
  )
}

