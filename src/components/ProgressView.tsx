import { dayStats, effectiveFill, habitStreak, timeSense, learn, rate, rateByArea, rateByWillpower, streak, type DayStat } from "../domain/progress";
import { fmtMin, fromYmd } from "../lib/dates";
import { colorOf } from "../lib/text";
import { useActive, useCompleted } from "../data/queries";
import { bands, capacity, CAPACITY_DAYS, insights, recordDays, span, timedBlocks, weakHours, WEAK_MIN_BLOCKS } from "../domain/record";
import { useUi } from "../state/ui";
import { useData } from "../data/useData";
import { useState } from "react";
import { behindProjects } from "../domain/forecast";
import { BodySection, ConnectionsSection, FoodSection, HabitsSection, ReadingSection, SERVICES, SleepSection, Sources, TrainingSection, type ServiceId } from "./progress/AreteSections";

const SECTIONS = ["Planning", "Habits", "Training", "Sleep", "Body", "Food", "Reading", "Connections"] as const;
type Section = (typeof SECTIONS)[number];
const SUB: Record<Section, string> = { Planning: "6 of 12 done this week", Habits: "1 sticking · 2 building", Training: "3 of 4 sessions", Sleep: "7h 24m a night", Body: "181.4 lb · −0.4 a week", Food: "640 kcal today", Reading: "Round 10 of 14 · 18 of 28 books", Connections: "" };
const LEAD: Record<Section, string> = {
  Planning: "What you planned against what got done, and what Praxis has learned from it.",
  Habits: "Each habit is an if-then plan with a full and a minimum version. Strength grows with every repetition.",
  Training: "Sessions from Hevy, Concept2 and Garmin against your weekly plan and program.",
  Sleep: "Last night and the last few weeks, from Garmin. A short night makes the next day lighter.",
  Body: "Your weight trend, from Withings and the weigh-ins you log.",
  Food: "Calories and protein from the meals you log in plain words.",
  Reading: "The reading habit, the books you're on, and the plan of rounds in Todoist.",
  Connections: "Every service planning and progress read from, and how each one is doing right now.",
};
const FROM: Record<Section, ServiceId[]> = {
  Planning: ["todoist"], Habits: ["todoist", "hevy", "concept2", "garmin"], Training: ["hevy", "concept2", "garmin"], Sleep: ["garmin"],
  Body: ["withings"], Food: ["claude", "todoist"], Reading: ["todoist", "obsidian"], Connections: [],
};
const SAYS: Partial<Record<Section, { text: string; detail: string; warn?: boolean }[]>> = {
  Habits: [{ text: "Daily walk is sticking: 64% strong.", detail: "Kept 26 of the last 28 days." }, { text: "Morning row and Lifting are building.", detail: "A miss dips strength; it never resets it." }, { text: "Reading went quiet for 9 days, and it's back.", detail: "Keep the minimum small until it holds for two weeks.", warn: true }],
  Training: [{ text: "3 of 4 planned sessions this week, 134 of 300 active minutes.", detail: "From Hevy, Concept2 and Garmin." }, { text: "Bench goes to 95 kg next session.", detail: "92.5 kg × 5 on every set, twice in a row." }, { text: "Base block, week 3 of 8.", detail: "Deload in week 5." }],
  Sleep: [{ text: "7h 24m a night over four weeks; 19 of 28 nights at your goal.", detail: "Goal 7h 30m, from Garmin." }, { text: "Last Friday was short: 4h 50m, HRV 31.", detail: "Saturday's plan was made lighter, and the squat held its weight.", warn: true }, { text: "Bedtime is steady around 11:30 PM.", detail: "Within 30 minutes on 6 of 7 nights." }],
  Body: [{ text: "Trend weight 181.4 lb, down 0.4 lb a week.", detail: "From Withings, and weigh-ins you log." }, { text: "On pace for 178 lb around Feb 18.", detail: "Ten days ahead of your goal date." }],
  Food: [{ text: "About 2,150 kcal and 150 g protein a day this week.", detail: "Protein goal 160 g." }, { text: "Dinner from the plan is still open: salmon, rice and greens.", detail: "690 kcal · 46 g protein." }],
  Reading: [{ text: "Round 10 of 14: both books due Dec 13, 9 days left.", detail: "18 of 28 books finished; the plan ends June 2027." }, { text: "4 reading sessions this week.", detail: "Ticking the reading task in Todoist or on your Day counts too." }],
};
const CHARTS_KEY = "praxis.progress.charts";
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
const sum = (xs: DayStat[], k: keyof DayStat) => xs.reduce((s, d) => s + (d[k] as number), 0);

export function ProgressView() {
  const { config, cfg, connected } = useData();
  const completedQ = useCompleted(connected);
  const activeQ = useActive(connected); // so repeating-task completions get their labels
  const completed = completedQ.data || [];
  // 4.0: the record in hours and by time of day.
  const record = recordDays(config, completed, activeQ.data || []);
  const bs = bands(config, completed), weak = weakHours(bs);
  const says = insights(record, weak, config);
  const cap = capacity(record, cfg);
  const bandMax = Math.max(1, ...bs.map((b) => b.planned));
  const behind = behindProjects(config?.sky);
  const days = dayStats(config, completed, 28);
  const today = days[days.length - 1];
  const thisWeek = days.slice(-7), lastWeek = days.slice(-14, -7);
  const weeks = [0, 1, 2, 3].map((i) => days.slice(i * 7, i * 7 + 7));
  const byWp = rateByWillpower(config, completed);
  const areas = config?.areas || [];
  const byArea = rateByArea(config, completed, areas);
  const learned = learn(cfg, config?.samples, completed);
  const fill = effectiveFill(cfg, config, completed);
  const hasHistory = days.some((d) => d.planned > 0);
  const max = Math.max(1, ...days.map((d) => Math.max(d.planned, d.plannedDone + d.extra)));
  const wr = rate(sum(thisWeek, "plannedDone"), sum(thisWeek, "planned")), lr = rate(sum(lastWeek, "plannedDone"), sum(lastWeek, "planned"));

  const thisPlanned = sum(thisWeek, "planned"), thisDone = sum(thisWeek, "plannedDone"), thisExtra = sum(thisWeek, "extra");
  const streakDays = habitStreak(config, completed).days;
  const [sec, setSec] = useState<Section>("Planning");
  const [charts, setCharts] = useState(() => { try { return localStorage.getItem(CHARTS_KEY) === "1"; } catch { return false; } });
  const toggleCharts = (open: boolean) => { setCharts(open); try { localStorage.setItem(CHARTS_KEY, open ? "1" : "0"); } catch { /* ignore */ } };

  // 4.2: what the record says comes first, in words; three tiles for this week; the charts are folded away below.
  return (
    <>
    <aside className="cv-left pv-side" aria-label="Progress sections">
      <nav className="cv-panel pv-nav" id="pv-sections">
        <h3 className="pv-nav-title">Progress</h3>
        {SECTIONS.filter((x) => x !== "Connections").map((x) => <button type="button" key={x} className={`pv-nav-item ${sec === x ? "active" : ""}`} onClick={() => setSec(x)}><b>{x}</b><span>{SUB[x]}</span></button>)}
        <button type="button" id="pv-connections" className={`pv-nav-item pv-nav-conn ${sec === "Connections" ? "active" : ""}`} onClick={() => setSec("Connections")}>
          <b>Connections</b>
          <span className="pva-dotrow">{SERVICES.map((v) => <i key={v.id} className={v.state} title={`${v.name}: ${v.status}`} />)}</span>
          <span>{SERVICES.filter((v) => v.state === "ok").length} of {SERVICES.length} fine{SERVICES.filter((v) => v.state !== "ok").map((v) => ` · ${v.name} sync failed`).join("")}</span>
        </button>
      </nav>
    </aside>
    <main id="progress-view" className="cv-panel progress-view pv-main">
      <div className="areas-head pv-numbers-head">
        <div>
          <h2>{sec}</h2>
          <p className="areas-sub">{LEAD[sec]}</p>
          {FROM[sec].length > 0 && <Sources ids={FROM[sec]} onOpen={() => setSec("Connections")} />}
        </div>
        {sec === "Planning" && <button type="button" id="pv-review" className="ghost-btn" onClick={() => useUi.getState().openDialog("review")}>Review the week</button>}
      </div>

      {sec === "Planning" ? <>
      <section className="pv-card pv-record" id="pv-record">
        <header><h3>What the record says</h3><span className="pv-record-sub">Praxis plans around these. They update every day.</span></header>
        <div className="pv-record-grid">
          <ul className="pv-says" id="pv-says">
            {says.map((s) => <li key={s.id} data-id={s.id}><b>{s.text}</b><span>{s.detail}</span></li>)}
            {record.length < CAPACITY_DAYS && <li className="wait" id="pv-says-wait"><b>Your typical day: {record.length} of {CAPACITY_DAYS} planned days so far.</b><span>After {CAPACITY_DAYS} days with a plan, Praxis knows how much you usually finish and stops your commitments there.</span></li>}
            {cap && <li data-id="capacity"><b>Today's commitments stop at about {span(cap.min)}.</b><span>What you usually finish on {cap.kind === "work" ? "a work day" : cap.kind === "off" ? "a day off" : "a planned day"} ({cap.days} days on record).</span></li>}
            {behind.map((f) => <li key={f.id} data-id="behind" className="warn"><b>{f.name}: {f.text}</b><span>{f.detail}</span></li>)}
            {!weak && <li className="wait" id="pv-weak-wait"><b>{timedBlocks(bs) < WEAK_MIN_BLOCKS * 2 ? `Time of day: ${timedBlocks(bs)} of about ${WEAK_MIN_BLOCKS * 2} blocks so far.` : "Time of day: no weak hours so far."}</b><span>{timedBlocks(bs) < WEAK_MIN_BLOCKS * 2 ? "With enough blocks before and after a given hour, Praxis can tell whether late ones get done, and plans around it." : "Your blocks get done about as often early as late."}</span></li>}
          </ul>
          <div className="pv-bands" id="pv-bands" role="img" aria-label="Planned blocks by the time they were due to start, and how many got done">
            <div className="pv-bands-title">Blocks by start time{weak ? <em> · weak after {fmtMin(weak.from)}</em> : null}</div>
            <div className="pv-bands-row">
              {bs.filter((b) => b.from >= 360 && b.from < 1380).map((b) => (
                <div key={b.from} className={`pv-band${weak && b.from >= weak.from ? " weak" : ""}`} title={`${fmtMin(b.from)}–${fmtMin(b.from + 120)}: ${b.done} of ${b.planned} done`}>
                  <div className="pv-band-stack"><div className="pv-band-all" style={{ height: `${(b.planned / bandMax) * 100}%` }}><div className="pv-band-done" style={{ height: `${b.planned ? (b.done / b.planned) * 100 : 0}%` }} /></div></div>
                  <span>{fmtMin(b.from).replace(":00", "")}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <h4 className="pv-learn-title">How Praxis plans for you</h4>
        <ul className="pv-learn" id="pv-learned">
          <li id="pv-fill"><b>Plans fill {fill.fill}% of your free time.</b> {fill.why ? `Because ${fill.why}.` : cfg.adaptive ? "This adjusts weekly to how much you finish." : "Fixed (adaptive planning is off)."}</li>
          <li id="pv-hours">{learned.deepHour !== null
            ? <><b>Your Deep work gets done around {fmtMin(learned.deepHour)}–{fmtMin(learned.deepHour + 120)}.</b> The planner puts Deep tasks there when it can.</>
            : <>Best hours for Deep work: needs {Math.max(0, 5 - learned.deepEvents)} more finished Deep task{5 - learned.deepEvents === 1 ? "" : "s"} to tell.</>}</li>
          <li id="pv-durations">{learned.samples >= 5
            ? <><b>Real durations:</b> {([[3, "Deep"], [2, "Medium"], [1, "Light"]] as const).map(([wp, n]) => `${n} ${learned.factor[wp] === 1 ? "as estimated" : `${learned.factor[wp]}×`}`).join(" · ")} ({learned.samples} timed sessions).</>
            : <>Real durations: time tasks with the <b>Now</b> card's Start button ({learned.samples}/5 sessions so far) and plans will use how long things really take.</>}</li>
        </ul>
      </section>

      <div className="pv-tiles">
        <Tile id="pv-week" label="This week" value={thisPlanned ? `${thisDone} of ${thisPlanned}` : "—"}
          sub={`${thisPlanned ? `planned done (${pct(wr)})` : "nothing planned yet"}${lr !== null ? ` · last week ${pct(lr)}` : ""}${thisExtra ? ` · +${thisExtra} outside the plan` : ""}`}
          trend={wr !== null && lr !== null ? Math.sign(wr - lr) : 0} />
        <Tile id="pv-streak" label="Streak (never miss twice)" value={`${streakDays} ${streakDays === 1 ? "day" : "days"}`} sub={`closed ${streak(config, "shutdown")} in a row · mornings ${streak(config, "committedAt")}`} />
        <TimeSenseTile sense={timeSense(config?.samples)} />
      </div>

      {!hasHistory && <div className="pv-empty" id="pv-empty">Nothing to show yet. Accept a plan or do the morning commit, and each day's plan against what got done fills in here.</div>}

      <details className="pv-charts" id="pv-charts" open={charts} onToggle={(e) => toggleCharts((e.target as HTMLDetailsElement).open)}>
        <summary>Charts: the last 28 days, week by week, by effort and by area</summary>
        <section className="pv-card" id="pv-days">
          <header><h3>Last 28 days</h3>
            <div className="pv-legend"><span><i className="sw done" />Planned, done</span><span><i className="sw extra" />Done, not planned</span><span><i className="sw track" />Planned, not done</span></div>
          </header>
          <div className="pv-chart" role="img" aria-label="Planned and completed tasks per day for the last 28 days">
            {days.map((d) => {
              const date = fromYmd(d.day);
              const tip = `${date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}: ${d.plannedDone} of ${d.planned} planned done${d.extra ? `, +${d.extra} not planned` : ""}${d.committed ? ` · ★ ${d.committedDone}/${d.committed}` : ""}`;
              return (
                <div key={d.day} className={`pv-col ${date.getDay() === 1 ? "monday" : ""}`} title={tip} data-day={d.day}>
                  <div className="pv-stack">
                    <div className="pv-track" style={{ height: `${(d.planned / max) * 100}%` }} />
                    <div className="pv-fill" style={{ height: `${((d.plannedDone + d.extra) / max) * 100}%` }}>
                      {d.extra > 0 && <div className="pv-extra" style={{ flexGrow: d.extra }} />}
                      {d.plannedDone > 0 && <div className="pv-done" style={{ flexGrow: d.plannedDone }} />}
                    </div>
                  </div>
                  <span className="pv-x">{date.getDay() === 1 || d === today ? date.toLocaleDateString([], { month: "short", day: "numeric" }) : ""}</span>
                </div>
              );
            })}
          </div>
        </section>
        <div className="pv-grid">
          <section className="pv-card" id="pv-weeks">
            <h3>Plan done, week by week</h3>
            {weeks.map((w, i) => {
              const r = rate(sum(w, "plannedDone"), sum(w, "planned"));
              return <Bar key={i} label={i === 3 ? "This week" : `${3 - i} week${3 - i === 1 ? "" : "s"} ago`} r={r} detail={`${sum(w, "plannedDone")}/${sum(w, "planned")}`} />;
            })}
          </section>
          <section className="pv-card" id="pv-effort">
            <h3>By effort</h3>
            {([[3, "Deep"], [2, "Medium"], [1, "Light"]] as const).map(([wp, name]) => <Bar key={wp} label={name} r={rate(byWp[wp][0], byWp[wp][1])} detail={`${byWp[wp][0]}/${byWp[wp][1]}`} />)}
            {byWp[3][1] >= 4 && byWp[1][1] >= 4 && (rate(byWp[3][0], byWp[3][1]) ?? 0) < (rate(byWp[1][0], byWp[1][1]) ?? 0) - 0.25 &&
              <p className="pv-note">Deep tasks get done much less often. Try "First steps" in Needs a decision to make them easier to start.</p>}
          </section>
          <section className="pv-card" id="pv-areas">
            <h3>By area</h3>
            {areas.map((a) => { const [d, n] = byArea.get(a.id) || [0, 0]; return <Bar key={a.id} label={a.name} r={rate(d, n)} detail={`${d}/${n}`} color={colorOf(a.color)} />; })}
          </section>
        </div>
      </details>
      </> : <>
        {SAYS[sec] && <section className="pv-card pv-record"><header><h3>What the record says</h3><span className="pv-record-sub">Updates on its own as new numbers come in.</span></header><ul className="pv-says pva-says">{SAYS[sec]!.map((x, i) => <li key={i} className={x.warn ? "warn" : ""}><b>{x.text}</b><span>{x.detail}</span></li>)}</ul></section>}
        {sec === "Habits" ? <HabitsSection /> : sec === "Training" ? <TrainingSection /> : sec === "Sleep" ? <SleepSection /> : sec === "Body" ? <BodySection /> : sec === "Food" ? <FoodSection /> : sec === "Reading" ? <ReadingSection /> : <ConnectionsSection />}
      </>}
    </main>
    </>
  );
}

function Tile({ id, label, value, sub, trend = 0 }: { id: string; label: string; value: string; sub: string; trend?: number }) {
  return (
    <div className="pv-tile" id={id}>
      <div className="pv-label">{label}</div>
      <div className="pv-value">{value}{trend !== 0 && <span className={`pv-trend ${trend > 0 ? "up" : "down"}`} title={trend > 0 ? "Up from last week" : "Down from last week"}>{trend > 0 ? "▲" : "▼"}</span>}</div>
      <div className="pv-sub">{sub}</div>
    </div>
  );
}

function Bar({ label, r, detail, color }: { label: string; r: number | null; detail: string; color?: string }) {
  return (
    <div className="pv-bar" title={`${label}: ${pct(r)} (${detail})`}>
      <span className="pv-bar-label">{color && <i style={{ background: color }} />}{label}</span>
      <span className="pv-bar-track"><span className="pv-bar-fill" style={{ width: `${(r ?? 0) * 100}%` }} /></span>
      <span className="pv-bar-value">{pct(r)}<small>{detail}</small></span>
    </div>
  );
}

function TimeSenseTile({ sense }: { sense: ReturnType<typeof timeSense> }) {
  if (!sense) return <Tile id="pv-timesense" label="Time sense" value="—" sub="Guess how long when you start a focus session" />;
  const lean = Math.abs(sense.lean) < 0.1 ? "no lean either way" : sense.lean > 0 ? `things take ${Math.round(sense.lean * 100)}% longer than you guess` : `you finish ${Math.round(-sense.lean * 100)}% sooner than you guess`;
  return <Tile id="pv-timesense" label="Time sense" value={`±${Math.round(sense.miss * 100)}%`} sub={`${lean} · ${sense.n} ${sense.n === 1 ? "guess" : "guesses"}${sense.improving ? " · getting sharper" : ""}`} trend={sense.improving ? 1 : 0} />;
}
