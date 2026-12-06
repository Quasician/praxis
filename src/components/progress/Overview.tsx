// Progress's overview: every section at a glance, one tile each with its headline number and a small chart of the last
// weeks. A tile opens its section. Arete's numbers come from its engine (with the engine off only Planning shows).
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { addAnything } from "../../data/addAnything";
import { slotAt } from "../../domain/logEntry";
import { toast } from "../../state/ui";
import { openAdd } from "../AddBox";
import { areteOp } from "../../data/areteEngine";
import { useArete } from "../../data/arete";
import { useCompleted } from "../../data/queries";
import { useData } from "../../data/useData";
import { dayStats } from "../../domain/progress";
import { foodTile, habitsTile, hm, lastDays, planningTile, readingTile, signed, sleepTile, trainingTile, weightTile } from "../../domain/progressOverview";
import { SECTION_NAMES, type ProgressSection } from "../../domain/progressSections";
import { ymd } from "../../lib/dates";
import { MiniChart } from "./MiniChart";
import { Icon } from "../Icon";

const signedMinutes = (m: number) => `${m >= 0.5 ? "+" : m <= -0.5 ? "−" : "±"}${Math.abs(m) >= 60 ? hm(Math.abs(m)) : `${Math.round(Math.abs(m))}m`}`;
const pct = (r: number) => `${Math.round(r * 100)}%`;
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function Overview({ onOpen, changes, engineOn }: { onOpen: (s: ProgressSection) => void; changes: number; engineOn: boolean }) {
  const today = ymd(new Date());
  const { config, connected } = useData();
  const completed = useCompleted(connected).data || [];
  const q = useArete(engineOn);
  const arete = q.data?.arete ?? null, training = q.data?.training ?? null;
  const settings = useQuery({ queryKey: ["pvo", "settings", changes], queryFn: () => areteOp("getSettings"), enabled: engineOn, staleTime: 60_000 });
  const weightFrom = lastDays(today, 130)[0] ?? today;
  const weights = useQuery({ queryKey: ["pvo", "weights", weightFrom, changes], queryFn: () => areteOp("listWeights", weightFrom, today), enabled: engineOn, staleTime: 60_000 });
  const foodFrom = lastDays(today, 14)[0] ?? today;
  const meals = useQuery({ queryKey: ["pvo", "meals", foodFrom, changes], queryFn: () => areteOp("listMealsRange", foodFrom, today), enabled: engineOn, staleTime: 60_000 });
  const nightsFrom = lastDays(today, 28)[0] ?? today;
  const nights = useQuery({ queryKey: ["pvo", "nights", nightsFrom, changes], queryFn: () => areteOp("listNights", nightsFrom, today), enabled: engineOn, staleTime: 60_000 });
  const targets = useQuery({ queryKey: ["pvo", "foodTargets", today, changes], queryFn: () => areteOp("foodTargets"), enabled: engineOn, staleTime: 60_000 }).data?.targets ?? null;
  const reading = useQuery({ queryKey: ["pvo", "reading"], queryFn: () => areteOp("readingPlan"), enabled: engineOn, staleTime: 10 * 60_000, retry: false });

  const qc = useQueryClient();
  /** The first book: Arete's engine makes the Reading project in Todoist and puts the book in a first round. */
  const addFirstBook = async (title: string) => {
    const r = await areteOp("editReading", { op: "add", book: { title, type: "other", note: null }, place: { kind: "new", after: 0 } });
    await areteOp("readingPlan", true).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: ["pvo", "reading"] });
    toast(r.summary);
  };
  const s = settings.data;
  const units = s?.units ?? "lb";
  const plan = planningTile(dayStats(config, completed, 28));
  const habits = habitsTile(arete);
  const train = trainingTile(training, today);
  const sleep = sleepTile(nights.data ?? [], s?.sleepGoalMinutes ?? null, today);
  const weight = weightTile(weights.data ?? [], units, today, s?.weightGoal ?? null);
  const food = foodTile(meals.data ?? [], today);
  const read = readingTile(reading.data?.plan ?? null);

  return (
    <div className="pvo" id="pv-overview">
      <header className="pvo-head">
        <h2>Progress</h2>
        <p>The last few weeks at a glance. Open any of them for the whole story.</p>
      </header>
      <div className="pvo-grid">
        <Tile id="habits" onOpen={onOpen} big={habits ? (habits.due ? `${habits.done} of ${habits.due}` : "Rest day") : null}
          unit={habits?.due ? "done today" : ""} sub={habits ? (habits.keepFirst ? `${habits.keepFirst} to keep first` : `${habits.bars.filter((b) => b.strength >= 0.6).length} sticking or formed`) : null}
          empty="No habits yet. Name one and Praxis adds it to Todoist as a repeating task."
          setup={engineOn ? <SetupForm id="setup-habit" placeholder="e.g. Stretch every morning" button="Make it a habit" go={(text) => addAnything({ kind: "habit", text })} /> : null}>
          {habits && habits.bars.length > 0 && (
            <ul className="pvo-habits" aria-label="Each habit's strength">
              {habits.bars.slice(0, 10).map((b) => (
                <li key={b.name} title={`${b.name}: ${pct(b.strength)} strong, ${b.stage}`}>
                  <span className="pvo-habit-name">{b.doneToday ? <em aria-label="done today"><Icon name="check" bold /></em> : null}{b.name}</span>
                  <span className="pvo-meter"><i className={b.strength >= 0.9 ? "strong" : ""} style={{ width: `${Math.max(3, b.strength * 100)}%` }} /></span>
                  <span className="pvo-num">{pct(b.strength)}</span>
                </li>
              ))}
              {habits.bars.length > 10 && <li className="pvo-more">+{habits.bars.length - 10} more</li>}
            </ul>
          )}
        </Tile>

        <Tile id="training" onOpen={onOpen} big={train ? (train.planned ? `${train.week} of ${train.planned}` : String(train.week)) : null}
          unit="sessions this week" sub={train ? `${hm(train.minutesWeek)} trained since Monday` : null}
          empty="Log a session, or connect Hevy, Concept2 or Garmin and they come in by themselves."
          setup={engineOn ? <><button type="button" className="ghost-btn" data-setup="log-session" onClick={() => openAdd()}>Log a session</button><button type="button" className="link-like" onClick={() => onOpen("connections")}>Connect an app</button></> : null}>
          {train && <MiniChart kind="bars" points={train.points} strong={(p) => train.hard.has(p.date)} label="Minutes trained each day, last four weeks"
            say={(v) => `${Math.round(v)} min`} caption={<>Minutes a day, four weeks · <i className="pvo-key strong" /> hard</>} />}
        </Tile>

        <Tile id="sleep" onOpen={onOpen} big={sleep?.avg7 != null ? hm(sleep.avg7) : null} unit="a night this week"
          sub={sleep ? [sleep.avgBefore != null && sleep.avg7 != null ? `${signedMinutes(sleep.avg7 - sleep.avgBefore)} on the week before` : "",
            sleep.goal ? `${sleep.atGoal} of ${sleep.nights} at your ${hm(sleep.goal).replace(" 00m", "h")}` : ""].filter(Boolean).join(" · ") : null}
          empty="Sleep comes from your Garmin watch once it's connected."
          setup={engineOn ? <button type="button" className="ghost-btn" data-setup="connect-garmin" onClick={() => onOpen("connections")}>Connect Garmin</button> : null}>
          {sleep && <MiniChart kind="bars" points={sleep.points} goal={sleep.goal} strong={(p) => sleep.goal !== null && (p.value ?? 0) >= sleep.goal}
            label="Hours asleep each night, last four weeks" say={hm} caption={<>Each night, four weeks{sleep.goal ? " · line is your goal" : ""}</>} />}
        </Tile>

        <Tile id="body" onOpen={onOpen} big={weight?.latest != null ? weight.latest.toFixed(1) : null} unit={weight ? `${units} trend` : ""}
          sub={weight ? [weight.change !== null ? `${signed(weight.change)} ${units} this week` : "", weight.goal ? `goal ${weight.goal.value.toFixed(1)} by ${shortDate(weight.goal.by)}` : ""].filter(Boolean).join(" · ") : null}
          empty="Weigh in here, or connect Withings and your scale sends it."
          setup={engineOn ? <><button type="button" className="ghost-btn" data-setup="weigh-in" onClick={() => openAdd("weighed ")}>Weigh in</button><button type="button" className="link-like" onClick={() => onOpen("connections")}>Connect Withings</button></> : null}>
          {weight && <MiniChart kind="line" points={weight.points} label="Morning weight trend, last three months"
            say={(v) => `${v.toFixed(1)} ${units}`} caption="Morning trend, three months" />}
        </Tile>

        <Tile id="food" onOpen={onOpen} big={food?.avg != null ? Math.round(food.avg).toLocaleString("en-US") : food?.today != null ? Math.round(food.today).toLocaleString("en-US") : null}
          unit={food?.avg != null ? "kcal a day" : "kcal today"}
          sub={food ? (targets
            ? `${Math.round(food.today ?? 0).toLocaleString("en-US")} of ${targets.kcal.toLocaleString("en-US")} kcal today · target ${targets.proteinG} g protein`
            : [food.today != null && food.avg != null ? `${Math.round(food.today).toLocaleString("en-US")} so far today` : "", food.protein != null ? `${Math.round(food.protein)} g protein a day` : ""].filter(Boolean).join(" · ")) : null}
          empty="Log a meal in your own words and Claude counts it."
          setup={engineOn ? <button type="button" className="ghost-btn" data-setup="log-meal" onClick={() => openAdd(`${slotAt(new Date())} `)}>Log a meal</button> : null}>
          {food && <MiniChart kind="bars" points={food.points} label="Calories each day, last two weeks"
            say={(v) => `${Math.round(v).toLocaleString("en-US")} kcal`} caption="Calories a day, two weeks" />}
        </Tile>

        <Tile id="reading" onOpen={onOpen} big={read ? `${read.done} of ${read.total}` : null} unit="books read"
          sub={read?.round ? `Round ${read.round.n} of ${read.round.of}: ${read.round.left} to go${read.round.finishBy ? ` by ${shortDate(read.round.finishBy)}` : ""}` : read?.endsOn ? `ends ${shortDate(read.endsOn)}` : null}
          empty={reading.isLoading ? "Reading your plan…" : "No reading plan yet. Add a first book and Praxis makes the Reading project in Todoist, one task per book."}
          setup={engineOn && !reading.isLoading ? <SetupForm id="setup-book" placeholder="The first book's title" button="Start a reading plan" go={addFirstBook} /> : null}>
          {read && (
            <div className="pvo-chart">
              <div className="pvo-readout"><i className="pvo-key" /> read <i className="pvo-key now" /> this round · one per book, round by round</div>
              <div className="pvo-books" role="img" aria-label={`${read.done} of ${read.total} books read`}>
                {[...new Set(read.cells.map((c) => c.round))].map((r) => (
                  <span key={r} className="pvo-round" title={`Round ${r}`}>
                    {read.cells.filter((c) => c.round === r).map((c, i) => <i key={i} className={c.done ? "done" : c.now ? "now" : ""} title={`${c.title} (round ${c.round})${c.done ? ": read" : ""}`} />)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </Tile>

        <Tile id="planning" onOpen={onOpen} big={plan.week !== null ? pct(plan.week) : null} unit="of the plan done this week"
          sub={plan.week !== null && plan.lastWeek !== null ? `${pct(plan.lastWeek)} the week before` : null}
          empty="Plan a day and tick things off; this fills in as you go." always>
          {plan.points.some((p) => p.value !== null) && <MiniChart kind="bars" points={plan.points} max={1} label="Share of the plan done each day, last four weeks"
            say={pct} strong={(p) => (p.value ?? 0) >= 0.999} caption={<>Share done each day, four weeks · <i className="pvo-key strong" /> all of it</>} />}
        </Tile>
      </div>
    </div>
  );
}

function Tile({ id, onOpen, big, unit, sub, empty, setup, children, always }: {
  id: ProgressSection; onOpen: (s: ProgressSection) => void; big: string | null; unit: string; sub: string | null; empty: string; setup?: ReactNode; children?: ReactNode; always?: boolean;
}) {
  const has = big !== null;
  return (
    <section className={`pvo-tile${has ? "" : " empty"}`} data-tile={id}>
      <button type="button" className="pvo-open" onClick={() => onOpen(id)} aria-label={`Open ${SECTION_NAMES[id]}`}>
        <span className="pvo-name">{SECTION_NAMES[id]}</span><span className="pvo-go" aria-hidden>›</span>
      </button>
      {has ? (
        <>
          <div className="pvo-big"><b>{big}</b>{unit ? <span>{unit}</span> : null}</div>
          {sub ? <p className="pvo-sub">{sub}</p> : null}
          {children}
        </>
      ) : <><p className="pvo-empty">{empty}</p>{setup ? <div className="pvo-setup">{setup}</div> : null}</>}
      {!has && always ? children : null}
    </section>
  );
}

/** 6.15 Set it up here, not in Todoist: a name, and a button that does the Todoist part. */
function SetupForm({ id, placeholder, button, go }: { id: string; placeholder: string; button: string; go: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="pvo-setup-form" id={id} onSubmit={(e) => {
      e.preventDefault();
      const t = text.trim();
      if (!t || busy) return;
      setBusy(true);
      go(t).then(() => setText(""), (err: Error) => toast(err.message.replace(/^DUPLICATE: /, ""))).finally(() => setBusy(false));
    }}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} disabled={busy} />
      <button type="submit" className="ghost-btn" disabled={!text.trim() || busy}>{busy ? "Setting it up…" : button}</button>
    </form>
  );
}
