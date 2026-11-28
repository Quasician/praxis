// 5.0 One thing asking at a time: the spot at the top of Today where check-ins, the leftovers note and what's new take
// turns (see domain/asks.ts). Nothing shows while a ritual is open.
import { recordUse } from "../domain/usage";
import { pickAsk, type AskKind } from "../domain/asks";
import { RITUALS, useUi } from "../state/ui";
import { updateConfig } from "../data/actions";
import { useData } from "../data/useData";
import { NEWS, newer, newsSince } from "../data/news";
import { VERSION } from "../lib/version";
import { CheckInCard, useAsking, useEndedBlocks } from "./CheckIn";
import { HealNoteCard, healNoteDue } from "./HealNote";
import { overload } from "../domain/load";
import { spreadTasks } from "../domain/week";
import { addDays, fmtDuration, startOfToday, ymd } from "../lib/dates";
import { plain } from "../lib/text";
import { bulkPlace, updateConfigFresh } from "../data/actions";
import { useActive } from "../data/queries";
import { useState } from "react";
import type { Config } from "../lib/types";
import { StaleCard, useStale } from "./Stale";

export function AskSlot() {
  const { config, today, cfg } = useData();
  const day = ymd(new Date());
  const over = config?.history?.[day]?.overload ? null : overload(today, cfg.dayLimit ?? 300);
  const stale = useStale();
  const ended = useEndedBlocks();
  const asking = useAsking((s) => Object.keys(s.asking).length);
  const ritualOpen = useUi((s) => RITUALS.some((r) => s.dialogs[r]));
  const due: Partial<Record<AskKind, boolean>> = {
    "check-in": ended.length > 0 || asking > 0,
    overload: !!over && over.move.length > 0,
    stale: stale.length > 0,
    "heal-note": healNoteDue(config),
    "whats-new": newsSince(config?.lastSeenVersion, VERSION).length > 0,
  };
  const { now, waiting } = pickAsk(due, ritualOpen);
  if (now === "check-in") return <CheckInCard more={waiting} />;
  if (now === "overload" && over) return <OverloadCard over={over} more={waiting} />;
  if (now === "stale") return <StaleCard more={waiting} />;
  if (now === "heal-note") return <HealNoteCard />;
  if (now === "whats-new") return <WhatsNewCard />;
  return null;
}

const markDay = (choice: "spread" | "kept") => updateConfigFresh((c: Config) => {
  const day = ymd(new Date()), r = c.history?.[day] || { planned: [] };
  return { ...c, history: { ...c.history, [day]: { ...r, overload: choice } }, usage: recordUse(c.usage, "ask:overload", day) || c.usage };
});

/** 5.5: the day holds more than your limit: offer to spread the extras over the coming days (or keep it as it is, today). */
function OverloadCard({ over, more }: { over: NonNullable<ReturnType<typeof overload>>; more: number }) {
  const { cfg, connected, events } = useData();
  const active = useActive(connected);
  const [busy, setBusy] = useState(false);
  const days = Array.from({ length: 7 }, (_, i) => addDays(startOfToday(), i + 1));
  const spread = async () => {
    setBusy(true);
    try { await bulkPlace(spreadTasks(cfg, over.move, days, active.data || [], events), "over the coming days"); await markDay("spread"); }
    finally { setBusy(false); }
  };
  const names = over.move.map((t) => plain(t.content));
  return (
    <div className="overload" id="overload" role="status">
      <div className="ol-q">Today holds {fmtDuration(over.load)} of tasks, more than your {fmtDuration(over.limit)}.</div>
      <p className="ol-sub">Spread {names.length === 1 ? "this one" : `these ${names.length}`} over the coming days? Repeating tasks, p1s and anything due today stay put.</p>
      <ul className="ol-list">{names.slice(0, 6).map((n, i) => <li key={i}>{n}</li>)}{names.length > 6 && <li>and {names.length - 6} more</li>}</ul>
      <div className="ol-row">
        <button type="button" className="primary" id="ol-spread" disabled={busy} onClick={spread}>Spread them</button>
        <button type="button" className="ghost-btn" id="ol-keep" disabled={busy} onClick={() => markDay("kept")}>Keep today as it is</button>
        {more > 0 && <span className="ci-more">{more} more thing{more === 1 ? "" : "s"} after this</span>}
      </div>
    </div>
  );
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
