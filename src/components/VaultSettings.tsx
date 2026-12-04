// 5.10 Notes in Obsidian, in Planner settings: the vault's folder, and the hobby notes Praxis found in it with the words
// that point a block at each one.
import { useState } from "react";
import { api } from "../lib/api";
import type { VaultCfg, VaultNote } from "../domain/vault";
import { isMac } from "../lib/platform";

export function VaultSettings({ vault, set }: { vault: VaultCfg | null; set: (v: VaultCfg | null) => void }) {
  const [path, setPath] = useState(vault?.path || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notes = vault?.notes || [];
  const find = async () => {
    const p = path.trim();
    if (!p) { set(null); setError(null); return; }
    setBusy(true); setError(null);
    try {
      const r = await api<{ ok: boolean; error?: string; hubs?: VaultNote[] }>(`/api/vault/hubs?path=${encodeURIComponent(p)}`);
      if (!r.ok) { setError(r.error || "Couldn't read that folder."); return; }
      // Keep the words you already set for a note.
      const hubs = (r.hubs || []).map((h) => notes.find((n) => n.note === h.note) || h);
      set({ path: p, notes: hubs });
      if (!hubs.length) setError("No hobby notes there yet: a top-level folder with a note of the same name (Piano/Piano.md).");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const edit = (i: number, match: string) => vault && set({ ...vault, notes: notes.map((n, j) => (j === i ? { ...n, match } : n)) });
  return (
    <div id="ps-vault">
      <h3 className="ps-h">Notes in Obsidian</h3>
      <p className="dialog-sub">A block for a hobby opens its note in your vault when it starts, and each session you answer goes into that note's <b>Practice log</b>: the date, the real minutes, and where you left off. Praxis only adds its own lines there.</p>
      <div className="ol-row">
        <input type="text" id="ps-vault-path" aria-label="Vault folder" placeholder={isMac ? "~/Documents/Atelier" : "G:\\Atelier"} value={path} onChange={(e) => setPath(e.target.value)} style={{ flex: "1 1 240px" }} />
        <button type="button" className="ghost-btn" id="ps-vault-find" disabled={busy} onClick={find}>{busy ? "Looking…" : vault ? "Look again" : "Find my hobby notes"}</button>
        {vault && <button type="button" className="ghost-btn" id="ps-vault-off" onClick={() => { set(null); setPath(""); }}>Turn off</button>}
      </div>
      {error && <p className="dialog-sub" id="ps-vault-error">{error}</p>}
      {vault && notes.length > 0 && (
        <div className="ps-windows" id="ps-vault-notes">
          <div className="ps-window-row ps-vault-row ps-window-head"><span>Note</span><span>Blocks with these words open it</span></div>
          {notes.map((n, i) => (
            <div className="ps-window-row ps-vault-row" key={n.note} data-note={n.note}>
              <span>{n.note.replace(/\.md$/i, "").split("/").pop()}</span>
              <input type="text" aria-label={`Words for ${n.note}`} value={n.match} onChange={(e) => edit(i, e.target.value)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
