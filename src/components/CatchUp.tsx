// 6.13 The Catch up card: one card, in the ask spot at the top of Today, for everything sorted after falling behind
// (data/catchup.ts). It says what was missed and when each comes round again, what's still to do today, where one-off
// tasks went, and puts it all back with one undo. The first time, it also asks whether to spread one-off tasks.
import { useState } from "react";
import { answerCatchUp, seeCatchUp, undoCatchUp } from "../data/catchup";
import { useData } from "../data/useData";
import { dayLabel } from "../domain/week";
import { ymd } from "../lib/dates";
import type { CatchUpNote } from "../lib/types";
import { useUi } from "../state/ui";
import { autoPlan } from "../data/planActions";

type Kind = CatchUpNote["moved"][number]["kind"];
const GROUPS: [Kind, string][] = [
  ["missed", "Missed. Each waits for its next turn"],
  ["training", "Training missed. Each waits for its next day, never doubled up"],
  ["today", "Still to do, on today"],
  ["spread", "Spread over days with room"],
];

/** After the card: the day's plan (and the morning commit), if it waited for it. */
function then() {
  if (!useUi.getState().morningAfterCatchUp) return;
  useUi.setState({ morningAfterCatchUp: false });
  autoPlan().catch((e) => console.warn("Auto-plan skipped:", e));
}

export function CatchUpCard({ more }: { more: number }) {
  const { config } = useData();
  const [busy, setBusy] = useState(false);
  const today = ymd(new Date());
  const note = config?.history?.[today]?.catchUp;
  if (!note) return null;
  const run = async (f: () => Promise<unknown>, after = false) => { setBusy(true); try { await f(); if (after) then(); } finally { setBusy(false); } };
  const ask = note.ask?.length ?? 0;
  const where = (d: string | undefined) => (!d ? "" : d.slice(0, 10) === today ? "today" : dayLabel(d.slice(0, 10)));
  return (
    <div className="catch-up" id="catch-up" role="status">
      <div className="cu-q">{note.undone ? "Put back where they were." : note.moved.length ? `You fell behind, so Praxis caught up: ${note.moved.length} task${note.moved.length === 1 ? "" : "s"} sorted.` : "You fell behind."}</div>
      {!note.undone && GROUPS.map(([kind, head]) => {
        const list = note.moved.filter((m) => m.kind === kind);
        if (!list.length) return null;
        return (
          <div className="cu-group" key={kind} data-kind={kind}>
            <div className="cu-head">{head}</div>
            <ul className="cu-list">
              {list.slice(0, 6).map((m) => <li key={m.id} data-id={m.id}><span className="cu-title">{m.title}</span><span className="cu-to">→ {where(m.to?.date)}</span></li>)}
              {list.length > 6 && <li className="more">and {list.length - 6} more</li>}
            </ul>
          </div>
        );
      })}
      {!note.undone && ask > 0 && <>
        <div className="cu-head">{ask === 1 ? "One task was left over too." : `${ask} tasks were left over too.`} Spread {ask === 1 ? "it" : "them"} over days with room this week?</div>
        <div className="ol-row">
          <button type="button" className="primary" id="cu-yes" disabled={busy} onClick={() => run(() => answerCatchUp(true))}>Yes, now and from now on</button>
          <button type="button" className="ghost-btn" id="cu-no" disabled={busy} onClick={() => run(() => answerCatchUp(false))}>No, I'll sort them</button>
        </div>
      </>}
      <div className="ol-row">
        <button type="button" className={ask > 0 && !note.undone ? "ghost-btn" : "primary"} id="cu-ok" disabled={busy} onClick={() => run(seeCatchUp, true)}>OK</button>
        {!note.undone && note.moved.length > 0 && <button type="button" className="ghost-btn" id="cu-undo" disabled={busy} onClick={() => run(undoCatchUp)}>Undo</button>}
      </div>
      {more > 0 && <span className="ci-more">{more} more thing{more === 1 ? "" : "s"} after this</span>}
    </div>
  );
}
