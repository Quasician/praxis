// 6.15 The evening, without a routine: the top bar's marker for the routine that's waiting (the morning, Sunday),
// and a quiet note for tonight at the top of Today (TonightNote).
import { useQuery } from "@tanstack/react-query";
import { evening } from "../domain/evening";
import { sickOn } from "../domain/sick";
import { useArete } from "../data/arete";
import { areteOp, useAreteEngine } from "../data/areteEngine";
import { addDays, minOfDay, startOfToday, toMin, ymd } from "../lib/dates";
import { useData } from "../data/useData";
import { useUi } from "../state/ui";
import { doTiny } from "../data/habits";
import { useNow } from "./useNow";
import { useDueRituals } from "../data/rituals";
import { Icon } from "./Icon";

/** 4.3 The one marker in the top bar for whichever routine is waiting (the morning, Sunday). Click to open it in the
 *  routine panel. */
export function RitualMarker() {
  const due = useDueRituals();
  const openDialog = useUi((s) => s.openDialog);
  if (!due.length) return null;
  const first = due[0];
  return (
    <button id="ritual-marker" className="ritual-marker" data-ritual={first.name}
      title={due.map((d) => d.label).join(" · ")} onClick={() => openDialog(first.name)}>
      <Icon name="circle-dot" /> {first.label}{due.length > 1 ? <span className="rm-more">+{due.length - 1}</span> : null}
    </button>
  );
}

/**
 * 6.15 The evening note: no evening routine any more (the morning's catch-up sorts what was left), just a quiet note at
 * the top of Today from the evening time on. The body from Arete's side: habits still open today (with their tiny
 * version, one click), food against the day's targets, when to be asleep, and tomorrow's training. Nothing before the
 * evening, on a sick day, when the engine is off, or when there's nothing to say.
 */
export function TonightNote() {
  const { cfg, config } = useData();
  const now = useNow();
  if (minOfDay(now) < toMin(cfg.shutdownAt) || sickOn(config, ymd(now))) return null;
  return <Tonight tomorrow={addDays(startOfToday(), 1)} />;
}

function Tonight({ tomorrow }: { tomorrow: Date }) {
  const engine = useAreteEngine();
  const on = engine.mode !== "off";
  const { connected, today } = useData();
  const now = useNow();
  const a = useArete(connected && on).data;
  const q = useQuery({
    queryKey: ["areteEvening", ymd(now), engine.changes], enabled: on, staleTime: 60_000, retry: false,
    queryFn: async () => { const [food, settings] = await Promise.all([areteOp("foodTargets"), areteOp("getSettings")]); return { food, settings }; },
  });
  if (!on || !a?.engine) return null;
  const s = q.data?.settings;
  const e = evening({
    now: minOfDay(now), habits: a.arete?.habits ?? [],
    food: q.data ? { eaten: q.data.food.today, targets: q.data.food.targets } : null,
    bedtime: s?.bedtimeGoal ?? null, wake: s?.wakeGoal ?? null, sleepGoal: s?.sleepGoalMinutes ?? null,
    tomorrow: a.training?.plan[(tomorrow.getDay() + 6) % 7] ?? [],
  });
  if (!e.habits && !e.food && !e.bed && !e.training) return null;
  const taskOf = (id: string | null) => (id ? today.find((t) => t.id === id) : undefined);
  return (
    <details className="sd-section tonight-note" id="sd-tonight" open>
      <summary><h3>Tonight</h3></summary>
      <ul className="sd-body">
        {e.habits && <li id="sd-habits" className={e.habits.open.length ? "" : "ok"}>
          <b>Habits: {e.habits.done} of {e.habits.due} done today.</b>
          {e.habits.open.length > 0 && <ul className="sd-habits">{e.habits.open.map((h) => {
            const t = taskOf(h.taskId);
            return <li key={h.id} data-habit={h.id}>{h.name}{h.missTwice && <span className="sd-late" title="Missed last time: a tiny version keeps it alive">don't miss twice</span>}
              {t && <button type="button" className="ghost-btn" title={h.minimum} onClick={() => void doTiny(t)}><Icon name="check" /> Tiny version</button>}</li>;
          })}</ul>}
        </li>}
        {e.food && <li id="sd-food" className={e.food.tone ?? ""}>{e.food.text}</li>}
        {e.bed && <li id="sd-bed" className={e.bed.tone ?? ""}>{e.bed.text}</li>}
        {e.training && <li id="sd-training">{e.training.text}</li>}
      </ul>
    </details>
  );
}
