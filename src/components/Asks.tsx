// 5.0 One thing asking at a time: the spot at the top of Today where check-ins, the leftovers note and what's new take
// turns (see domain/asks.ts). Nothing shows while a ritual is open.
import { pickAsk, type AskKind } from "../domain/asks";
import { RITUALS, useUi } from "../state/ui";
import { updateConfig } from "../data/actions";
import { useData } from "../data/useData";
import { NEWS, newer, newsSince } from "../data/news";
import { VERSION } from "../lib/version";
import { CheckInCard, useAsking, useEndedBlocks } from "./CheckIn";
import { HealNoteCard, healNoteDue } from "./HealNote";
import { overload } from "../domain/load";
import { dayLabel } from "../domain/week";
import { fmtDuration, parseDue, ymd } from "../lib/dates";
import { plain } from "../lib/text";
import { blockMinutes } from "../lib/tasks";
import { useActive } from "../data/queries";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DayRecord, Task } from "../lib/types";
import { autoSpread, decideLeftovers, nextWeekFor, seeSpread, undoSpread } from "../data/spread";
import { StaleCard, useStale } from "./Stale";
import { makeUp, seeSlides, slideKey, slideMissed, slideText, undoSlide } from "../data/slides";

export function AskSlot() {
  const { config, today, cfg } = useData();
  const day = ymd(new Date());
  const rec = config?.history?.[day];
  const over = !config || rec?.overload ? null : overload(today, cfg.dayLimit ?? 300);
  useAutoSpread(over);
  useAutoSlide();
  const stale = useStale();
  const ended = useEndedBlocks();
  const asking = useAsking((s) => Object.keys(s.asking).length);
  const ritualOpen = useUi((s) => RITUALS.some((r) => s.dialogs[r]));
  const due: Partial<Record<AskKind, boolean>> = {
    "check-in": ended.length > 0 || asking > 0,
    overload: !!(rec?.spread && !rec.spread.seen && !rec.spread.undone && rec.spread.moved.length) || pendingLeftovers(rec, today).length > 0,
    "slide-note": !!rec?.slides && !rec.slides.seen && rec.slides.moved.length > 0,
    stale: stale.length > 0,
    "heal-note": healNoteDue(config),
    "whats-new": newsSince(config?.lastSeenVersion, VERSION).length > 0,
  };
  const { now, waiting } = pickAsk(due, ritualOpen);
  if (now === "check-in") return <CheckInCard more={waiting} />;
  if (now === "overload") return <SpreadCard more={waiting} />;
  if (now === "slide-note") return <SlideCard more={waiting} />;
  if (now === "stale") return <StaleCard more={waiting} />;
  if (now === "heal-note") return <HealNoteCard />;
  if (now === "whats-new") return <WhatsNewCard />;
  return null;
}

/**
 * 5.9 The day was over its limit, so Praxis spread it out by itself (data/spread.ts): this says what moved, with a way
 * back. And what had no room anywhere this week asks you, one line each: take it today, or next week.
 */
function SpreadCard({ more }: { more: number }) {
  const { config, cfg, connected, events, today } = useData();
  const active = useActive(connected);
  const [busy, setBusy] = useState(false);
  const r = config?.history?.[ymd(new Date())];
  const note = r?.spread && !r.spread.seen && !r.spread.undone && r.spread.moved.length ? r.spread : null;
  const left = pendingLeftovers(r, today);
  const all = active.data || [];
  const where = useMemo(() => nextWeekFor(left, all, events), [left.map((t) => t.id).join(), all, events]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } finally { setBusy(false); } };
  return (
    <div className="overload" id="overload" role="status">
      {note && <>
        <div className="ol-q">Today was over your {fmtDuration(cfg.dayLimit ?? 300)}, so Praxis spread it out.</div>
        <ul className="ol-list" id="ol-moved">{note.moved.slice(0, 8).map((m) => <li key={m.id}>{plain(m.content)} <span className="ol-to">→ {dayLabel(m.to)}</span></li>)}
          {note.moved.length > 8 && <li>and {note.moved.length - 8} more</li>}</ul>
        <div className="ol-row">
          <button type="button" className="primary" id="ol-ok" disabled={busy} onClick={() => run(seeSpread)}>OK</button>
          <button type="button" className="ghost-btn" id="ol-undo" disabled={busy} onClick={() => run(undoSpread)}>Put {note.moved.length === 1 ? "it" : "them"} back on today</button>
        </div>
      </>}
      {left.length > 0 && <>
        <div className="ol-q">{left.length === 1 ? "Praxis couldn't find room for this one" : `Praxis couldn't find room for these ${left.length}`}</div>
        <p className="ol-sub">No other day this week has room{left.some((t) => parseDue(t.due)?.hasTime) ? ", and a task with a set time stays put unless you say so" : ""}. Can you take {left.length === 1 ? "it" : "them"} today, or should {left.length === 1 ? "it" : "they"} wait for next week?</p>
        <ul className="ol-left" id="ol-left">
          {left.map((t) => (
            <li key={t.id} data-id={t.id}>
              <span className="ol-name">{plain(t.content)} <span className="muted">· {fmtDuration(blockMinutes(t))}</span></span>
              <button type="button" className="ghost-btn ol-today" disabled={busy} onClick={() => run(() => decideLeftovers([t], "today", all, events))}>Take today</button>
              <button type="button" className="ghost-btn ol-next" disabled={busy || !where.get(t.id)} onClick={() => run(() => decideLeftovers([t], "next", all, events))}>
                Next week{where.get(t.id) ? ` · ${dayLabel(where.get(t.id)!)}` : ""}</button>
            </li>
          ))}
        </ul>
        {left.length > 1 && <div className="ol-row">
          <button type="button" className="ghost-btn" id="ol-all-next" disabled={busy} onClick={() => run(() => decideLeftovers(left, "next", all, events))}>All to next week</button>
          <button type="button" className="ghost-btn" id="ol-all-today" disabled={busy} onClick={() => run(() => decideLeftovers(left, "today", all, events))}>Keep them all today</button>
        </div>}
      </>}
      {more > 0 && <span className="ci-more">{more} more thing{more === 1 ? "" : "s"} after this</span>}
    </div>
  );
}

/** Leftovers still waiting for you: on today's list and not decided yet. */
function pendingLeftovers(r: DayRecord | undefined, today: Task[]): Task[] {
  if (!r?.leftovers?.length) return [];
  const byId = new Map(today.map((t) => [t.id, t]));
  return r.leftovers.filter((id) => !r.decided?.[id]).map((id) => byId.get(id)).filter((t): t is Task => !!t);
}

/** 5.9: over the limit, spread the day by itself, once a day, once Todoist, your calendar and all open tasks have loaded. */
function useAutoSpread(over: ReturnType<typeof overload>) {
  const { connected, todayQ, eventsQ } = useData();
  const active = useActive(connected);
  const fired = useRef("");
  const ready = !!over?.move.length && todayQ.isSuccess && active.isSuccess && !eventsQ.isPending && !todayQ.isFetching;
  useEffect(() => {
    const day = ymd(new Date());
    if (!ready || !over || fired.current === day) return;
    fired.current = day;
    autoSpread(over.move, active.data || [], eventsQ.data?.events || []).catch(() => { fired.current = ""; });
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * 5.17 A missed routine took the next day of its kind (data/slides.ts): this says what moved, offers a free day to make it
 * up instead, and a way back.
 */
function SlideCard({ more }: { more: number }) {
  const { config } = useData();
  const [busy, setBusy] = useState(false);
  const note = config?.history?.[ymd(new Date())]?.slides;
  if (!note) return null;
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } finally { setBusy(false); } };
  const open = note.moved.filter((s) => !s.state);
  return (
    <div className="overload" id="slide-note" role="status">
      <div className="ol-q">{open.length ? `Missed ${open.length === 1 ? `${open[0]?.missed.name} on ${dayLabel(open[0]?.day ?? "")}` : `${open.length} routines`}. The rest of the week stays put.` : "Put back."}</div>
      <ul className="ol-list" id="slide-list">
        {note.moved.map((s) => (
          <li key={slideKey(s)} data-id={s.missed.id}>
            {s.state === "undone" ? `${s.missed.name} and ${s.next.name} are back on their days.`
              : s.state === "madeUp" ? `${s.missed.name} is on ${dayLabel(s.makeup ?? s.day)}; ${s.next.name} keeps its day.`
              : slideText(s)}
            {!s.state && s.makeup && <button type="button" className="ghost-btn slide-makeup" disabled={busy} onClick={() => run(() => makeUp(slideKey(s)))}>Make it up {dayLabel(s.makeup)} instead</button>}
          </li>
        ))}
      </ul>
      <div className="ol-row">
        <button type="button" className="primary" id="slide-ok" disabled={busy} onClick={() => run(seeSlides)}>OK</button>
        {open.length > 0 && <button type="button" className="ghost-btn" id="slide-undo" disabled={busy} onClick={() => run(() => undoSlide())}>Undo</button>}
      </div>
      {more > 0 && <span className="ci-more">{more} more thing{more === 1 ? "" : "s"} after this</span>}
    </div>
  );
}

/** 5.17: a routine left on a past day slides by itself, once all open tasks have loaded (each one once a day). */
function useAutoSlide() {
  const { connected } = useData();
  const active = useActive(connected);
  const busy = useRef(false);
  useEffect(() => {
    if (!active.isSuccess || active.isFetching || busy.current) return;
    busy.current = true;
    slideMissed(active.data || []).catch(() => undefined).finally(() => { busy.current = false; });
  }, [active.isSuccess, active.isFetching, active.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** After an update: a few lines on what changed, once. */
export function WhatsNewCard({ always = false, onClose }: { always?: boolean; onClose?: () => void } = {}) {
  const { config } = useData();
  const since = newsSince(config?.lastSeenVersion, VERSION);
  // From the menu: this version's lines even when you've seen them.
  const news = since.length || !always ? since : NEWS.filter((n) => !newer(n.v, VERSION)).slice(0, 1);
  if (!news.length) return null;
  const dismiss = () => { onClose?.(); updateConfig((c) => ({ ...c, lastSeenVersion: VERSION })).catch(() => undefined); };
  return (
    <div className="whats-new" id="whats-new" role="status">
      <div className="wn-head"><span className="wn-kicker">✦ Updated to {VERSION}</span><span className="spacer" /><button type="button" className="ghost-btn" id="wn-ok" onClick={dismiss}>Got it</button></div>
      {news.map((n) => (
        <div className="wn-version" key={n.v} data-v={n.v}>
          <strong className="wn-title">{n.title}</strong>{news.length > 1 && <span className="wn-v"> · {n.v}</span>}
          <ul className="wn-lines">{n.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}
