import { useEffect, useMemo, useRef, useState } from "react";
import { habitStreak } from "../domain/progress";
import { parseDue, sameDay, minOfDay, ymd } from "../lib/dates";
import { plain } from "../lib/text";
import type { Config, Project, Task } from "../lib/types";
import type { Slot } from "../domain/nudges";
import { blockMinutes, dueKey, lockFor } from "../lib/tasks";
import { blockOf, withGate, withUnlock } from "../domain/actuals";
import { plannerCfg } from "../domain/planner";
import { CONTEXTS, contextOf, firstLink, musicFor } from "../domain/contexts";
import { resumeOf } from "../domain/resume";
import { noteFor, obsidianLink } from "../domain/vault";
import { captureToVault, nextTry } from "../data/vault";
import { startCard } from "../domain/arete";
import { areteNow } from "../data/arete";
import { answerBlock } from "../data/actuals";
import { skipToWeekend } from "../data/routineMoves";
import { completeTask, reconcileSoon, scheduleTask, updateConfigFresh } from "../data/actions";
import { fetchAll, sync, uuid } from "../lib/api";
import { pendingCount } from "../data/pending";
import { AWAY_DAYS, PILE, daysAway, freshStart, overdueNow } from "../data/habits";
import { proposePlan } from "../data/planActions";
import { inboxOf, qk, queryClient, useCompleted } from "../data/queries";
import { useData } from "../data/useData";
import { toast, useUi } from "../state/ui";
import type { CheerKind } from "../state/ui";
import { useInRoutine, useStepDone } from "./routineStep";
import { FOCUS_MIN, finishNow } from "./NowCard";
import { Icon } from "./Icon";

// ---------- never-miss-twice streak ----------
export function StreakChip() {
  const { config, connected } = useData();
  const completedQ = useCompleted(connected);
  const s = habitStreak(config, completedQ.data || []);
  if (!config || (!s.days && !s.todayDone)) return null;
  const title = s.atRisk
    ? `You missed yesterday. One small thing today (a tiny version counts) keeps your ${s.days}-day streak. Two misses in a row ends it.`
    : s.todayDone ? `Today counts. ${s.days} day${s.days === 1 ? "" : "s"} in a row (one missed day is allowed, never two).`
    : `${s.days} day${s.days === 1 ? "" : "s"}. Do one committed thing or close the day to keep it going.`;
  return (
    <span id="streak-chip" className={`streak-chip ${s.atRisk ? "risk" : s.todayDone ? "done" : ""}`} title={title}>
      <b>{s.days}</b>-day streak{s.atRisk ? " · keep it alive today" : s.todayDone ? <> <Icon name="check" /></> : ""}
    </span>
  );
}

// ---------- fresh start ----------
/** 6.15 The first step of the morning after days away (components/MorningDialog.tsx), not a dialog of its own. */
export function FreshBody() {
  const { config, today, cfg } = useData();
  const close = useStepDone();
  const inRoutine = useInRoutine();
  const pile = useMemo(() => overdueNow(today), [today]);
  const away = useUi((s) => s.awayDays) || daysAway(config);
  const repeats = pile.filter((t) => t.due?.is_recurring).length;
  const [busy, setBusy] = useState(false);
  const go = async (mode: "spread" | "someday") => {
    setBusy(true);
    try { await freshStart(pile, mode); } finally { setBusy(false); }
    close("fresh");
    if (cfg.morningCommit && !inRoutine) setTimeout(() => { proposePlan().then(() => useUi.getState().openDialog("morning")); }, 1200);
  };
  return (
    <div className="fresh-form">
      <h2>Welcome back.</h2>
      <p className="dialog-sub">
        {away > 1 ? `It's been ${away} days. ` : ""}{pile.length} task{pile.length === 1 ? "" : "s"} piled up while you were away. That's normal, and you don't have to dig through it.
        Start fresh: nothing gets deleted, it just stops shouting at you.
      </p>
      <ul className="fresh-list">{pile.slice(0, 6).map((t) => <li key={t.id}>{plain(t.content)}</li>)}{pile.length > 6 && <li className="more">and {pile.length - 6} more</li>}</ul>
      <div className="fresh-actions">
        <button type="button" id="fresh-spread" className="primary" disabled={busy} onClick={() => go("spread")}>Spread them over the next week</button>
        <button type="button" id="fresh-someday" className="ghost-btn" disabled={busy} onClick={() => go("someday")}>Park them all in Someday</button>
        <button type="button" id="fresh-look" className="ghost-btn" disabled={busy} onClick={() => { close("fresh"); useUi.getState().openDialog("triage"); }}>Let me look through them</button>
      </div>
      {repeats > 0 && <p className="fresh-note">Missed repeating tasks ({repeats}) count as missed and wait for their next turn either way (a monthly one comes back on today).</p>}
    </div>
  );
}

/** Opens the fresh start when you come back after 2+ days away to a pile of overdue tasks. Returns true if it did. */
export function shouldFreshStart(config: { lastOpen?: string } | undefined, today: Task[]) {
  return daysAway(config as never) >= AWAY_DAYS && overdueNow(today).length >= PILE;
}

// ---------- notifications when a block starts ----------
const isDesktop = () => /Electron/i.test(navigator.userAgent);

/** When a planned block starts and you're elsewhere, a notification; clicking it opens the Now pop-out (desktop) or Praxis. */
export function useBlockNotifications() {
  const { today } = useData();
  const sent = useRef(new Set<string>());
  useEffect(() => {
    if (isDesktop()) return; // the desktop app shows its own reminders, on top of full-screen apps too
    const tick = () => {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      const now = new Date(), m = minOfDay(now);
      for (const t of today) {
        const d = parseDue(t.due);
        if (!d?.hasTime || !sameDay(d.d, now)) continue;
        const start = minOfDay(d.d), key = `${t.id}@${ymd(now)}@${start}`;
        if (m < start || m > start + 2 || sent.current.has(key)) continue;
        sent.current.add(key);
        if (document.hasFocus()) continue; // you're looking at Praxis already
        const n = new Notification(`Now: ${plain(t.content)}`, { body: isDesktop() ? "Click to start, or open it on top of your other windows." : "Click to open Praxis.", tag: key });
        n.onclick = () => { if (isDesktop()) window.open(`${location.origin}/?mini=1`, "praxis-now"); else window.focus(); n.close(); };
      }
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [today]);
}

/** Ctrl+Alt+D (⌥⇧⌘D on a Mac) from anywhere (desktop app): mark the Now task done. */
export function useDoneHotkey() {
  const { cfg } = useData();
  useEffect(() => {
    const onDone = () => {
      const ui = useUi.getState();
      if (ui.view !== "day") ui.setView("day");
      setTimeout(() => {
        const id = useUi.getState().nowTaskId;
        const task = id && (window.__praxisToday?.() || []).find((t) => t.id === id);
        if (!task) { ui.showToast("Nothing in Now to mark done."); return; }
        finishNow(task, cfg, null, 0);
        try { if (!document.hasFocus() && Notification.permission === "granted") new Notification("Done", { body: plain(task.content) }); } catch { /* ignore */ }
      }, 300);
    };
    window.addEventListener("praxis:now-done", onDone);
    return () => window.removeEventListener("praxis:now-done", onDone);
  }, [cfg]);
}

// ---------- celebration ----------
export function Celebration() {
  const cheer = useUi((s) => s.cheer);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [msg, setMsg] = useState("");
  const [kind, setKind] = useState<CheerKind>("confetti");
  useEffect(() => {
    if (!cheer.n) return;
    const k = cheer.kind || "confetti";
    setMsg(cheer.msg); setKind(k);
    const hide = setTimeout(() => setMsg(""), k === "aurora" ? 6500 : 4200);
    const c = canvas.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!c || reduced) return () => clearTimeout(hide);
    const ctx = c.getContext("2d")!;
    c.width = innerWidth; c.height = innerHeight;
    let raf = 0; const t0 = performance.now();
    let frame: (t: number) => void;
    if (k === "meteor") {
      // One bright streak from the upper right, down and to the left, with a soft tail and a few sparks.
      const W = c.width, H = c.height, x0 = W * 0.86, y0 = H * 0.06, x1 = W * 0.2, y1 = H * 0.42, dur = 1300;
      // White on a night page; warm gold on a light one, so it shows either way.
      const dark = document.documentElement.dataset.theme === "dark";
      const [cr, cg, cb] = dark ? [255, 246, 226] : [222, 150, 40];
      const sparks: { x: number; y: number; vx: number; vy: number; t: number }[] = [];
      frame = (t) => {
        const u = (t - t0) / dur;
        ctx.clearRect(0, 0, W, H);
        const head = Math.min(1, u), fade = u > 1 ? Math.max(0, 1 - (u - 1) / 0.5) : 1;
        const hx = x0 + (x1 - x0) * head, hy = y0 + (y1 - y0) * head;
        const tail = 0.32, tx = x0 + (x1 - x0) * Math.max(0, head - tail), ty = y0 + (y1 - y0) * Math.max(0, head - tail);
        const g = ctx.createLinearGradient(tx, ty, hx, hy);
        g.addColorStop(0, `rgba(${cr},${cg},${cb},0)`); g.addColorStop(1, `rgba(${cr},${cg},${cb},${0.95 * fade})`);
        ctx.strokeStyle = g; ctx.lineWidth = dark ? 3 : 4; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
        const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, 26);
        glow.addColorStop(0, `rgba(${cr},${cg},${cb},${0.9 * fade})`); glow.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(hx, hy, 26, 0, Math.PI * 2); ctx.fill();
        if (u < 1 && Math.random() < 0.6) sparks.push({ x: hx, y: hy, vx: (Math.random() - 0.3) * 1.5, vy: Math.random() * 1.2, t });
        for (const p of sparks) {
          const a = 1 - (t - p.t) / 700; if (a <= 0) continue;
          p.x += p.vx; p.y += p.vy; ctx.fillStyle = `rgba(${cr},${cg},${cb},${a * 0.8 * fade})`; ctx.fillRect(p.x, p.y, 2, 2);
        }
        if (u < 1.5) raf = requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
      };
    } else if (k === "sunrise" || k === "sunset") {
      // The morning commit ends in a sunrise, the shutdown in a sunset: a warm glow (or a dusk with stars) over the whole window.
      const W = c.width, H = c.height, dur = 2400, up = k === "sunrise";
      const stars = up ? [] : Array.from({ length: 60 }, () => ({ x: Math.random() * W, y: Math.random() * H * 0.6, r: .6 + Math.random() * 1.2, p: Math.random() * 6 }));
      frame = (t) => {
        const u = Math.min(1, (t - t0) / dur), env = Math.sin(Math.PI * u);
        ctx.clearRect(0, 0, W, H);
        const sunY = up ? H * (1.08 - 0.32 * u) : H * (0.78 + 0.32 * u), sunX = W * 0.5;
        const g = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, Math.max(W, H) * 0.75);
        if (up) { g.addColorStop(0, `rgba(255,214,150,${0.55 * env})`); g.addColorStop(0.35, `rgba(255,170,120,${0.22 * env})`); g.addColorStop(1, "rgba(255,170,120,0)"); }
        else { g.addColorStop(0, `rgba(255,150,90,${0.4 * env})`); g.addColorStop(0.3, `rgba(150,80,130,${0.22 * env})`); g.addColorStop(1, `rgba(30,30,80,${0.28 * env})`); }
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = `rgba(255,${up ? 228 : 190},${up ? 170 : 120},${0.85 * env})`;
        ctx.beginPath(); ctx.arc(sunX, sunY, Math.min(W, H) * 0.06, 0, Math.PI * 2); ctx.fill();
        for (const s of stars) { ctx.fillStyle = `rgba(255,255,255,${Math.max(0, env * (0.4 + 0.6 * Math.sin(s.p + u * 8)) * Math.min(1, u * 2))})`; ctx.fillRect(s.x, s.y, s.r, s.r); }
        if (u < 1) raf = requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
      };
    } else if (k === "aurora") {
      // Curtains of green and violet light along the top of the window, breathing for a few seconds.
      const W = c.width, H = c.height, dur = 6000;
      const bands = Array.from({ length: 5 }, (_, i) => ({ y: H * (0.08 + i * 0.035), amp: 18 + i * 6, f: 0.004 + i * 0.0013, ph: Math.random() * 6, hue: i % 2 ? [150, 110, 240] : [90, 235, 165] }));
      frame = (t) => {
        const u = (t - t0) / dur, env = Math.sin(Math.PI * Math.min(1, u)) ** 0.8;
        ctx.clearRect(0, 0, W, H);
        ctx.globalCompositeOperation = "lighter";
        for (const b of bands) {
          for (let x = 0; x < W; x += 6) {
            const y = b.y + Math.sin(x * b.f + b.ph + u * 3) * b.amp + Math.sin(x * b.f * 2.7 - u * 2) * b.amp * 0.4;
            const flick = 0.55 + 0.45 * Math.sin(x * 0.05 + u * 9 + b.ph);
            const g = ctx.createLinearGradient(x, y - 90, x, y + 14);
            g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(${b.hue[0]},${b.hue[1]},${b.hue[2]},${0.11 * env * flick})`);
            ctx.fillStyle = g; ctx.fillRect(x, y - 90, 6, 104);
          }
        }
        ctx.globalCompositeOperation = "source-over";
        if (u < 1) raf = requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
      };
    } else {
      const colors = ["#c8553d", "#d4a017", "#2f8f5b", "#3b78d8", "#a855f7"];
      const bits = Array.from({ length: 140 }, () => ({
        x: innerWidth / 2 + (Math.random() - 0.5) * 200, y: innerHeight * 0.35, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 4,
        r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3, w: 6 + Math.random() * 6, h: 3 + Math.random() * 4, c: colors[Math.floor(Math.random() * colors.length)],
      }));
      frame = (t) => {
        ctx.clearRect(0, 0, c.width, c.height);
        const life = (t - t0) / 1800;
        for (const b of bits) {
          b.vy += 0.35; b.x += b.vx; b.y += b.vy; b.r += b.vr; b.vx *= 0.99;
          ctx.save(); ctx.globalAlpha = Math.max(0, 1 - life); ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.fillStyle = b.c; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
        }
        if (life < 1) raf = requestAnimationFrame(frame); else ctx.clearRect(0, 0, c.width, c.height);
      };
    }
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); clearTimeout(hide); };
  }, [cheer.n]); // eslint-disable-line
  return <>
    <canvas ref={canvas} className="confetti" aria-hidden="true" data-kind={kind} />
    {msg && <div className={`cheer cheer-${kind}`} id="cheer" role="status" data-kind={kind}>{msg}</div>}
  </>;
}

declare global { interface Window { __praxisToday?: () => Task[]; __praxisSchedule?: () => Slot[]; __praxisCapture?: (text: string) => Promise<{ ok: boolean; queued?: boolean; title?: string; error?: string }>; __praxisNote?: (text: string) => Promise<{ ok: boolean; title?: string; error?: string }> } }

// ---------- the desktop app's reminders ----------
/** Lets the desktop app read today's timed blocks and act on its reminder buttons (Done, Start, +5 min). */
export function useDesktopBridge() {
  useEffect(() => {
    if (!isDesktop()) return;
    const todayTasks = () => window.__praxisToday?.() || [];
    window.__praxisSchedule = () => {
      const now = new Date();
      const config = queryClient.getQueryData<Config>(qk.config);
      const projects = new Map((queryClient.getQueryData<Project[]>(qk.projects) || []).map((p) => [p.id, p.name]));
      return todayTasks().flatMap((t) => {
        const d = parseDue(t.due);
        if (!d?.hasTime || !sameDay(d.d, now)) return [];
        const start = d.d.getTime();
        // What the start card shows and opens.
        // No link in the task? A hobby block opens its note in your Obsidian vault.
        const vnote = noteFor(t, config?.vault, projects.get(t.project_id) || "");
        const vlink = vnote && config?.vault ? obsidianLink(config.vault, vnote) : null;
        const ctx = contextOf(t, projects.get(t.project_id) || ""), link = firstLink(t) || vlink, music = musicFor(t, ctx, config);
        const host = link === vlink && vnote ? `your ${vnote.split("/").pop()!.replace(/\.md$/i, "")} note` : link ? new URL(link).hostname.replace(/^www\./, "") : "";
        const tiny = config?.tiny?.[t.id] || (host ? `Open ${host} and find where to start` : ""), note = resumeOf(config, t.id);
        const tryItem = nextTry(t);   // The next thing to try, from this hobby's notes
        const arete = startCard(t, areteNow(), now);   // An Arete habit's block shows its session and minimum
        return [{
          id: t.id, title: plain(t.content), start, end: start + blockMinutes(t) * 60_000,
          ...(lockFor(t, plannerCfg(config)) ? { deep: true } : {}),
          ctx: CONTEXTS[ctx].name, ...(tiny ? { tiny } : {}), ...(note ? { note } : {}), ...(link ? { link } : {}), ...(music ? { music } : {}),
          ...(tryItem ? { tryItem: plain(tryItem.text) } : {}),
          ...(arete ? { arete } : {}),
        }];
      });
    };
    // The capture hotkey sends the clipboard here; it becomes a task in your Inbox (kept for later if Todoist is down).
    window.__praxisCapture = async (text: string) => {
      const lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return { ok: false, error: "Nothing to capture: copy some text first." };
      let title = lines[0], desc = lines.slice(1).join("\n");
      if (title.length > 300) { desc = `…${title.slice(290)}${desc ? `\n${desc}` : ""}`; title = `${title.slice(0, 290)}…`; }
      const inbox = inboxOf(queryClient.getQueryData<Project[]>(qk.projects));
      if (!inbox) return { ok: false, error: "Couldn't find your Inbox in Todoist." };
      const before = pendingCount();
      try {
        const failed = await sync([{ type: "item_add", uuid: uuid(), args: { content: title, description: desc.slice(0, 15000), project_id: inbox.id } }]);
        if (failed.length) return { ok: false, error: "Todoist didn't accept it." };
        reconcileSoon(1500);
        return { ok: true, queued: pendingCount() > before, title };
      } catch (e) { return { ok: false, error: (e as Error).message }; }
    };
    // The notes hotkey sends the clipboard here; it becomes a note in your Obsidian vault's Inbox.
    window.__praxisNote = async (text: string) => {
      if (!queryClient.getQueryData<Config>(qk.config)?.vault?.path) return { ok: false, error: "Set your Obsidian vault first: Settings → Planner → Notes in Obsidian." };
      try { const note = await captureToVault(String(text || "")); return { ok: true, title: note.replace(/^Inbox\//, "").replace(/\.md$/i, "") }; }
      catch (e) { return { ok: false, error: (e as Error).message }; }
    };
    const find = (e: Event) => todayTasks().find((t) => t.id === (e as CustomEvent<string>).detail);
    // A reminder's button names a task that today's list may not hold right now (it was just refreshed, or the
    // task came in after the list was read): ask Todoist for it instead of quietly doing nothing.
    const findOrFetch = async (e: Event): Promise<Task | null> => {
      const id = (e as CustomEvent<string>).detail;
      if (!id) return null;
      const hit = find(e);
      if (hit) return hit;
      try { return (await fetchAll<Task>(`/tasks?ids=${encodeURIComponent(id)}`)).find((t) => t.id === id && !t.checked) || null; } catch { return null; }
    };
    // When Praxis is out of sight a failure toast goes unseen, so a reminder's button that didn't work says so on screen.
    const tell = (title: string, body: string) => {
      toast(`${title} ${body}`);
      try { if (document.hidden && "Notification" in window) new Notification(title, { body, silent: true }); } catch { /* fine */ }
    };
    const notDone = (t: Task | null) => tell("Couldn't tick that off.", t ? `“${plain(t.content).slice(0, 60)}” is still open. Check it off in Praxis or Todoist.` : "Praxis couldn't find the task. Check it off in Praxis or Todoist.");
    // Done on the focus timer's reminder also ends the session (and keeps its length as a sample), like Done in
    // Praxis. It used to leave the timer set, so the same reminder came back after a restart.
    const onDone = async (e: Event) => {
      const t = await findOrFetch(e);
      if (!t) return notDone(null);
      const c = queryClient.getQueryData<Config>(qk.config), f = c?.focus;
      const ok = f && f.taskId === t.id
        ? await finishNow(t, plannerCfg(c), f, (Date.now() - Date.parse(f.startedAt)) / 1000)
        : await completeTask(t);
      if (!ok) notDone(t);
    };
    // The "block ended" reminder's buttons. Done counts the planned length; Partly opens the check-in in Praxis.
    const ended = async (e: Event) => { const t = await findOrFetch(e); return t ? blockOf(t) : null; };
    const onBlockDone = async (e: Event) => {
      const b = await ended(e);
      if (!b) return notDone(null);
      const r = await answerBlock(b, "done", b.min, plannerCfg(queryClient.getQueryData(qk.config))).catch((err: { completed?: boolean }) => ({ completed: err?.completed ?? false }));
      if (!r.completed) notDone(b.task);
    };
    const onBlockSkip = async (e: Event) => { const b = await ended(e); if (b) answerBlock(b, "skipped", undefined).catch(() => undefined); };
    const onCheckIn = () => useUi.getState().setView("day");
    const onStart = (e: Event) => {
      const t = find(e);
      if (!t) return;
      useUi.getState().setNowTask(t.id);
      updateConfigFresh((c) => ({ ...c, focus: { taskId: t.id, content: t.content, startedAt: new Date().toISOString(), minutes: FOCUS_MIN, lock: lockFor(t, plannerCfg(c)), due: dueKey(t) } }));
    };
    // The block gate. Start runs a locked focus timer for the rest of the block; Move gives it a new time today;
    // Skip notes the reason (the check-in won't ask about it again). Every choice goes in the day's record.
    const gateOf = (e: Event) => { try { return JSON.parse((e as CustomEvent<string>).detail || "{}") as { taskId?: string; end?: number; at?: number; reason?: string; free?: boolean }; } catch { return {}; } };
    const today = () => ymd(new Date());
    const onGateStart = (e: Event) => {
      const g = gateOf(e), t = todayTasks().find((x) => x.id === g.taskId);
      if (!t) return;
      useUi.getState().setNowTask(t.id);
      const minutes = Math.max(5, Math.ceil(((g.end || Date.now() + blockMinutes(t) * 60_000) - Date.now()) / 60_000));
      // Only deep work locks, and "Needs the browser" on the gate starts even a deep block without the lock.
      updateConfigFresh((c) => withGate({ ...c, focus: { taskId: t.id, content: t.content, startedAt: new Date().toISOString(), minutes, lock: !g.free && lockFor(t, plannerCfg(c)), due: dueKey(t) } }, today(), t.id, "start"));
    };
    const onGateMove = (e: Event) => {
      const g = gateOf(e), t = todayTasks().find((x) => x.id === g.taskId);
      if (!t || !g.at) return;
      scheduleTask(t, g.at, blockMinutes(t));
      updateConfigFresh((c) => withGate(c, today(), t.id, "move"));
    };
    const onGateSkip = (e: Event) => {
      const g = gateOf(e), t = todayTasks().find((x) => x.id === g.taskId);
      if (!t) return;
      updateConfigFresh((c) => withGate(c, today(), t.id, "skip"));
      answerBlock(blockOf(t), "skipped", undefined, undefined, false, g.reason).catch(() => undefined);
      skipToWeekend(t).catch(() => undefined);   // A skipped routine moves to the weekend
    };
    const onUnlock = (e: Event) => {
      const g = gateOf(e) as { taskId?: string; what?: string };
      updateConfigFresh((c) => withUnlock(c, today(), g.taskId || c.focus?.taskId || "", g.what || ""));
    };
    const onMore = () => updateConfigFresh((c) => (c.focus ? { ...c, focus: { ...c.focus, minutes: Math.ceil((Date.now() - Date.parse(c.focus.startedAt)) / 60_000) + 5 } } : c));
    const onStop = () => updateConfigFresh((c) => ({ ...c, focus: null }));
    window.addEventListener("praxis:complete", onDone);
    window.addEventListener("praxis:block-done", onBlockDone);
    window.addEventListener("praxis:block-skip", onBlockSkip);
    window.addEventListener("praxis:check-in", onCheckIn);
    window.addEventListener("praxis:start-focus", onStart);
    window.addEventListener("praxis:gate-start", onGateStart);
    window.addEventListener("praxis:gate-move", onGateMove);
    window.addEventListener("praxis:gate-skip", onGateSkip);
    window.addEventListener("praxis:lock-unlock", onUnlock);
    window.addEventListener("praxis:focus-more", onMore);
    window.addEventListener("praxis:focus-stop", onStop);
    return () => {
      window.removeEventListener("praxis:complete", onDone);
      window.removeEventListener("praxis:block-done", onBlockDone);
      window.removeEventListener("praxis:block-skip", onBlockSkip);
      window.removeEventListener("praxis:check-in", onCheckIn);
      window.removeEventListener("praxis:start-focus", onStart);
      window.removeEventListener("praxis:gate-start", onGateStart);
      window.removeEventListener("praxis:gate-move", onGateMove);
      window.removeEventListener("praxis:gate-skip", onGateSkip);
      window.removeEventListener("praxis:lock-unlock", onUnlock);
      window.removeEventListener("praxis:focus-more", onMore);
      window.removeEventListener("praxis:focus-stop", onStop);
    };
  }, []);
}
