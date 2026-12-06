import { useState } from "react";
import { PLANNER_DEFAULTS } from "../domain/planner";
import type { PlannerSettings as Settings } from "../lib/types";
import { updateConfig } from "../data/actions";
import { useData } from "../data/useData";
import { toast, useUi } from "../state/ui";
import { Dialog, Fold } from "./common";
import { SCALES, type ScaleName } from "../domain/rewards";
import { previewScale } from "../lib/chime";
import { CONTEXTS, CTX_KEYS, musicLink, parseWindow, type Ctx } from "../domain/contexts";
import { WindowsSettings, windowProblem } from "./WindowsSettings";
import { VaultSettings } from "./VaultSettings";
import type { VaultCfg } from "../domain/vault";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function PlannerSettingsDialog() {
  return <Dialog name="planner" id="planner-dialog"><PlannerBody /></Dialog>;
}

export function PlannerBody() {
  const { cfg, config } = useData();
  const [music, setMusic] = useState<Partial<Record<Ctx, string>>>(config?.contextMusic || {});
  const [byActivity, setByActivity] = useState<{ match: string; link: string }[]>(config?.activityMusic || []);
  const setRule = (i: number, k: "match" | "link", v: string) => setByActivity((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const close = useUi((s) => s.closeDialog);
  const [s, setS] = useState<Settings>(cfg);
  const [vault, setVault] = useState<VaultCfg | null>(config?.vault || null);   // 5.10
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));
  const num = (v: string, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };

  const save = async () => {
    const next: Settings = {
      ...s,
      dayStart: s.dayStart || PLANNER_DEFAULTS.dayStart, dayEnd: s.dayEnd || PLANNER_DEFAULTS.dayEnd,
      workStart: s.workStart || PLANNER_DEFAULTS.workStart, workEnd: s.workEnd || PLANNER_DEFAULTS.workEnd,
      deepLabel: (s.deepLabel || "deep").replace(/^@/, "").trim(), lightLabel: (s.lightLabel || "light").replace(/^@/, "").trim(),
      // 5.2: a window that doesn't read as "HH:MM-HH:MM" is left empty rather than saved half-right.
      peakWeekday: parseWindow(s.peakWeekday) ? s.peakWeekday!.trim() : "", peakWeekend: parseWindow(s.peakWeekend) ? s.peakWeekend!.trim() : "",
    };
    // 5.9: a time window has to read right before it's saved.
    const winBad = (next.windows || []).map(windowProblem).find(Boolean);
    if (winBad) { toast(winBad); return; }
    if (next.windows) next.windows = next.windows.map((w) => ({ ...w, name: w.name.trim().slice(0, 40), match: w.match.trim().slice(0, 200), work: w.work.trim(), off: w.off.trim() }));
    const bad = CTX_KEYS.filter((k) => (music[k] || "").trim() && !musicLink(music[k]));
    if (bad.length) { toast(`That isn't a Spotify link: ${bad.map((k) => CONTEXTS[k].name).join(", ")}. Use Share → Copy link to playlist in Spotify.`); return; }
    const contextMusic = Object.fromEntries(CTX_KEYS.map((k) => [k, musicLink(music[k])]).filter(([, v]) => v)) as Partial<Record<Ctx, string>>;
    // 5.2.1: playlists by activity; a row needs both its words and a Spotify link.
    const rules = byActivity.map((r) => ({ match: r.match.trim(), link: r.link.trim() })).filter((r) => r.match || r.link);
    const badRule = rules.find((r) => !r.match || !musicLink(r.link));
    if (badRule) { toast(badRule.match ? `“${badRule.match}” needs a Spotify playlist link.` : "Each activity playlist needs the words to look for in a task's name."); return; }
    const activityMusic = rules.map((r) => ({ match: r.match.slice(0, 80), link: musicLink(r.link)! })).slice(0, 20);
    const vaultNext = vault ? { path: vault.path, notes: vault.notes.map((n) => ({ note: n.note, match: n.match.trim().slice(0, 200) })) } : undefined;
    try { await updateConfig((c) => { const out = { ...c, planner: { ...(c.planner || {}), ...next }, contextMusic, activityMusic, ...(vaultNext ? { vault: vaultNext } : {}) }; if (!vaultNext) delete out.vault; return out; }); toast("Planner settings saved"); close("planner"); }
    catch (e) { toast(`Couldn't save: ${(e as Error).message}`); }
  };

  return (
    <form id="planner-form" className="planner-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h2>Planner</h2>
      <p className="dialog-sub">“Plan my day” fills your free time with today's tasks, hardest first. Tag tasks in Todoist with <b>@{s.deepLabel || "deep"}</b> (needs willpower) or <b>@{s.lightLabel || "light"}</b> (easy); priority breaks ties.</p>

      <div className="form-grid">
        <label>Day starts <input type="time" name="dayStart" step={900} value={s.dayStart} onChange={(e) => set("dayStart", e.target.value)} /></label>
        <label>Day ends <input type="time" name="dayEnd" step={900} value={s.dayEnd} onChange={(e) => set("dayEnd", e.target.value)} /></label>
        <label>Work starts <input type="time" name="workStart" step={900} value={s.workStart} onChange={(e) => set("workStart", e.target.value)} /></label>
        <label>Work ends <input type="time" name="workEnd" step={900} value={s.workEnd} onChange={(e) => set("workEnd", e.target.value)} /></label>
      </div>
      <div className="form-row"><span className="form-label">Work days</span>
        <div id="work-days" className="day-picks">
          {DOW.map((d, i) => (
            <label key={d} className={`day-pick ${s.workDays.includes(i) ? "on" : ""}`}>
              <input type="checkbox" value={i} checked={s.workDays.includes(i)} onChange={(e) => set("workDays", e.target.checked ? [...s.workDays, i].sort() : s.workDays.filter((x) => x !== i))} />{d}
            </label>
          ))}
        </div>
      </div>
      <label className="switch-row"><input type="checkbox" name="auto" checked={s.auto} onChange={(e) => set("auto", e.target.checked)} /> <span>Propose a plan automatically the first time I open Praxis each day</span></label>
      <label className="switch-row"><input type="checkbox" name="morningCommit" checked={s.morningCommit} onChange={(e) => set("morningCommit", e.target.checked)} /> <span>Start each day with a one-minute commit (pick today's {s.commitCount})</span></label>
      <label className="switch-row"><input type="checkbox" name="weeklyAuto" checked={s.weeklyAuto} onChange={(e) => set("weeklyAuto", e.target.checked)} /> <span>Draft next week's plan automatically on Friday after work</span></label>

      {/* 6.3: everything else is set once and left alone, so it's folded away. */}
      <Fold id="ps-more-plan" title="How plans fill your day" hint="room to breathe, the day limit, learning, leftovers">
        <label className="switch-row"><input type="checkbox" name="adaptive" checked={s.adaptive} onChange={(e) => set("adaptive", e.target.checked)} /> <span>Make plans lighter or fuller based on how much I finished last week</span></label>
        <label className="switch-row"><input type="checkbox" name="learn" checked={s.learn} onChange={(e) => set("learn", e.target.checked)} /> <span>Learn from my history: Deep work in my best hours, durations from how long things really take</span></label>
        <label className="switch-row"><input type="checkbox" name="moveUnfit" id="ps-move-unfit" checked={s.moveUnfit !== false} onChange={(e) => set("moveUnfit", e.target.checked)} /> <span>When I accept a plan, move what didn't fit to a day this week with room, and ask me about what has none (daily repeats, p1s, deadlines today and bills stay)</span></label>
        <label className="switch-row"><input type="checkbox" name="selfHeal" id="ps-selfheal" checked={!!s.selfHeal} onChange={(e) => set("selfHeal", e.target.checked)} /> <span>When I fall behind, spread my leftover one-off tasks over the week for me (missed repeats always wait for their next turn; one Catch up card with an undo)</span></label>
        <div className="form-grid">
          <label>Break after work <span className="unit"><input type="number" name="afterWork" min={0} max={180} step={5} value={s.afterWork} onChange={(e) => set("afterWork", num(e.target.value, 0, 180, 30))} /> min</span></label>
          <label>Gap between blocks <span className="unit"><input type="number" name="gap" min={0} max={60} step={5} value={s.gap} onChange={(e) => set("gap", num(e.target.value, 0, 60, 10))} /> min</span></label>
          <label>Keep free <span className="unit"><input type="number" name="keepFree" min={0} max={80} step={5} value={s.keepFree} onChange={(e) => set("keepFree", num(e.target.value, 0, 80, 20))} /> %</span></label>
          <label>Fill free time <span className="unit"><input type="number" name="fill" min={30} max={90} step={5} value={s.fill} onChange={(e) => set("fill", num(e.target.value, 30, 90, 60))} /> %</span></label>
          <label>A day holds at most <span className="unit"><input type="number" name="dayLimit" id="ps-day-limit" min={0} max={900} step={30} value={s.dayLimit ?? 300} onChange={(e) => set("dayLimit", num(e.target.value, 0, 900, 300))} /> min of tasks (0: no limit)</span></label>
          <label>Commit to <span className="unit"><input type="number" name="commitCount" min={1} max={6} value={s.commitCount} onChange={(e) => set("commitCount", num(e.target.value, 1, 6, 3))} /> tasks a day</span></label>
          <label>Milestone steps per day <input type="number" name="milestoneSteps" min={0} max={10} value={s.milestoneSteps} onChange={(e) => set("milestoneSteps", num(e.target.value, 0, 10, 2))} /></label>
          <label>High-willpower label <span className="unit">@<input type="text" name="deepLabel" value={s.deepLabel} onChange={(e) => set("deepLabel", e.target.value)} /></span></label>
          <label>Low-willpower label <span className="unit">@<input type="text" name="lightLabel" value={s.lightLabel} onChange={(e) => set("lightLabel", e.target.value)} /></span></label>
        </div>
      </Fold>
      <Fold id="ps-more-contexts" title="Contexts and playlists" hint="keep kinds of work together, best hours, Spotify">
        <p className="dialog-sub">Switching between kinds of work is where a day leaks, so the plan keeps the same context together (money, home, creative, body…), leaves a short seam when it changes, and puts Deep work in your best hours. Set a task's context yourself with a label like <b>@ctx-money</b>.</p>
        <label className="switch-row"><input type="checkbox" name="batch" id="ps-batch" checked={s.batch !== false} onChange={(e) => set("batch", e.target.checked)} /> <span>Keep the same context together in the plan</span></label>
        <div className="form-grid">
          <label>Contexts a day, at most <span className="unit"><input type="number" name="maxContexts" id="ps-max-contexts" min={0} max={8} value={s.maxContexts ?? 4} onChange={(e) => set("maxContexts", num(e.target.value, 0, 8, 4))} /> (0: no limit)</span></label>
          <label>Seam when the context changes <span className="unit"><input type="number" name="seam" id="ps-seam" min={0} max={30} step={5} value={s.seam ?? 10} onChange={(e) => set("seam", num(e.target.value, 0, 30, 10))} /> min</span></label>
          <label>Best hours on work days <input type="text" name="peakWeekday" id="ps-peak-weekday" placeholder="15:30-18:00" value={s.peakWeekday ?? ""} onChange={(e) => set("peakWeekday", e.target.value)} /></label>
          <label>Best hours on days off <input type="text" name="peakWeekend" id="ps-peak-weekend" placeholder="08:30-12:00" value={s.peakWeekend ?? ""} onChange={(e) => set("peakWeekend", e.target.value)} /></label>
        </div>
        <p className="dialog-sub">A playlist for each context opens when one of its blocks starts. In Spotify: Share → Copy link to playlist. Leave empty for none. Spotify opens on the playlist; press play if it doesn't start by itself.</p>
      <div className="form-grid ps-music">
        {CTX_KEYS.map((k) => (
          <label key={k}>{CONTEXTS[k].name} <span className="ps-hint">{CONTEXTS[k].hint}</span>
            <input type="url" name={`music-${k}`} data-ctx={k} placeholder="https://open.spotify.com/playlist/…" value={music[k] || ""} onChange={(e) => setMusic((m) => ({ ...m, [k]: e.target.value }))} />
          </label>
        ))}
      </div>
      {/* 5.2.1 */}
      <p className="dialog-sub">Playlists by activity win over the context's: a block whose name has one of the words (e.g. <b>walk</b>, or <b>row, lift</b>) opens that playlist instead.</p>
      <div className="ps-activity" id="ps-activity">
        {byActivity.map((r, i) => (
          <div className="ps-activity-row" key={i}>
            <input type="text" aria-label="Words in the task's name" placeholder="walk" value={r.match} onChange={(e) => setRule(i, "match", e.target.value)} />
            <input type="text" aria-label="Spotify playlist link" placeholder="https://open.spotify.com/playlist/…" value={r.link} onChange={(e) => setRule(i, "link", e.target.value)} />
            <button type="button" className="icon-btn" aria-label="Remove" title="Remove" onClick={() => setByActivity((rs) => rs.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        {byActivity.length < 20 && <button type="button" className="ghost-btn" id="ps-activity-add" onClick={() => setByActivity((rs) => [...rs, { match: "", link: "" }])}>+ Playlist for an activity</button>}
      </div>
      </Fold>
      <Fold id="ps-more-windows" title="Time windows" hint="things that belong at a time of day">
        <WindowsSettings s={s} set={(w) => set("windows", w)} />
      </Fold>
      <Fold id="ps-more-vault" title="Notes in Obsidian" hint="hobby notes and practice logs">
        <VaultSettings vault={vault} set={setVault} />
      </Fold>
      <Fold id="ps-more-extras" title="Extras" hint="a chime, Sunday letter, labels for your phone">
        <div className="switch-row chime-row">
        <label htmlFor="ps-chime">A soft note when I finish something</label>
        <select id="ps-chime" name="chime" value={s.chime || "off"} onChange={(e) => { const v = e.target.value as ScaleName; set("chime", v); previewScale(v); }}>
          <option value="off">Off</option>
          {Object.entries(SCALES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <span className="muted small">Each one climbs the scale, so a good day plays a little tune.</span>
      </div>
        <label className="switch-row"><input type="checkbox" name="sundayLetter" id="ps-letter" checked={s.sundayLetter !== false} onChange={(e) => set("sundayLetter", e.target.checked)} /> <span>On Sundays, a short letter from Claude about my week, with one suggestion</span></label>
        <label className="switch-row"><input type="checkbox" name="phoneMirror" id="ps-phone-mirror" checked={s.phoneMirror !== false} onChange={(e) => set("phoneMirror", e.target.checked)} /> <span>Show contexts and where I left off in Todoist, for my phone (as @ctx- labels and comments)</span></label>
      </Fold>

      <div className="dialog-actions">
        <button type="button" value="cancel" className="ghost-btn" onClick={() => close("planner")}>Cancel</button>
        <button type="submit" value="save" className="primary">Save</button>
      </div>
    </form>
  );
}
