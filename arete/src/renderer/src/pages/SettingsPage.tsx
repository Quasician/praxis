import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KG_PER_LB, toLocalDate } from '@shared/logic'
import { clockText, nightHours, weeklyPaceKg } from '@shared/targets'
import { hm } from '@shared/readiness'
import {
  TRAINING_KINDS,
  KIND_LABELS,
  type ActivityKind,
  type AgeGroup,
  type PublicSettings,
  type RowingTrainingLevel,
  type ThemeMode,
  type TypicalMinutes,
  type UpdateStatus,
  type SyncStatus,
  type TrainingProgram,
  type WeeklyPlan
} from '@shared/types'
import { api, errorText, keys, useClaudeStatus, useSettings, useUpdateSettings, useUpdateStatus } from '../api'
import { timeAgo } from '../format'
import { guessLocation, sunTimes } from '@shared/sun'
import { useTheme, type ThemeName } from '../theme'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

type KeyName = 'hevy' | 'todoist' | 'anthropic' | 'concept2'
const KEY_HELP: Record<KeyName, { label: string; help: string; url: string }> = {
  hevy: {
    label: 'Hevy API key',
    help: 'Imports your lifting workouts. Needs Hevy Pro; create the key in Hevy’s web app under Settings → Developer.',
    url: 'https://hevy.com/settings?developer'
  },
  todoist: {
    label: 'Todoist API token',
    help: "Puts each day's habits on your Todoist list, so Praxis shows them, and logs a habit when you tick its task. It's the same token Praxis uses: Todoist → Settings → Integrations → Developer.",
    url: 'https://app.todoist.com/app/settings/integrations/developer'
  },
  anthropic: {
    label: 'Anthropic API key (optional)',
    help: 'Not needed when Claude Code is signed in on this PC: meal estimates go through it, on your Claude subscription. A key is only a fallback (a fraction of a cent per meal). Create one at console.anthropic.com under API keys.',
    url: 'https://console.anthropic.com/settings/keys'
  },
  concept2: {
    label: 'Concept2 Logbook token',
    help: 'Imports your rowing sessions. Generate it on log.concept2.com under Edit Profile → Applications.',
    url: 'https://log.concept2.com/'
  }
}

export function SettingsPage() {
  const settings = useSettings()
  if (!settings.data) return <div className="page">{settings.error && errorText(settings.error)}</div>
  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="subtle">Everything here stays on this PC. Keys are encrypted with Windows’ own protection.</p>
        </div>
      </header>
      <div className="two-col">
        <div className="col">
          <KeysCard settings={settings.data} />
          <ProgramCard program={settings.data.program} />
          <FitnessCard settings={settings.data} />
          <LightingCard settings={settings.data} />
          <AppCard settings={settings.data} />
        </div>
        <div className="col">
          <GoalsCard settings={settings.data} />
          <PlanCard plan={settings.data.plan} />
          <TypicalMinutesCard settings={settings.data} />
        </div>
      </div>
    </div>
  )
}

function KeysCard({ settings }: { settings: PublicSettings }) {
  return (
    <section className="card">
      <h2>Connections</h2>
      {!settings.canEncrypt && (
        <p className="error">Windows encryption isn’t available, so keys can’t be saved safely right now.</p>
      )}
      {(Object.keys(KEY_HELP) as KeyName[]).map((name) => (
        <KeyRow
          key={name}
          name={name}
          saved={settings.secrets[name]}
          status={name === 'anthropic' ? undefined : settings.lastSync[name]}
        />
      ))}
      <ClaudeLine />
      <WithingsConnect settings={settings} />
      <GarminConnect settings={settings} />
    </section>
  )
}

/** Withings: your own developer app's Client ID and secret, then one sign-in. After that, weigh-ins sync every hour. */
function WithingsConnect({ settings }: { settings: PublicSettings }) {
  const qc = useQueryClient()
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const haveId = settings.secrets.withingsClientId, haveSecret = settings.secrets.withingsSecret
  const connected = settings.secrets.withingsToken
  const status = settings.lastSync.withings

  async function run(fn: () => Promise<PublicSettings>) {
    setError(null)
    setBusy(true)
    try {
      qc.setQueryData(keys.settings, await fn())
      void qc.invalidateQueries()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  function saveKeys(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      if (clientId.trim()) await api.setSecret('withingsClientId', clientId)
      const s = secret.trim() ? await api.setSecret('withingsSecret', secret) : await api.getSettings()
      setClientId('')
      setSecret('')
      return s
    })
  }

  return (
    <div className="key-row" id="withings-connect">
      <div className="key-info">
        <strong>Withings</strong>
        <span className={connected ? 'pill ok' : 'pill'}>{connected ? 'Connected' : haveId && haveSecret ? 'Ready to connect' : 'Not set'}</span>
        <p className="subtle small">
          Pulls in your weigh-ins and body fat from your Withings scale every hour. Enter your Withings developer app’s
          Client ID and secret, then connect once with your Withings sign-in. Callback URL to register on Withings:{' '}
          <code>https://quasician.github.io/arete/withings-callback.html</code>{' '}
          <a href="https://developer.withings.com/dashboard/" target="_blank" rel="noreferrer">
            Open
          </a>
        </p>
        {status && (
          <p className={status.ok ? 'subtle small' : 'error small'}>
            Last sync {timeAgo(status.at)}: {status.message}
          </p>
        )}
      </div>
      <form className="form-row tight" onSubmit={saveKeys}>
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          aria-label="Withings Client ID"
          placeholder={haveId ? 'Client ID saved (paste to replace)' : 'Client ID'}
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
        />
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          aria-label="Withings client secret"
          placeholder={haveSecret ? 'Secret saved (paste to replace)' : 'Client secret'}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
        <button className="button small" type="submit" disabled={busy || (!clientId.trim() && !secret.trim())}>
          Save
        </button>
      </form>
      <div className="form-row tight">
        <button
          className="button small"
          type="button"
          disabled={busy || !haveId || !haveSecret}
          onClick={() => run(() => api.connectWithings())}
        >
          {busy ? 'Waiting for Withings…' : connected ? 'Reconnect Withings' : 'Connect Withings'}
        </button>
        {connected && (
          <button className="button small ghost" type="button" disabled={busy} onClick={() => run(() => api.disconnectWithings())}>
            Disconnect
          </button>
        )}
        {(haveId || haveSecret) && !connected && (
          <button
            className="button small ghost"
            type="button"
            disabled={busy}
            onClick={() => run(async () => { await api.setSecret('withingsClientId', null); return api.setSecret('withingsSecret', null) })}
          >
            Remove keys
          </button>
        )}
      </div>
      {busy && <p className="subtle small">Sign in to Withings in your browser and allow Arete. This page updates when you’re done.</p>}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

/** Where meal estimates go: Claude Code on this PC (your subscription), else the Anthropic key. */
function ClaudeLine() {
  const qc = useQueryClient()
  const status = useClaudeStatus()
  const s = status.data
  const [checking, setChecking] = useState(false)
  async function recheck() {
    setChecking(true)
    try {
      qc.setQueryData(keys.claude, await api.claudeStatus(true))
    } finally {
      setChecking(false)
    }
  }
  const text = !s
    ? 'Checking for Claude Code…'
    : s.claudeCode.loggedIn
      ? `Meal estimates use Claude Code on this PC${s.claudeCode.version ? ` (${s.claudeCode.version})` : ''}, on your Claude subscription. No key needed.`
      : s.claudeCode.installed
        ? `Claude Code is installed but not signed in: open a terminal, run claude, and sign in.${s.apiKey ? ' Until then, estimates use your Anthropic key.' : ''}`
        : s.apiKey
          ? 'Meal estimates use your Anthropic key. With Claude Code signed in on this PC (as Praxis uses it), no key is needed.'
          : 'Meal estimates need Claude Code signed in on this PC (as Praxis uses it), or an Anthropic key.'
  return (
    <div className="key-row" id="claude-line">
      <div className="key-info">
        <strong>Claude</strong>
        <span className={s?.via ? 'pill ok' : 'pill'}>{s?.via === 'claude-code' ? 'Claude Code' : s?.via === 'api' ? 'API key' : 'Not set'}</span>
        <p className="subtle small">{text}</p>
      </div>
      <div className="form-row tight">
        <button className="button small ghost" type="button" disabled={checking} onClick={() => void recheck()}>
          {checking ? 'Checking…' : 'Check again'}
        </button>
      </div>
    </div>
  )
}

const GARMIN_KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken'

/**
 * Garmin: your own Personal API key, made in Garmin Connect on the web. Arete reads last night's sleep and HRV with it,
 * so Praxis can suggest how the morning starts. Garmin doesn't say when a key runs out, so you give the date.
 */
function GarminConnect({ settings }: { settings: PublicSettings }) {
  const qc = useQueryClient()
  const [key, setKey] = useState('')
  const [until, setUntil] = useState(settings.garminKeyExpires ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saved = settings.secrets.garmin
  const status = settings.lastSync.garmin
  const today = toLocalDate(new Date())
  const left = saved && settings.garminKeyExpires
    ? Math.round((Date.parse(`${settings.garminKeyExpires}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 864e5)
    : null
  async function run(fn: () => Promise<PublicSettings>, sync = false) {
    setError(null)
    setBusy(true)
    try {
      qc.setQueryData(keys.settings, await fn())
      if (sync) await api.syncNow()
      void qc.invalidateQueries()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    const newKey = key.trim()
    void run(async () => {
      if (newKey) await api.setSecret('garmin', newKey)
      const s = await api.updateSettings({ garminKeyExpires: until || null })
      setKey('')
      return s
    }, !!newKey)
  }
  return (
    <div className="key-row" id="garmin-connect">
      <div className="key-info">
        <strong>Garmin</strong>
        <span className={saved ? 'pill ok' : 'pill'}>{saved ? 'Saved' : 'Not set'}</span>
        <p className="subtle small">
          Reads last night’s sleep and HRV from your watch, so Praxis can suggest how your morning starts. Make a Personal
          API key in Garmin Connect on the web (Settings → Personal API Key), choose how long it lasts, and paste it here.
          Garmin shows the key only once.{' '}
          <a href={GARMIN_KEY_PAGE} target="_blank" rel="noreferrer">
            Open Garmin Connect
          </a>
        </p>
        {status && (
          <p className={status.ok ? 'subtle small' : 'error small'}>
            Last sync {timeAgo(status.at)}: {status.message}
          </p>
        )}
        {left != null && left <= 14 && (
          <p className="error small">
            {left <= 0 ? 'The key has run out.' : `The key runs out in ${left} day${left === 1 ? '' : 's'}.`} Make a new one in
            Garmin Connect and save it here.
          </p>
        )}
      </div>
      <form className="form-row tight" onSubmit={save}>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          aria-label="Garmin Personal API key"
          placeholder={saved ? 'Key saved (paste to replace)' : 'Personal API key'}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <label className="subtle small">
          The key runs out on{' '}
          <input type="date" aria-label="The Garmin key runs out on" value={until} onChange={(e) => setUntil(e.target.value)} />
        </label>
        <button
          className="button small"
          type="submit"
          disabled={busy || (!key.trim() && until === (settings.garminKeyExpires ?? ''))}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        {saved && (
          <button
            className="button small ghost"
            type="button"
            disabled={busy}
            onClick={() => run(async () => { await api.setSecret('garmin', null); return api.updateSettings({ garminKeyExpires: null }) })}
          >
            Remove
          </button>
        )}
      </form>
      <p className="subtle small">The key is encrypted on this PC. Arete reminds you two weeks before the date above.</p>
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

function KeyRow({
  name,
  saved,
  status
}: {
  name: KeyName
  saved: boolean
  status?: SyncStatus
}) {
  const qc = useQueryClient()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const info = KEY_HELP[name]

  async function save(next: string | null) {
    setError(null)
    try {
      const updated = await api.setSecret(name, next)
      qc.setQueryData(keys.settings, updated)
      setValue('')
      if (next && name !== 'anthropic' && name !== 'todoist') void api.syncNow().then(() => qc.invalidateQueries())
    } catch (err) {
      setError(errorText(err))
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (value.trim()) void save(value)
  }

  return (
    <div className="key-row">
      <div className="key-info">
        <strong>{info.label}</strong>
        <span className={saved ? 'pill ok' : 'pill'}>{saved ? 'Saved' : 'Not set'}</span>
        <p className="subtle small">
          {info.help}{' '}
          <a href={info.url} target="_blank" rel="noreferrer">
            Open
          </a>
        </p>
        {status && (
          <p className={status.ok ? 'subtle small' : 'error small'}>
            Last sync {timeAgo(status.at)}: {status.message}
          </p>
        )}
      </div>
      <form className="form-row tight" onSubmit={submit}>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={saved ? 'Paste a new key to replace it' : 'Paste key'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="button small" type="submit" disabled={!value.trim()}>
          Save
        </button>
        {saved && (
          <button className="button small ghost" type="button" onClick={() => save(null)}>
            Remove
          </button>
        )}
      </form>
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

function PlanCard({ plan }: { plan: WeeklyPlan }) {
  const update = useUpdateSettings()
  const [draft, setDraft] = useState<WeeklyPlan>(plan)
  useEffect(() => setDraft(plan), [plan])
  const dirty = JSON.stringify(draft) !== JSON.stringify(plan)

  function toggle(day: number, kind: ActivityKind) {
    setDraft((d) => d.map((kinds, i) => (i !== day ? kinds : kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind])))
  }

  return (
    <section className="card">
      <h2>Weekly plan</h2>
      <p className="subtle small">What you plan to do on each day. The Week page compares this against what actually happened.</p>
      <table className="plan-table">
        <thead>
          <tr>
            <th />
            {TRAINING_KINDS.map((k) => (
              <th key={k}>{KIND_LABELS[k]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAYS.map((day, i) => (
            <tr key={day}>
              <td>{day}</td>
              {TRAINING_KINDS.map((k) => (
                <td key={k}>
                  <input
                    type="checkbox"
                    aria-label={`${KIND_LABELS[k]} on ${day}`}
                    checked={draft[i].includes(k)}
                    onChange={() => toggle(i, k)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <button className="button" disabled={!dirty || update.isPending} onClick={() => update.mutate({ plan: draft })}>
          Save plan
        </button>
        {dirty && (
          <button className="button ghost" onClick={() => setDraft(plan)}>
            Discard changes
          </button>
        )}
      </div>
      {update.error && <p className="error small">{errorText(update.error)}</p>}
    </section>
  )
}

function ProgramCard({ program }: { program: TrainingProgram | null }) {
  const update = useUpdateSettings()
  const [name, setName] = useState(program?.name ?? '')
  const [start, setStart] = useState(program?.start ?? toLocalDate(new Date()))
  const [weeks, setWeeks] = useState(String(program?.weeks ?? 12))
  const [kind, setKind] = useState<ActivityKind>(program?.kind ?? 'row')

  function submit(e: FormEvent) {
    e.preventDefault()
    update.mutate({ program: { name: name.trim() || 'Program', start, weeks: Number(weeks), kind } })
  }

  return (
    <section className="card">
      <h2>Training program</h2>
      <p className="subtle small">A program with a start date and length, shown on the Week page as “week N of M”.</p>
      <form className="form-row" onSubmit={submit}>
        <label className="grow">
          Name
          <input value={name} maxLength={80} placeholder="e.g. Rowing HIIT + Zone 2" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Starts
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
        </label>
        <label>
          Weeks
          <input type="number" min="1" max="104" value={weeks} onChange={(e) => setWeeks(e.target.value)} required />
        </label>
        <label>
          Type
          <select value={kind} onChange={(e) => setKind(e.target.value as ActivityKind)}>
            {TRAINING_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <button className="button" type="submit" disabled={update.isPending}>
          Save program
        </button>
        {program && (
          <button className="button ghost" type="button" onClick={() => update.mutate({ program: null })}>
            Clear
          </button>
        )}
      </form>
      {update.error && <p className="error small">{errorText(update.error)}</p>}
    </section>
  )
}

function FitnessCard({ settings }: { settings: PublicSettings }) {
  const update = useUpdateSettings()
  return (
    <section className="card">
      <h2>Units and comparisons</h2>
      <div className="settings-grid">
        <span>Weight units</span>
        <div className="segmented">
          {(['lb', 'kg'] as const).map((u) => (
            <button key={u} className={settings.units === u ? 'active' : ''} onClick={() => update.mutate({ units: u })}>
              {u === 'lb' ? 'Pounds' : 'Kilograms'}
            </button>
          ))}
        </div>
        <span>VO2max reference group</span>
        <div className="segmented">
          {(['20-29', '30-39'] as AgeGroup[]).map((g) => (
            <button key={g} className={settings.ageGroup === g ? 'active' : ''} onClick={() => update.mutate({ ageGroup: g })}>
              Men {g}
            </button>
          ))}
        </div>
        <span>Rowing training level</span>
        <div>
          <div className="segmented">
            {(['low', 'high'] as RowingTrainingLevel[]).map((l) => (
              <button key={l} className={settings.rowingLevel === l ? 'active' : ''} onClick={() => update.mutate({ rowingLevel: l })}>
                {l === 'low' ? 'Not highly trained' : 'Highly trained'}
              </button>
            ))}
          </div>
          <p className="subtle small">
            Concept2 counts as highly trained someone who has rowed at least four days a week for several years. It
            changes the VO2max formula.
          </p>
        </div>
      </div>
      {update.error && <p className="error small">{errorText(update.error)}</p>}
    </section>
  )
}

function TypicalMinutesCard({ settings }: { settings: PublicSettings }) {
  const update = useUpdateSettings()
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(TRAINING_KINDS.map((k) => [k, settings.typicalMinutes[k] ? String(settings.typicalMinutes[k]) : '']))
  )
  const parsed: TypicalMinutes = {}
  for (const k of TRAINING_KINDS) {
    const n = Number(draft[k])
    if (draft[k] && Number.isInteger(n) && n > 0 && n <= 1440) parsed[k] = n
  }
  const dirty = JSON.stringify(parsed) !== JSON.stringify(settings.typicalMinutes)
  return (
    <section className="card">
      <h2>Typical session length</h2>
      <p className="subtle small">
        Used for sessions logged without a duration, such as one-click check-ins, so they count toward weekly active
        minutes. Leave blank to not count them.
      </p>
      <div className="minutes-grid">
        {TRAINING_KINDS.map((k) => (
          <label key={k}>
            {KIND_LABELS[k]}
            <input
              type="number"
              min="1"
              max="1440"
              placeholder="min"
              value={draft[k]}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <button className="button" disabled={!dirty || update.isPending} onClick={() => update.mutate({ typicalMinutes: parsed })}>
        Save lengths
      </button>
      {update.error && <p className="error small">{errorText(update.error)}</p>}
    </section>
  )
}

function LightingCard({ settings }: { settings: PublicSettings }) {
  const update = useUpdateSettings()
  const theme = useTheme((t) => t.name)
  const [lat, setLat] = useState(settings.sunLocation ? String(settings.sunLocation.lat) : '')
  const [lon, setLon] = useState(settings.sunLocation ? String(settings.sunLocation.lon) : '')
  const loc = settings.sunLocation ?? guessLocation()
  const { sunrise, sunset } = sunTimes(new Date(), loc)
  const time = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

  function saveLocation(e: FormEvent) {
    e.preventDefault()
    const la = Number(lat)
    const lo = Number(lon)
    if (lat.trim() === '' && lon.trim() === '') update.mutate({ sunLocation: null })
    else if (isFinite(la) && isFinite(lo)) update.mutate({ sunLocation: { lat: la, lon: lo } })
  }

  return (
    <section className="card">
      <h2>Lighting</h2>
      <div className="segmented">
        {(
          [
            ['auto', 'Follow the time of day'],
            ['light', 'Always light'],
            ['dark', 'Always dark']
          ] as [ThemeMode, string][]
        ).map(([m, label]) => (
          <button key={m} className={settings.themeMode === m ? 'active' : ''} onClick={() => update.mutate({ themeMode: m })}>
            {label}
          </button>
        ))}
      </div>
      <p className="subtle small">
        Now: {THEME_LABELS[theme]}. Light from about 45 minutes before sunrise, warm in the two hours before sunset, then
        dusk and night colours. Today's sunrise is {time(sunrise)} and sunset {time(sunset)}
        {settings.sunLocation ? '.' : ', estimated from your time zone; set your location for exact times.'}
      </p>
      <form className="form-row tight" onSubmit={saveLocation}>
        <input className="narrow" placeholder="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} />
        <input className="narrow" placeholder="Longitude" value={lon} onChange={(e) => setLon(e.target.value)} />
        <button className="button small ghost" type="submit">
          Save location
        </button>
      </form>
      <p className="subtle small">Only used to work out sunrise and sunset; it stays on this PC. Example: 37.43, -121.90.</p>
      {update.error && <p className="error small">{errorText(update.error)}</p>}
    </section>
  )
}

const THEME_LABELS: Record<ThemeName, string> = {
  dawn: 'dawn',
  day: 'daylight',
  golden: 'golden hour',
  dusk: 'dusk',
  night: 'night'
}

function AppCard({ settings }: { settings: PublicSettings }) {
  const update = useUpdateSettings()
  const info = useQuery({ queryKey: ['appInfo'], queryFn: () => api.appInfo() }).data
  const status = useUpdateStatus()
  const [checking, setChecking] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  async function copyDiagnostics() {
    try {
      setCopied((await api.copyDiagnostics()) ? 'Copied. Paste it into your chat with Claude.' : "Couldn't copy.")
    } catch (err) {
      setCopied(`Couldn't gather the diagnostics: ${errorText(err)}`)
    }
  }

  async function check() {
    setChecking(true)
    try {
      await api.checkForUpdates()
    } finally {
      setChecking(false)
    }
  }

  return (
    <section className="card">
      <h2>App</h2>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={settings.openAtLogin}
          onChange={(e) => update.mutate({ openAtLogin: e.target.checked })}
        />
        Open Arete when Windows starts
      </label>
      <div className="update-row">
        <span>Version {info?.version ?? ''}</span>
        <span className="subtle small">{describeUpdate(status)}</span>
        {status?.state === 'ready' ? (
          <button className="button small" onClick={() => api.installUpdate()}>
            Restart to update
          </button>
        ) : (
          <button
            className="button small ghost"
            onClick={check}
            disabled={checking || status?.state === 'checking' || status?.state === 'downloading' || status?.state === 'unavailable'}
          >
            Check for updates
          </button>
        )}
      </div>
      <div className="update-row">
        <button
          className="button small ghost"
          title="Copies the version, settings (nothing private) and recent log, to paste into a chat with Claude when something's wrong"
          onClick={copyDiagnostics}
        >
          Copy diagnostics
        </button>
        <span className="subtle small">
          {copied ?? 'Version, settings and the recent log, with no keys, meals, weights or names.'}
        </span>
      </div>
      {update.error && <p className="error small">{errorText(update.error)}</p>}
    </section>
  )
}

export function describeUpdate(status: UpdateStatus | undefined): string {
  switch (status?.state) {
    case 'checking':
      return 'Checking for updates…'
    case 'downloading':
      return `Downloading ${status.version} (${status.percent}%)…`
    case 'ready':
      return `Version ${status.version} is ready to install.`
    case 'latest':
      return `Up to date (checked ${timeAgo(status.checkedAt)}).`
    case 'error':
      return `Couldn't check for updates: ${status.message}`
    case 'unavailable':
      return 'Updates only apply to the installed app.'
    default:
      return 'Checks automatically at start-up and every six hours.'
  }
}

// Sleep goals from 5 to 11 hours, in quarter hours; bedtimes and wake times in quarter hours across the night.
const SLEEP_CHOICES = Array.from({ length: 25 }, (_, i) => 300 + i * 15)
const quarterHours = (fromHour: number, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const total = (fromHour * 60 + i * 15) % 1440
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  })
const BEDTIMES = quarterHours(20, 21) // 8 pm to 1 am
const WAKE_TIMES = quarterHours(4, 21) // 4 am to 9 am

/** Where you should be: each goal draws a dashed line on its chart. */
function GoalsCard({ settings }: { settings: PublicSettings }) {
  const update = useUpdateSettings()
  const lb = settings.units === 'lb'
  const show = (kg: number) => (lb ? kg / KG_PER_LB : kg).toFixed(1)
  const goal = settings.weightGoal
  const [target, setTarget] = useState(goal ? show(goal.targetKg) : '')
  const [by, setBy] = useState(goal?.by ?? '')
  const [active, setActive] = useState(String(settings.activeMinutesGoal))
  useEffect(() => setTarget(goal ? show(goal.targetKg) : ''), [goal?.targetKg, settings.units])
  function saveWeight(e: FormEvent) {
    e.preventDefault()
    const n = Number(target)
    if (!n || !by) return
    update.mutate({ weightGoal: { targetKg: lb ? n * KG_PER_LB : n, by } })
  }
  const pace = goal ? weeklyPaceKg(goal) : null
  const unit = lb ? 'lb' : 'kg'
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const activeNumber = Number(active)
  return (
    <section className="card">
      <h2>Goals</h2>
      <p className="subtle small">Each goal draws a dashed green line on its chart, so you can see where you should be.</p>
      <div className="settings-grid">
        <span>Sleep</span>
        <select className="goal-select" value={settings.sleepGoalMinutes} onChange={(e) => update.mutate({ sleepGoalMinutes: Number(e.target.value) })}>
          {SLEEP_CHOICES.map((m) => (
            <option key={m} value={m}>{hm(m)} a night</option>
          ))}
        </select>
        <span>Fall asleep by</span>
        <select className="goal-select" value={settings.bedtimeGoal} onChange={(e) => update.mutate({ bedtimeGoal: e.target.value })}>
          {BEDTIMES.map((t) => (
            <option key={t} value={t}>{clockText(nightHours(t))}</option>
          ))}
        </select>
        <span>Wake up at</span>
        <select className="goal-select" value={settings.wakeGoal} onChange={(e) => update.mutate({ wakeGoal: e.target.value })}>
          {WAKE_TIMES.map((t) => (
            <option key={t} value={t}>{clockText(nightHours(t))}</option>
          ))}
        </select>
        <span>Active minutes</span>
        <div className="inline-form">
          <input type="number" min="30" max="2000" step="10" value={active} onChange={(e) => setActive(e.target.value)} />
          <span className="subtle small">a week</span>
          <button
            className="button"
            disabled={!Number.isInteger(activeNumber) || activeNumber < 30 || activeNumber > 2000 || activeNumber === settings.activeMinutesGoal || update.isPending}
            onClick={() => update.mutate({ activeMinutesGoal: activeNumber })}
          >
            Save
          </button>
        </div>
        <span>Weight</span>
        <div>
          <form className="inline-form" onSubmit={saveWeight}>
            <input type="number" step="0.1" placeholder={unit} value={target} onChange={(e) => setTarget(e.target.value)} />
            <span className="subtle small">{unit} by</span>
            <input type="date" min={toLocalDate(new Date())} value={by} onChange={(e) => setBy(e.target.value)} />
            <button className="button" disabled={!Number(target) || !by || update.isPending}>Save</button>
            {goal && (
              <button type="button" className="button ghost" onClick={() => update.mutate({ weightGoal: null })}>
                Clear
              </button>
            )}
          </form>
          <p className="subtle small">
            {goal && pace != null
              ? `The line runs from ${show(goal.startKg)} ${unit} on ${day(goal.startDate)} to ${show(goal.targetKg)} ${unit} on ${day(goal.by)}: about ${show(Math.abs(pace))} ${unit} a week.`
              : 'The line starts from your current trend weight, today.'}
          </p>
        </div>
      </div>
      {update.error && <p className="error small">{errorText(update.error)}</p>}
    </section>
  )
}
