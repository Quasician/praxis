// 4.7 The full-screen cards: the gate when a block starts, and the lock when you open something you locked.
// The desktop app opens them in their own windows over every screen; the buttons go back to it through the local server.
import { useEffect, useState } from "react";
import { clockText } from "../domain/nudges";
import { moveChoices, UNLOCK_PHRASE, UNLOCK_WAIT_S } from "../domain/focuslock";
import { api } from "../lib/api";
import { plain } from "../lib/text";
import type { AreteCard } from "../domain/arete";
import { skyAt } from "./useAppearance";

const parse = <T,>(k: string): T => { try { return JSON.parse(new URLSearchParams(location.search).get(k) || "{}") as T; } catch { return {} as T; } };
const minText = (m: number) => { const d = new Date(); d.setHours(Math.floor(m / 60), m % 60, 0, 0); return clockText(+d); };
const span = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`; };

function useDoc() {
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    document.documentElement.dataset.theme = q.get("theme") === "light" ? "light" : "dark";
    document.documentElement.dataset.sky = skyAt(new Date());
    document.documentElement.classList.add("gate-doc");
  }, []);
}

function useClock(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

interface GateJob { key: string; taskId: string; title: string; start: number; end: number; main?: boolean; deep?: boolean; ctx?: string; tiny?: string; note?: string; tryItem?: string; opens?: string; notes?: boolean; music?: boolean; arete?: AreteCard }

export function GateCard() {
  useDoc();
  const g = parse<GateJob>("gate");
  const now = useClock();
  const [step, setStep] = useState<"ask" | "move" | "skip">("ask");
  const [why, setWhy] = useState("");
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");
  // 5.1.8: "Needs the browser": start this deep block without the lock. 5.2: ticked already when the block opens a link.
  const [free, setFree] = useState(!!g.opens && !g.notes);   // 5.10: a note in Obsidian doesn't need the browser
  const [open, setOpen] = useState(true);    // 5.2: open the block's link and playlist on Start
  const send = (action: string, body: Record<string, unknown> = {}) => {
    setSent(true);
    api("/api/desktop/gate", { method: "POST", body: { action, ...body } }).catch((e) => { setSent(false); setErr(`Couldn't reach Praxis: ${(e as Error).message}`); });
  };
  const left = g.end - now;
  const a = g.arete;
  const synced = a?.syncs ? ` When ${a.syncs} syncs, the workout answers this block's check-in.` : "";

  if (!g.main) {
    return (
      <main className="gate gate-side" id="gate" data-side="1">
        <div className="gate-side-text"><strong>{plain(g.title || "Your block")}</strong> is starting. Answer on your main screen.</div>
      </main>
    );
  }
  return (
    <main className="gate" id="gate">
      <div className="gate-card">
        <div className="gate-kicker">Your block is starting · {clockText(g.start)}–{clockText(g.end)}{g.ctx ? ` · ${g.ctx}` : ""}</div>
        <h1 className="gate-title" id="gate-title">{plain(g.title || "Your block")}</h1>
        {/* 5.4: an Arete habit: where it stands, as chips. */}
        {a && a.chips.length > 0 && <div className="gate-chips" id="gate-chips">{a.chips.map((c) => <span key={c} className="gate-chip">{c}</span>)}</div>}
        {/* 5.2: land first: where you left off, then the tiny first step. 5.4: for an Arete habit, today's session and its minimum. */}
        {(g.note || g.tiny || g.tryItem || a) && (
          <div className={`gate-onramp${a?.today?.rows ? " wide" : ""}`} id="gate-onramp">
            {g.note && <p className="gate-resume" id="gate-resume"><span>Where you left off</span>{plain(g.note)}</p>}
            {/* 5.11: the next thing to try, from this hobby's notes. */}
            {g.tryItem && <p className="gate-resume" id="gate-try"><span>To try, from your notes</span>{plain(g.tryItem)}</p>}
            {a?.today && (
              <div className="gate-today" id="gate-today">
                <span>{a.today.label}</span>
                {a.today.head && <b>{a.today.head}</b>}
                {a.today.sub && <small>{a.today.sub}</small>}
                {a.today.rows && (
                  <table className="gate-targets">
                    <thead><tr><th scope="col">Exercise</th><th scope="col">Target</th><th scope="col">Last time</th></tr></thead>
                    <tbody>{a.today.rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td>{r.target}</td><td>{r.last || "–"}</td></tr>)}</tbody>
                  </table>
                )}
                {a.today.more ? <small>and {a.today.more} more in the routine</small> : null}
              </div>
            )}
            {a ? <p className="gate-tiny" id="gate-minimum"><span>Minimum, still counts</span>{a.minimum}</p>
              : g.tiny && <p className="gate-tiny" id="gate-tiny"><span>First 2 minutes</span>{plain(g.tiny)}</p>}
          </div>
        )}
        {step === "ask" && (
          <>
            <p className="gate-sub">Start it now, give it a new time, or skip it. Nothing else until you choose.</p>
            <div className="gate-row">
              <button type="button" className="primary gate-big" id="gate-start" disabled={sent} onClick={() => send("start", { free, open, music: open })}>Start · {span(left)} left</button>
              <button type="button" className="ghost-btn gate-big" id="gate-move" disabled={sent} onClick={() => setStep("move")}>Move it</button>
              <button type="button" className="ghost-btn gate-big" id="gate-skip" disabled={sent} onClick={() => setStep("skip")}>Skip it</button>
            </div>
            {(g.opens || g.music) && (
              <label className="gate-free" id="gate-open-label">
                <input type="checkbox" id="gate-open" checked={open} disabled={sent} onChange={(e) => setOpen(e.target.checked)} />
                Open {[g.opens, g.music && "your playlist"].filter(Boolean).join(" and ")} when I start
              </label>
            )}
            {g.deep ? (
              <>
                <label className="gate-free" id="gate-free-label">
                  <input type="checkbox" id="gate-free" checked={free} disabled={sent} onChange={(e) => setFree(e.target.checked)} />
                  Needs the browser: don't lock anything for this block
                </label>
                <p className="gate-note" id="gate-note">{free
                  ? "Starting runs a focus timer to the end of the block. Nothing gets locked."
                  : "Starting runs a focus timer to the end of the block, with your locked apps and sites out of reach."}{synced}</p>
              </>
            ) : (
              <p className="gate-note" id="gate-note">Starting runs a focus timer to the end of the block. It's not deep work, so nothing gets locked.{synced}</p>
            )}
          </>
        )}
        {step === "move" && (
          <>
            <p className="gate-sub">When will you do it?</p>
            <div className="gate-row">
              {moveChoices(new Date(now)).map((m) => (
                <button type="button" key={m} className="ghost-btn gate-big" data-at={m} disabled={sent} onClick={() => send("move", { at: m })}>{minText(m)}</button>
              ))}
              <button type="button" className="link-btn" id="gate-back" onClick={() => setStep("ask")}>Back</button>
            </div>
          </>
        )}
        {step === "skip" && (
          <form className="gate-skip" onSubmit={(e) => { e.preventDefault(); if (why.trim().length >= 3) send("skip", { reason: why.trim() }); }}>
            <p className="gate-sub">Why are you skipping it? It goes in your record, so next week's plan can learn from it.</p>
            <input autoFocus id="gate-why" className="gate-input" value={why} maxLength={300} placeholder="e.g. a call ran over; too tired for deep work" onChange={(e) => setWhy(e.target.value)} />
            <div className="gate-row">
              <button type="submit" className="primary gate-big" id="gate-skip-go" disabled={sent || why.trim().length < 3}>Skip it</button>
              <button type="button" className="link-btn" onClick={() => setStep("ask")}>Back</button>
            </div>
          </form>
        )}
        {err && <p className="gate-err" role="alert">{err}</p>}
      </div>
    </main>
  );
}

interface LockJob { what: string; title: string; until: number }

export function LockCard() {
  useDoc();
  const l = parse<LockJob>("lock");
  const now = useClock();
  const [asked, setAsked] = useState<number | null>(null);   // when you asked to unlock early
  const [typed, setTyped] = useState("");
  const send = (action: string) => api("/api/desktop/lock", { method: "POST", body: { action } }).catch(() => undefined);
  const wait = asked ? Math.max(0, UNLOCK_WAIT_S - Math.floor((now - asked) / 1000)) : UNLOCK_WAIT_S;
  const ok = typed.trim().toLowerCase().replace(/[’']/g, "'") === UNLOCK_PHRASE.toLowerCase();
  return (
    <main className="gate lock" id="lock">
      <div className="gate-card">
        <div className="gate-kicker">{l.what || "That"} is locked until {clockText(l.until)} · {span(l.until - now)} left</div>
        <h1 className="gate-title">You're on: {plain(l.title || "your block")}</h1>
        {!asked ? (
          <>
            <p className="gate-sub">It's minimised for now. Everything you didn't lock still works.</p>
            <div className="gate-row">
              <button type="button" className="primary gate-big" id="lock-back" onClick={() => send("back")}>Back to work</button>
              <button type="button" className="link-btn" id="lock-ask" onClick={() => setAsked(Date.now())}>Unlock early…</button>
            </div>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (!wait && ok) send("unlock"); }}>
            <p className="gate-sub">{wait ? `Wait ${wait} s, then type “${UNLOCK_PHRASE}”. It goes in your record.` : `Type “${UNLOCK_PHRASE}” to unlock until the timer ends. It goes in your record.`}</p>
            <input id="lock-phrase" className="gate-input" value={typed} disabled={wait > 0} placeholder={UNLOCK_PHRASE} onChange={(e) => setTyped(e.target.value)} autoFocus />
            <div className="gate-row">
              <button type="submit" className="ghost-btn gate-big" id="lock-unlock" disabled={wait > 0 || !ok}>Unlock</button>
              <button type="button" className="primary gate-big" onClick={() => send("back")}>Back to work</button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
