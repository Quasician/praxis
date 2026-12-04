// 5.14 Backups, in Settings: the folder the nightly copy goes to, the copies there are, and a restore that needs the word
// typed (and makes a safety copy of what's here first). The copying itself is in server/backup.ts.
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { RESTORE_WORD } from "../domain/backup";
import { toast } from "../state/ui";
import { isMac } from "../lib/platform";
import { machineName, type MachineKind } from "../domain/backupMove";

interface Backup { name: string; at: number; bytes: number; files: string[]; kind?: MachineKind }
interface State { folder: string | null; lastAt: number | null; lastError: string | null; backupDir: string | null; backups: Backup[]; desktop: boolean; canPick: boolean; here?: MachineKind; newerCopy?: Backup | null }

const size = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const when = (t: number) => new Date(t).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function BackupSettings() {
  const [st, setSt] = useState<State | null>(null);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [word, setWord] = useState("");

  const load = () => api<State>("/api/backup").then((s) => { setSt(s); return s; }).catch((e) => { setError((e as Error).message); return null; });
  useEffect(() => { void load().then((s) => setPath(s?.folder || "")); }, []);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true); setError(null);
    try { await api("/api/backup", { method: "POST", body }); const s = await load(); setPath(s?.folder || ""); window.dispatchEvent(new Event("praxis:backups-changed")); return true; }
    catch (e) { setError((e as Error).message); await load(); return false; }
    finally { setBusy(false); }
  };
  const restore = async () => {
    if (!pick) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ restarting: boolean }>("/api/backup/restore", { method: "POST", body: { name: pick, confirm: word } });
      toast(r.restarting ? "Restored. Praxis is restarting…" : "Restored. Reloading…");
      if (!r.restarting) setTimeout(() => location.reload(), 800);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  if (!st) return <div id="backup-settings"><p className="dialog-sub">{error || "Loading…"}</p></div>;
  const chosen = st.backups.find((b) => b.name === pick);
  return (
    <div id="backup-settings">
      <h3>Backups</h3>
      <p className="dialog-sub">
        Every night (or the first time Praxis runs after 3 AM) Praxis copies <b>your settings</b> (areas, calendars, planner and
        reminder settings) and <b>your history</b> (every day's record, weekly reviews and letters) to a folder you choose. A
        OneDrive or Dropbox folder keeps them off this computer too: they'll be in that cloud as well, so pick one you trust.
        Your Todoist token and Claude key are <b>not</b> copied; they stay on this computer.
      </p>
      <p className="dialog-sub">Kept: the newest copy from each of the last 7 days, 4 weeks and 6 months; older ones are removed. Praxis only touches its own "Praxis backups" folder inside the one you choose.</p>

      <div className="ol-row">
        <input type="text" id="backup-folder" aria-label="Backup folder" placeholder={isMac ? "~/Library/CloudStorage/OneDrive/Backups" : "C:\\Users\\you\\OneDrive\\Backups"} value={path} onChange={(e) => setPath(e.target.value)} style={{ flex: "1 1 240px" }} />
        <button type="button" className="ghost-btn" id="backup-set" disabled={busy || !path.trim() || path.trim() === st.folder} onClick={() => post({ action: "folder", folder: path })}>Use this folder</button>
        {st.canPick && <button type="button" className="ghost-btn" id="backup-pick" disabled={busy} onClick={() => post({ action: "pick-folder" })}>Choose…</button>}
        {st.folder && <button type="button" className="ghost-btn" id="backup-off" disabled={busy} onClick={() => post({ action: "folder", folder: "" })}>Turn off</button>}
      </div>

      {st.folder ? (
        <p className="dialog-note" id="backup-status" data-state={st.lastError ? "failing" : st.lastAt ? "ok" : "none"}>
          {st.lastError ? <>The last copy failed: {st.lastError}</> : st.lastAt ? <>Last copy {when(st.lastAt)}.</> : <>No copy yet.</>}
          {" "}Copies go to <code>{st.backupDir}</code>.
        </p>
      ) : (
        <p className="dialog-note" id="backup-status" data-state="off">Backups are off. Choose a folder to start.</p>
      )}
      {st.newerCopy && (
        <div className="dialog-note backup-newer" id="backup-newer">
          <p><b>{machineName(st.newerCopy.kind)}</b> made a newer copy on <b>{when(st.newerCopy.at)}</b>, after anything here. Restore it to carry on where you left off there. Until you choose, this {isMac ? "Mac" : "computer"} makes no copies of its own, so it can't bury that one.</p>
          <div className="ol-row">
            <button type="button" className="ghost-btn" id="backup-newer-restore" disabled={busy} onClick={() => { setPick(st.newerCopy?.name ?? null); setWord(""); }}>Restore that copy…</button>
            <button type="button" className="ghost-btn" id="backup-keep" disabled={busy} onClick={() => { void post({ action: "keep" }); }}>Keep what's here</button>
          </div>
        </div>
      )}
      {st.folder && !st.newerCopy && <div className="settings-row"><button type="button" className="ghost-btn" id="backup-now" disabled={busy} onClick={async () => { if (await post({ action: "now" })) toast("Backed up"); }}>{busy ? "Working…" : "Back up now"}</button></div>}
      {error && <p className="dialog-sub" id="backup-error" role="alert">{error}</p>}

      {st.backups.length > 0 && (
        <>
          <h4>Restore</h4>
          <p className="dialog-sub">Puts your settings and history back the way they were in that copy. What's here now is saved first (in Praxis's data folder, under before-restore), then Praxis restarts.</p>
          <ul className="conn-list" id="backup-list">
            {st.backups.map((b) => (
              <li key={b.name} className={`conn-row backup-row${pick === b.name ? " on" : ""}`} data-backup={b.name}>
                <span className="conn-name">{when(b.at)}{b.kind && st.here && b.kind !== st.here ? <span className="conn-detail"> · from {machineName(b.kind)}</span> : null}</span>
                <span className="conn-detail">{size(b.bytes)}{b.files.length < 2 ? " · settings only" : ""}</span>
                <button type="button" className="ghost-btn" disabled={busy} onClick={() => { setPick(pick === b.name ? null : b.name); setWord(""); }}>{pick === b.name ? "Cancel" : "Restore…"}</button>
              </li>
            ))}
          </ul>
          {chosen && (
            <div className="dialog-note" id="backup-confirm">
              <p>This replaces <b>all</b> your Praxis settings and history with the copy from <b>{when(chosen.at)}</b>. Anything you did since then is set aside, not lost: it's in the safety copy. Type <b>{RESTORE_WORD}</b> to go ahead.</p>
              <div className="ol-row">
                <input type="text" id="backup-word" aria-label={`Type ${RESTORE_WORD} to confirm`} value={word} autoComplete="off" onChange={(e) => setWord(e.target.value)} />
                <button type="button" className="ghost-btn danger" id="backup-restore" disabled={busy || word.trim().toLowerCase() !== RESTORE_WORD} onClick={restore}>Restore this copy</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
