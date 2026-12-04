// 0.30 Settings → Backups: the folder the nightly copy goes to, the copies there are, and a restore that needs the word
// typed (and saves a copy of what's here first). The copying is in src/main/backup.ts.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RESTORE_WORD, type BackupState } from '@shared/backup'
import { machineName } from '@shared/backupMove'
import { api, errorText } from '../api'
import { isMac, thisComputer } from '../platform'

export const BACKUPS_KEY = ['backups'] as const
const KEY = BACKUPS_KEY
const size = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
const when = (t: number) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function BackupCard() {
  const qc = useQueryClient()
  const state = useQuery({ queryKey: KEY, queryFn: () => api.getBackups() })
  const [folder, setFolder] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  const [word, setWord] = useState('')
  const [restarting, setRestarting] = useState(false)

  const run = async (fn: () => Promise<BackupState>) => {
    setBusy(true)
    setError(null)
    try {
      qc.setQueryData(KEY, await fn())
      setFolder(null)
    } catch (err) {
      setError(errorText(err))
      void qc.invalidateQueries({ queryKey: KEY })
    } finally {
      setBusy(false)
    }
  }
  const restore = async () => {
    if (!pick) return
    setBusy(true)
    setError(null)
    try {
      await api.restoreBackup(pick, word)
      setRestarting(true)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  const s = state.data
  if (!s) return <section className="card" id="backups"><h2>Backups</h2>{state.error && <p className="error small">{errorText(state.error)}</p>}</section>
  const typed = folder ?? s.folder ?? ''
  const chosen = s.backups.find((b) => b.name === pick)
  return (
    <section className="card" id="backups">
      <h2>Backups</h2>
      <p className="subtle small">
        Every night (or the first time Arete runs after 3 AM) Arete copies <b>your health data</b> (every workout, meal, weigh-in,
        night of sleep and habit log) and <b>your settings</b> (habits, goals, plan and program) to a folder you choose. A
        OneDrive or Dropbox folder keeps them off {thisComputer}, which also puts your health data in that cloud: pick one you trust.
        Your API keys are <b>not</b> copied; they stay on {thisComputer}.
      </p>
      <p className="subtle small">Kept: the newest copy from each of the last 7 days, 4 weeks and 6 months. Arete only touches its own “Arete backups” folder inside the one you choose.</p>
      <div className="row">
        <input aria-label="Backup folder" placeholder={isMac ? '~/Library/CloudStorage/OneDrive/Backups' : 'C:\\Users\\you\\OneDrive\\Backups'} value={typed} onChange={(e) => setFolder(e.target.value)} style={{ flex: 1 }} />
        <button className="button ghost small" disabled={busy || !typed.trim() || typed.trim() === s.folder} onClick={() => run(() => api.setBackupFolder(typed))}>Use this folder</button>
        <button className="button ghost small" disabled={busy} onClick={() => run(() => api.chooseBackupFolder())}>Choose…</button>
      </div>
      <p className="subtle small" id="backup-status">
        {!s.folder
          ? 'Backups are off. Choose a folder to start.'
          : s.lastError
            ? `The last copy failed: ${s.lastError}`
            : s.lastAt
              ? `Last copy ${when(s.lastAt)}, in ${s.backupDir}.`
              : 'No copy yet.'}
      </p>
      {s.newerCopy && (
        <div className="backup-newer" id="backup-newer">
          <p className="small">
            <b>{machineName(s.newerCopy.kind)}</b> made a newer copy on <b>{when(s.newerCopy.at)}</b>, after anything here. Restore it
            to carry on where you left off there. Until you choose, {thisComputer} doesn’t make its own copies, so it can’t bury that one.
          </p>
          <div className="row">
            <button className="button small" disabled={busy} onClick={() => { setPick(s.newerCopy?.name ?? null); setWord('') }}>Restore that copy…</button>
            <button className="link" disabled={busy} onClick={() => run(() => api.keepThisData())}>Keep what’s on {thisComputer}</button>
          </div>
        </div>
      )}
      {s.folder && !s.newerCopy && (
        <div className="update-row">
          <button className="button small" disabled={busy} onClick={() => run(() => api.backUpNow())}>{busy ? 'Working…' : 'Back up now'}</button>
          <button className="link danger" disabled={busy} onClick={() => run(() => api.setBackupFolder(null))}>Turn off backups</button>
        </div>
      )}
      {error && <p className="error small">{error}</p>}

      {s.backups.length > 0 && (
        <>
          <h3>Restore</h3>
          <p className="subtle small">Puts your data and settings back the way they were in that copy. What’s here now is saved first (in Arete’s data folder, under before-restore), then Arete restarts.</p>
          <ul className="backup-list">
            {s.backups.map((b) => (
              <li key={b.name} className={pick === b.name ? 'picked' : ''}>
                <span>{when(b.at)}{b.kind && b.kind !== s.here ? <span className="subtle small"> · from {machineName(b.kind)}</span> : null}</span>
                <span className="subtle small">{size(b.bytes)}</span>
                <button className="button ghost small" disabled={busy} onClick={() => { setPick(pick === b.name ? null : b.name); setWord('') }}>
                  {pick === b.name ? 'Cancel' : 'Restore…'}
                </button>
              </li>
            ))}
          </ul>
          {chosen && (
            <div className="backup-confirm">
              <p className="small">
                This replaces <b>all</b> your Arete data and settings with the copy from <b>{when(chosen.at)}</b>. Anything logged since
                then is set aside in the safety copy, not lost.
                Type <b>{RESTORE_WORD}</b> to go ahead.
              </p>
              <div className="row">
                <input aria-label={`Type ${RESTORE_WORD} to confirm`} value={word} autoComplete="off" onChange={(e) => setWord(e.target.value)} />
                <button className="button ghost small danger-text" disabled={busy || word.trim().toLowerCase() !== RESTORE_WORD} onClick={restore}>
                  {restarting ? 'Restarting…' : 'Restore this copy'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
