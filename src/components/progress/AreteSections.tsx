// Preview: Arete's screens as sections of Progress, every card and chart they have today, in Praxis's own look.
// All numbers are made up. In the real merge these read Arete's database through the same calls Arete uses now.
import { useState, type ReactNode } from "react";
import { BarChart, Dots, LineChart, wobble } from "./charts";
import { BodyMap, type BodyRegion, type RegionState } from "./BodyMap";

// ---------- connections ----------

export type ServiceId = "todoist" | "hevy" | "concept2" | "garmin" | "withings" | "claude" | "obsidian";
export interface Service { id: ServiceId; name: string; state: "ok" | "warn" | "off"; status: string; brings: string; detail: string; action: string }
export const SERVICES: Service[] = [
  { id: "todoist", name: "Todoist", state: "ok", status: "Synced 2 min ago", brings: "Your tasks, habit tasks, the reading plan and the grocery list", detail: "One connection for planning and progress.", action: "Change token" },
  { id: "hevy", name: "Hevy", state: "ok", status: "Synced 14 min ago · 3 workouts this week", brings: "Lifting sessions, sets and weights; next week's weights go back into your routines", detail: "Checks every 30 minutes.", action: "Sync now" },
  { id: "concept2", name: "Concept2", state: "warn", status: "Last sync 3 h ago failed: Concept2 didn't answer", brings: "Rows, pace and 2,000 m tests", detail: "Tries again every 30 minutes. Your rows are safe in the logbook.", action: "Try now" },
  { id: "garmin", name: "Garmin", state: "ok", status: "Synced 6:40 AM · last night's sleep in", brings: "Sleep, Sleep Score, overnight HRV, walks, runs and hikes", detail: "Signed in with your Garmin account.", action: "Sync now" },
  { id: "withings", name: "Withings", state: "ok", status: "Synced 7:05 AM · 1 weigh-in today", brings: "Weigh-ins from your scale", detail: "Signed in through your own Withings developer app.", action: "Sync now" },
  { id: "claude", name: "Claude", state: "ok", status: "Using Claude Code on this computer", brings: "Calories and protein from meals you describe, and brain dumps", detail: "Or paste an Anthropic key.", action: "Change" },
  { id: "obsidian", name: "Obsidian vault", state: "ok", status: "G:\\Atelier found · 31 book notes", brings: "Book notes and the lines you keep while reading", detail: "Passages go under each book's note.", action: "Change folder" },
];
const svc = (id: ServiceId) => SERVICES.find((s) => s.id === id)!;

/** Where a section's numbers come from, and whether each source is fine right now. */
export function Sources({ ids, onOpen }: { ids: ServiceId[]; onOpen: () => void }) {
  return <div className="pva-sources">{ids.map((id) => { const s = svc(id); return (
    <button type="button" key={id} className={`pva-src ${s.state}`} title={s.status} onClick={onOpen}><i />{s.name}<span>{s.state === "warn" ? "sync failed" : s.status.split(" · ")[0]?.replace("Synced ", "")}</span></button>
  ); })}</div>;
}

export function ConnectionsSection() {
  return <>
    <div className="pva-row-actions"><button type="button" className="primary">Sync everything now</button><span className="pva-note">Keys stay encrypted on this computer with Windows' own protection (the Keychain on the Mac). Nothing personal goes into logs.</span></div>
    <div className="pva-conns">
      {SERVICES.map((s) => (
        <section key={s.id} className={`pv-card pva-conn ${s.state}`} id={`conn-${s.id}`}>
          <div className="pva-conn-head"><span className="pva-badge">{s.name[0]}</span><b>{s.name}</b><span className={`pva-pill ${s.state}`}>{s.state === "ok" ? "Connected" : s.state === "warn" ? "Needs a look" : "Not set up"}</span></div>
          <p className="pva-conn-status">{s.status}</p>
          <p className="pva-conn-brings">{s.brings}</p>
          <div className="pva-conn-foot"><span>{s.detail}</span><button type="button" className="ghost-btn">{s.action}</button></div>
        </section>
      ))}
    </div>
    <section className="pv-card"><Title>Backups</Title><p className="pva-p">Last copy tonight at 2:00 AM to <b>OneDrive\Backups</b>, with planning and progress in one file. Restoring on the Mac brings everything across.</p></section>
  </>;
}

// ---------- shared bits ----------

const Title = ({ children, right }: { children: ReactNode; right?: ReactNode }) => <header className="pva-title"><h3>{children}</h3>{right}</header>;
const Stat = ({ value, label, tone }: { value: string; label: string; tone?: "ok" | "warn" }) => <div className={`pva-stat ${tone || ""}`}><b>{value}</b><span>{label}</span></div>;
function Seg<T extends string>({ items, value, onChange }: { items: readonly T[]; value: T; onChange: (v: T) => void }) {
  return <div className="pva-seg" role="tablist">{items.map((x) => <button type="button" key={x} role="tab" className={x === value ? "on" : ""} onClick={() => onChange(x)}>{x}</button>)}</div>;
}

const WEEKS12 = ["Sep 14", "Sep 21", "Sep 28", "Oct 5", "Oct 12", "Oct 19", "Oct 26", "Nov 2", "Nov 9", "Nov 16", "Nov 23", "Nov 30"];
const NIGHTS28 = Array.from({ length: 28 }, (_, i) => { const d = new Date(2026, 10, 7 + i); return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); });
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, "0")}m`;
const clock = (h: number) => { const hh = Math.floor(h) % 24, mm = Math.round((h % 1) * 60); return `${hh % 12 || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`; };

// ---------- habits ----------

type DotDay = "full" | "minimum" | "miss" | "off" | "extra" | "pending";
const pattern = (s: string): DotDay[] => s.split("").map((c) => ({ F: "full", m: "minimum", x: "miss", ".": "off", e: "extra", p: "pending" } as const)[c as "F"] ?? "off");
const HABITS = [
  { name: "Morning row", kind: "Exercise", cue: "After the first coffee · 7:00 AM", full: 30, min: 10, strength: 0.31, stage: "Building", reps: 24, kept: "19/22", next: 30, toFormed: 41, dots: "FF.FFm.FFxF.FFF.FmF.FFF.FF.F", today: "done" as const, note: "✓ Done today: a 31-minute row came in from Concept2." },
  { name: "Daily walk", kind: "Walk", cue: "After lunch", full: 20, min: 5, strength: 0.64, stage: "Sticking", reps: 52, kept: "26/28", next: 60, toFormed: 18, dots: "FFFFFFFmFFFFFFxFFFFFFFFmFFFp", today: "open" as const },
  { name: "Lifting", kind: "Strength", cue: "Home from work · 6:00 PM", full: 45, min: 15, strength: 0.38, stage: "Building", reps: 21, kept: "9/12", next: 30, toFormed: 37, dots: ".F..F.x.F..F.F..F.x.F..F.x.p", today: "warn" as const },
  { name: "Reading", kind: "Reading", cue: "In bed · 10:30 PM", full: 30, min: 5, strength: 0.27, stage: "Building", reps: 19, kept: "16/28", next: 20, toFormed: 46, dots: "FFmFFF.FFxxxxxxxxxFFmFFFmFFp", today: "open" as const },
];

export function HabitsSection() {
  const [week, setWeek] = useState<"Last week" | "This week so far">("This week so far");
  return <>
    <div className="pva-row-actions"><button type="button" className="ghost-btn">Sick day</button><button type="button" className="ghost-btn">+ New habit</button></div>
    <section className="pv-card pva-keep" id="pva-keep">
      <Title>Keep these first</Title>
      <p className="pva-p small">Habits rarely end with a decision; they go quiet while something new takes the attention. Missing a few days is normal. What matters is the next one.</p>
      <div className="pva-keep-row"><div><b>Reading</b> went quiet for 9 days, then came back. Kept 4 of the last 5.</div><div className="pva-btns"><button type="button" className="primary">Minimum tonight (5 min)</button><button type="button" className="ghost-btn">Fresh start Monday</button><button type="button" className="ghost-btn">Retire it on purpose</button></div></div>
    </section>
    <div className="pva-today">
      {HABITS.map((h) => (
        <section key={h.name} className={`pv-card pva-habit-today ${h.today}`}>
          <div className="pva-kind">{h.kind}</div><h4>{h.name}</h4>
          <p className="pva-cue"><b>If:</b> {h.cue}<br /><b>Then:</b> {h.full} min, or at least {h.min}</p>
          {h.today === "done" ? <p className="pva-done">{h.note}</p> : <>
            {h.today === "warn" && <p className="pva-warn">Missed last time. Don't miss twice: even the minimum keeps it alive.</p>}
            <div className="pva-btns"><button type="button" className="primary">Did it ({h.full} min)</button><button type="button" className="ghost-btn">Minimum ({h.min} min)</button></div>
            <p className="pva-p small">{h.kind === "Strength" ? "A Hevy workout ticks this off on its own." : "Ticking its task in Todoist or on your Day counts too."}</p>
          </>}
        </section>
      ))}
    </div>
    <section className="pv-card" id="pva-forming">
      <Title>Forming</Title>
      <p className="pva-p small">Strength grows with every repetition and dips, rather than resets, after a miss. Habits took about 66 days on average to become automatic (Lally et al., 2010). Formed is 90% strength, kept on 80% of days for four weeks.</p>
      <div className="pva-stage-key"><span className="stage starting">Starting</span>under 25%<span className="stage building">Building</span>25–60%<span className="stage sticking">Sticking</span>60–90%<span className="stage formed">Formed</span>90%, kept steadily</div>
      {HABITS.map((h) => (
        <div key={h.name} className="pva-strength">
          <div className="pva-strength-head"><b>{h.name}</b><span className={`stage ${h.stage.toLowerCase()}`}>{h.stage}</span><span className="pct">{Math.round(h.strength * 100)}%</span><span className="pva-p small">{h.reps} repetitions · next milestone {h.next} · kept {h.kept} in 4 weeks</span><button type="button" className="link-btn">Edit</button></div>
          <div className="pva-sbar"><div style={{ width: `${h.strength * 100}%` }} /><i style={{ left: "25%" }} /><i style={{ left: "60%" }} /><i className="goal" style={{ left: "90%" }} /></div>
          <div className="pva-strength-foot"><span className="pva-p small">≈ {h.toFormed} more repetitions in a row to formed</span><Dots days={pattern(h.dots)} /></div>
        </div>
      ))}
      <div className="pva-legend"><span><i className="dot full" />Done</span><span><i className="dot minimum" />Minimum</span><span><i className="dot miss" />Missed</span><span><i className="dot off" />Not planned</span><span><i className="dot pending" />Today</span></div>
    </section>
    <div className="pva-grid2">
      <section className="pv-card" id="pva-review">
        <Title right={<Seg items={["Last week", "This week so far"] as const} value={week} onChange={setWeek} />}>Weekly review</Title>
        <p className="pva-p">Kept <b>{week === "Last week" ? "82%" : "86%"}</b> of planned habits ({week === "Last week" ? "Nov 23 – Nov 29" : "Nov 30 – Dec 6"}); Lifting slipped the most.</p>
        <table className="pva-table"><tbody>
          <tr><td>Morning row</td><td>5/5 kept</td><td className="muted">1 minimum</td></tr>
          <tr><td>Daily walk</td><td>5/5 kept</td><td /></tr>
          <tr><td>Lifting</td><td>1/2 kept</td><td /></tr>
          <tr><td>Reading</td><td>4/5 kept</td><td className="muted">1 minimum</td></tr>
        </tbody></table>
        <h5>For next week</h5>
        <ul className="pva-list"><li>Lifting: plan it for the days you're home by 6, or make the minimum 10 minutes.</li><li>Reading is back on track: keep the minimum small until it holds for two weeks.</li></ul>
        <p className="pva-p small">On Sundays this review also lands on your Day as a task.</p>
      </section>
      <div className="pva-col">
        <section className="pv-card"><Title>Recent wins</Title><ul className="pva-list"><li><b>Daily walk</b> reached Sticking (Nov 28).</li><li><b>Morning row</b> passed 20 repetitions (Nov 30).</li><li>Every habit kept on 5 days in a row (Dec 1 – Dec 3).</li></ul></section>
        <section className="pv-card"><Title>Formed</Title><div className="pva-strength-head"><b>Floss</b><span className="stage formed">Formed</span><span className="pct">94%</span><span className="pva-p small">since Oct 2 · kept 27/28</span></div></section>
        <section className="pv-card"><Title>Up next</Title><p className="pva-p small">One new habit at a time. The next starts once the newest has held for two weeks.</p>
          <ol className="pva-upnext"><li><span>Stretching · 10 min after the walk</span><span className="pva-btns"><button type="button" className="link-btn">↑</button><button type="button" className="link-btn">↓</button><button type="button" className="ghost-btn">Start it</button></span></li><li><span>Journaling · 5 min after dinner</span><span className="pva-btns"><button type="button" className="link-btn">↑</button><button type="button" className="link-btn">↓</button></span></li></ol></section>
      </div>
    </div>
  </>;
}

// ---------- training ----------

const TRAIN_TABS = ["Log", "Strength", "Cardio", "Plan"] as const;
const LIFTS = ["Bench press", "Squat", "Deadlift", "Overhead press", "Barbell row"] as const;
const REGIONS: [BodyRegion, number, boolean][] = [["chest", 0.78, false], ["shoulders", 0.55, false], ["triceps", 0.7, false], ["quads", 0.62, false], ["glutes", 0.66, false], ["hamstrings", 0.58, false], ["upperBack", 1, true], ["lowerBack", 0.5, false], ["biceps", 0.4, false]];

export function TrainingSection() {
  const [tab, setTab] = useState<(typeof TRAIN_TABS)[number]>("Log");
  return <>
    <div className="pva-row-actions"><Seg items={TRAIN_TABS} value={tab} onChange={setTab} /><span className="pva-note">{{ Log: "What you did, and your active minutes against your weekly goal.", Strength: "Your lifts over time, your strength goals and the block, and the progression written into Hevy.", Cardio: "Rowing pace and your estimated VO2max from Concept2 tests.", Plan: "What you plan on each day, the training program, and how long a session usually takes." }[tab]}</span></div>
    {tab === "Log" ? <TrainingLog /> : tab === "Strength" ? <TrainingStrength /> : tab === "Cardio" ? <TrainingCardio /> : <TrainingPlan />}
  </>;
}

function TrainingLog() {
  const mins = [210, 260, 180, 320, 290, 305, 340, 250, 310, 330, 285, 134];
  return <div className="pva-grid2 wide-left">
    <div className="pva-col">
      <section className="pv-card" id="pva-minutes">
        <Title>Active minutes per week</Title>
        <div className="pva-stats"><Stat value="134 min" label="this week, of your 300" /><Stat value="3 of 4" label="planned sessions" /><Stat value="5/7" label="active days" /><Stat value="12.4 km" label="rowed" /></div>
        <BarChart values={mins} labels={WEEKS12} goal={{ v: 300, label: "Goal 300 min" }} warn={(v, i) => i < 11 && v < 300} partialLast height={230} />
        <p className="pva-p small">This week is still going: 166 minutes to go by Sunday.</p>
      </section>
      <section className="pv-card"><Title right={<button type="button" className="link-btn">Change</button>}>Active minutes goal</Title><p className="pva-p"><b>300 minutes a week.</b> Walks, rows, lifting, runs and hikes all count, with the minutes each source reports.</p></section>
    </div>
    <section className="pv-card" id="pva-log">
      <Title>Log an activity</Title>
      <div className="pva-form"><select defaultValue="Walk"><option>Walk</option><option>Row</option><option>Strength</option><option>Run</option><option>Hike</option></select><input placeholder="Minutes" defaultValue="" /><input defaultValue="Today" /><button type="button" className="primary">Add</button></div>
      <h5>History, last 28 days</h5>
      {[["Thursday, Dec 3", [["Row", "5,000 m · 21:24 · 2:08/500 m", "Concept2"], ["Walk", "34 min · 3.1 km", "Garmin"]]], ["Wednesday, Dec 2", [["Strength", "Upper A · 52 min · 18 sets", "Hevy"], ["Walk", "22 min", "Garmin"]]], ["Tuesday, Dec 1", [["Row", "6,000 m · 25:51 · 2:09/500 m", "Concept2"], ["Walk", "41 min · 3.6 km", "Garmin"]]], ["Monday, Nov 30", [["Strength", "Lower A · 48 min · 16 sets", "Hevy"], ["Hike", "1h 52m · 7.9 km · 410 m up", "Garmin"]]]].map(([day, acts]) => (
        <div key={day as string} className="pva-day"><div className="pva-day-h">{day as string}</div>{(acts as string[][]).map(([k, d, src], i) => <div key={i} className="pva-act"><span className={`pva-kind-dot k-${k!.toLowerCase()}`} /><b>{k}</b><span>{d}</span><em>{src}</em></div>)}</div>
      ))}
    </section>
  </div>;
}

function TrainingStrength() {
  const [lift, setLift] = useState<(typeof LIFTS)[number]>("Bench press");
  const e1 = wobble(16, 98, 112, 1.8, 3), top = wobble(16, 85, 95, 1.2, 5);
  const regions = new Map<BodyRegion, RegionState>(REGIONS.map(([r, v, reached]) => [r, { value: v, reached, label: "Bench 100 kg, Row 80 kg" }]));
  return <>
    <section className="pv-card" id="pva-lifts">
      <Title right={<div className="pva-chips">{LIFTS.map((l) => <button type="button" key={l} className={l === lift ? "on" : ""} onClick={() => setLift(l)}>{l}</button>)}</div>}>Strength</Title>
      <div className="pva-stats"><Stat value="92.5 kg × 5" label="latest top set, Dec 2" /><Stat value="107.9 kg" label="estimated 1-rep max" /><Stat value="95 kg × 4" label="best, Nov 18" /><Stat value="+6.2%" label="vs. 8 weeks earlier" tone="ok" /></div>
      <LineChart series={[{ values: e1, color: "var(--accent)", name: "Estimated 1RM" }, { values: top, color: "#2f8f5b", dots: true, width: 0 }]} labels={["Aug 17", "", "", "", "Sep 14", "", "", "", "Oct 12", "", "", "", "Nov 9", "", "", "Dec 2"]} fmt={(v) => `${Math.round(v)} kg`} height={240} />
      <div className="pva-legend"><span><i className="sw" style={{ background: "var(--accent)" }} />Estimated 1-rep max</span><span><i className="sw round" style={{ background: "#2f8f5b" }} />Top set</span></div>
    </section>
    <div className="pva-grid2">
      <section className="pv-card" id="pva-body"><Title>Where you're getting stronger</Title><BodyMap regions={regions} highlight={new Set()} onHover={() => undefined} /><p className="pva-p small">Each muscle group fills in as the goals that train it get closer. Upper back reached its goal.</p></section>
      <section className="pv-card" id="pva-block">
        <Title right={<button type="button" className="link-btn">Edit block</button>}>Strength block</Title>
        <p className="pva-p"><b>Base block, week 3 of 8.</b> Deload in week 5. Ends Jan 24.</p>
        {[["Bench press 100 kg", 0.74, "92.5 kg now · on track for Jan 24"], ["Squat 120 kg", 0.62, "108 kg now · on track"], ["Barbell row 80 kg", 1, "Reached Nov 27"], ["Pull-ups 10 reps", 0.5, "7 now · a little behind"]].map(([n, v, s]) => (
          <div key={n as string} className="pva-goal"><div className="pva-goal-h"><b>{n as string}</b><span>{s as string}</span></div><div className="pva-sbar thin"><div style={{ width: `${(v as number) * 100}%` }} /></div></div>
        ))}
        <h5>Bench press 100 kg</h5>
        <LineChart series={[{ values: [86, 87.5, 88, 90, 90, 91, 92.5, null, null, null, null], color: "var(--accent)", dots: true }, { values: [86, 87.4, 88.8, 90.2, 91.6, 93, 94.4, 95.8, 97.2, 98.6, 100], color: "var(--ink-3)", dashed: true, width: 1.4 }]} labels={["Oct 18", "", "Nov 1", "", "Nov 15", "", "Nov 29", "", "Dec 27", "", "Jan 24"]} fmt={(v) => `${Math.round(v)}`} height={170} />
      </section>
    </div>
    <section className="pv-card" id="pva-hevy">
      <Title right={<span className="pva-note">Written into your Hevy routines every Sunday</span>}>Weekly progression in Hevy</Title>
      <table className="pva-table"><thead><tr><th>Exercise</th><th>Last week</th><th>Next session</th><th>Why</th></tr></thead><tbody>
        <tr><td>Bench press</td><td>92.5 kg · 5, 5, 5</td><td><b>95 kg × 3–5</b></td><td className="muted">Every set at the top of the range twice in a row</td></tr>
        <tr><td>Squat</td><td>107.5 kg · 6, 5, 5</td><td>107.5 kg × 5–6</td><td className="muted">Not every set at 6 yet</td></tr>
        <tr><td>Romanian deadlift</td><td>90 kg · 8, 8, 8</td><td><b>92.5 kg × 6–8</b></td><td className="muted">Top of the range</td></tr>
        <tr><td>Overhead press</td><td>52.5 kg · 6, 5, 4</td><td>52.5 kg × 4–6</td><td className="muted">Holding</td></tr>
      </tbody></table>
      <div className="pva-grid2">
        <div><h5>Held for recovery</h5><p className="pva-p small">After Friday's 4h 50m night, Saturday's squat was held at 107.5 kg instead of going up.</p></div>
        <div><h5>Recent changes</h5><ul className="pva-list small"><li>Nov 29 · Barbell row 77.5 → 80 kg</li><li>Nov 22 · Bench press 90 → 92.5 kg</li><li>Nov 22 · Romanian deadlift 87.5 → 90 kg</li></ul></div>
      </div>
    </section>
  </>;
}

function TrainingCardio() {
  const pace = wobble(28, 131.5, 127.8, 1.4, 7).map((v, i) => (i % 3 === 1 ? null : v));
  return <div className="pva-grid2">
    <section className="pv-card" id="pva-pace"><Title>Rowing pace, last 28 days</Title>
      <div className="pva-stats"><Stat value="2:08.4" label="average per 500 m this week" /><Stat value="2:04.9" label="best steady row, Nov 26" /><Stat value="12.4 km" label="rowed this week" /></div>
      <LineChart series={[{ values: pace, color: "var(--accent)", dots: true, width: 0 }, { values: wobble(28, 131.2, 128.1, 0, 1), color: "var(--ink-3)", dashed: true, width: 1.4 }]} labels={NIGHTS28} invert fmt={(v) => `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, "0")}`} height={250} />
      <p className="pva-p small">Faster is higher; the dashed line is the trend, 3 seconds faster per 500 m in four weeks. Steady rows only; intervals and tests are left out.</p>
    </section>
    <section className="pv-card" id="pva-vo2"><Title>Aerobic fitness (VO2max)</Title>
      <div className="pva-stats"><Stat value="48.2" label="latest estimate, mL/kg/min" /><Stat value="80th" label="percentile, men 30–39" /><Stat value="7:41" label="2,000 m on Nov 22" /></div>
      <LineChart series={[{ values: [44.1, 45.0, 45.6, 46.8, 47.3, 48.2], color: "#2f8f5b", dots: true }]} labels={["Jun 14", "Jul 19", "Aug 23", "Sep 27", "Oct 25", "Nov 22"]} fmt={(v) => v.toFixed(0)} height={200} />
      <h5>How to test</h5>
      <p className="pva-p small">Every 4 to 6 weeks: warm up 10 minutes, then row 2,000 m flat out at damper 4 to 5. Arete estimates VO2max from the time and your weight that week. Next test due around Jan 3.</p>
    </section>
  </div>;
}

function TrainingPlan() {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const plan = [["Strength", "Walk"], ["Row", "Walk"], ["Walk"], ["Strength", "Walk"], ["Row", "Walk"], ["Hike"], ["Walk"]];
  return <div className="pva-grid2">
    <section className="pv-card" id="pva-weekplan"><Title right={<button type="button" className="link-btn">Edit</button>}>Weekly plan</Title>
      <div className="pva-week">{days.map((d, i) => <div key={d}><b>{d}</b>{plan[i]!.map((k) => <span key={k} className={`pva-tag k-${k.toLowerCase()}`}>{k}</span>)}</div>)}</div>
      <p className="pva-p small">Your week compares against this; Praxis places these on your Day around your calendar.</p>
    </section>
    <div className="pva-col">
      <section className="pv-card" id="pva-program"><Title right={<button type="button" className="link-btn">Edit</button>}>Training program</Title>
        <ol className="pva-phases"><li className="done"><b>Rebuild</b> · Oct 12 – Nov 15</li><li className="now"><b>Base block</b> · Nov 16 – Jan 24 · week 3 of 8, deload in week 5</li><li><b>Strength peak</b> · Jan 25 – Mar 7</li></ol>
      </section>
      <section className="pv-card" id="pva-typical"><Title>Typical session length</Title><p className="pva-p small">Used when a source leaves the length out.</p>
        <div className="pva-kv">{[["Strength", "50 min"], ["Row", "25 min"], ["Walk", "30 min"], ["Run", "35 min"], ["Hike", "2 h"]].map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
      </section>
    </div>
  </div>;
}

// ---------- sleep ----------

export function SleepSection() {
  const asleep = wobble(28, 448, 458, 30, 11); asleep[21] = 290;
  const hrv = wobble(28, 45, 48, 4, 13); hrv[25] = 31;
  const bed = wobble(28, 23.45, 23.5, 0.35, 17), wake = wobble(28, 7.0, 7.05, 0.25, 19);
  return <>
    <section className="pv-card" id="pva-lastnight">
      <Title>Last night</Title>
      <div className="pva-bigs"><Stat value="7h 30m" label="asleep · goal 7h 30m met" tone="ok" /><Stat value="82" label="Sleep Score" /><Stat value="48 ms" label="overnight HRV · balanced" /><Stat value="11:24 PM → 7:02 AM" label="fell asleep → woke (goals 11:00 PM, 7:00 AM)" /></div>
    </section>
    <section className="pv-card" id="pva-sleepsum">
      <Title right={<span className="pva-note">Last 28 nights</span>}>The last four weeks</Title>
      <div className="pva-stats six"><Stat value="7h 24m" label="a night, 28 nights" /><Stat value="19 of 28" label="nights at 7h 30m or more (68%)" /><Stat value="40m" label="short of your goal, last 7 nights" /><Stat value="78" label="average Sleep Score" /><Stat value="46 ms" label="average HRV · 2 low nights" /><Stat value="±24 min" label="bedtime varies, around 11:31 PM" /></div>
    </section>
    <div className="pva-grid2">
      <section className="pv-card"><Title right={<button type="button" className="link-btn">Edit</button>}>Your sleep goals</Title><div className="pva-kv"><div><span>Asleep</span><b>7h 30m</b></div><div><span>Bedtime</span><b>11:00 PM</b></div><div><span>Wake up</span><b>7:00 AM</b></div></div><p className="pva-p small">A night 90 minutes short makes the next Day lighter and holds Hevy's next weights.</p></section>
      <section className="pv-card"><Title>After hard training days</Title><p className="pva-p small">Nights after a lower-body day, intervals, a hike or 2+ hours of training, against the rest.</p>
        <table className="pva-table"><thead><tr><th /><th>Nights</th><th>Asleep</th><th>HRV</th></tr></thead><tbody><tr><td>After a hard day</td><td>9</td><td>7h 21m</td><td>43 ms</td></tr><tr><td>Other nights</td><td>19</td><td>6h 55m</td><td>47 ms</td></tr></tbody></table></section>
    </div>
    <div className="pva-grid2 two">
      <section className="pv-card"><Title>Time asleep</Title><BarChart values={asleep} labels={NIGHTS28} goal={{ v: 450, label: "Goal 7h 30m" }} warn={(v) => v < 450} fmt={(v) => `${Math.round(v / 60)}h`} max={600} height={220} /></section>
      <section className="pv-card"><Title>Overnight HRV</Title><LineChart series={[{ values: hrv, color: "#2f8f5b", dots: true }]} band={[42, 52]} labels={NIGHTS28} fmt={(v) => `${Math.round(v)}`} height={220} /><p className="pva-p small">The band is your usual range.</p></section>
      <section className="pv-card"><Title>Fell asleep</Title><LineChart series={[{ values: bed, color: "var(--accent)", dots: true }]} goal={{ v: 23, label: "Bedtime goal" }} labels={NIGHTS28} fmt={(v) => clock(v)} min={22} max={24.5} height={190} /></section>
      <section className="pv-card"><Title>Woke up</Title><LineChart series={[{ values: wake, color: "var(--accent)", dots: true }]} goal={{ v: 7, label: "Wake-up goal" }} labels={NIGHTS28} fmt={(v) => clock(v)} min={6} max={8.5} height={190} /></section>
    </div>
    <div className="pva-grid2">
      <section className="pv-card"><Title>By night of the week</Title><p className="pva-p small">Average time asleep by the evening you went to bed. The line is your goal.</p>
        <div className="pva-hbars">{[["Sunday", 462], ["Monday", 455], ["Tuesday", 458], ["Wednesday", 452], ["Thursday", 438], ["Friday", 371], ["Saturday", 470]].map(([d, m]) => (
          <div key={d as string} className="pva-hbar"><span>{(d as string).slice(0, 3)}</span><span className="track"><span className={`fill ${(m as number) < 450 ? "short" : ""}`} style={{ width: `${(((m as number) - 300) / 240) * 100}%` }} /><i style={{ left: `${(150 / 240) * 100}%` }} /></span><b>{hm(m as number)}</b></div>))}</div>
      </section>
      <section className="pv-card"><Title>Sleep, week by week</Title>
        <h5>Time asleep per night</h5><LineChart series={[{ values: wobble(12, 410, 444, 8, 23), color: "var(--accent)", dots: true }]} goal={{ v: 450, label: "Goal" }} labels={WEEKS12} fmt={(v) => hm(v)} height={150} />
        <h5>Sleep Score</h5><LineChart series={[{ values: wobble(12, 72, 79, 3, 29), color: "#7a5bd8", dots: true }]} labels={WEEKS12} height={130} ticks={2} />
        <h5>Overnight HRV</h5><LineChart series={[{ values: wobble(12, 43, 47, 1.5, 31), color: "#2f8f5b", dots: true }]} labels={WEEKS12} height={130} ticks={2} />
      </section>
    </div>
    <section className="pv-card" id="pva-nights"><Title>Night by night</Title>
      <table className="pva-table"><thead><tr><th>Morning</th><th>Fell asleep → woke</th><th>Asleep</th><th>Score</th><th>HRV</th></tr></thead><tbody>
        {[["Fri, Dec 4", "11:24 PM → 7:02 AM", 450, 82, "48 ms · balanced"], ["Thu, Dec 3", "11:41 PM → 7:05 AM", 421, 77, "46 ms · balanced"], ["Wed, Dec 2", "11:18 PM → 6:58 AM", 437, 80, "47 ms · balanced"], ["Tue, Dec 1", "11:52 PM → 7:10 AM", 418, 74, "44 ms · balanced"], ["Mon, Nov 30", "11:09 PM → 7:01 AM", 455, 85, "51 ms · balanced"], ["Sun, Nov 29", "12:01 AM → 8:15 AM", 476, 83, "49 ms · balanced"], ["Sat, Nov 28", "2:10 AM → 7:20 AM", 290, 51, "31 ms · low"]].map(([d, t, m, s, h]) => (
          <tr key={d as string}><td>{d as string}</td><td>{t as string}</td><td className={(m as number) < 450 ? "short" : ""}>{hm(m as number)}</td><td>{s as number}</td><td className={(h as string).includes("low") ? "short" : ""}>{h as string}</td></tr>))}
      </tbody></table></section>
  </>;
}

// ---------- body ----------

const RANGES = ["1 month", "3 months", "6 months", "1 year", "All"] as const;
export function BodySection() {
  const [range, setRange] = useState<(typeof RANGES)[number]>("3 months");
  const daily = wobble(90, 187.5, 181.2, 1.1, 37).map((v, i) => (i % 4 === 3 ? null : v));
  const trend = wobble(90, 187.3, 181.4, 0.15, 41);
  const labels = Array.from({ length: 90 }, (_, i) => (i % 15 === 0 ? new Date(2026, 8, 6 + i).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""));
  return <>
    <div className="pva-row-actions"><Seg items={RANGES} value={range} onChange={setRange} /><span className="pva-note">The line is a 10-day average of morning weigh-ins. Days with only an evening reading use it minus your usual evening gain.</span></div>
    <div className="pva-grid2 wide-left">
      <div className="pva-col">
        <div className="pv-tiles"><Tile2 label="Trend weight" value="181.4 lb" /><Tile2 label="Change over 7 days" value="−0.4 lb" /><Tile2 label="Usual evening gain" value="+1.8 lb" sub="Median over 34 days with both readings" /></div>
        <section className="pv-card" id="pva-weight"><Title>Weight</Title>
          <LineChart series={[{ values: daily, color: "var(--ink-3)", dots: true, width: 0 }, { values: trend, color: "var(--accent)", width: 2.6 }]} goal={{ v: 178, label: "Goal 178 lb by Feb 28" }} labels={labels} fmt={(v) => v.toFixed(0)} height={300} />
          <div className="pva-legend"><span><i className="sw round" style={{ background: "var(--ink-3)" }} />Weigh-ins</span><span><i className="sw" style={{ background: "var(--accent)" }} />Trend</span><span><i className="sw dash" />Goal</span></div>
        </section>
        <section className="pv-card" id="pva-energy"><Title>Calories vs. weight</Title>
          <div className="pva-stats"><Stat value="2,640" label="estimated burn, kcal/day" /><Stat value="2,150" label="eaten, kcal/day" /><Stat value="−0.4 lb" label="trend weight per week" /></div>
          <LineChart series={[{ values: wobble(12, 2580, 2650, 40, 43), color: "#c2752b", name: "burn" }, { values: wobble(12, 2350, 2150, 70, 47), color: "var(--accent)", dots: true }]} labels={WEEKS12} fmt={(v) => `${(v / 1000).toFixed(1)}k`} height={200} />
          <div className="pva-legend"><span><i className="sw" style={{ background: "#c2752b" }} />Estimated burn, from the trend and what you ate</span><span><i className="sw" style={{ background: "var(--accent)" }} />Eaten</span></div>
        </section>
      </div>
      <div className="pva-col">
        <section className="pv-card"><Title right={<button type="button" className="link-btn">Edit</button>}>Weight goal</Title><p className="pva-p"><b>178 lb by Feb 28.</b> At −0.4 lb a week you get there around Feb 18.</p><div className="pva-sbar thin"><div style={{ width: "64%" }} /></div><p className="pva-p small">6.1 of 9.5 lb so far, since Sep 6.</p></section>
        <section className="pv-card"><Title>Withings</Title><p className="pva-p small">Connected · synced 7:05 AM · weigh-ins every hour.</p><button type="button" className="ghost-btn">Import all history</button></section>
        <details className="pv-card pva-details"><summary>Add a weigh-in by hand</summary></details>
        <section className="pv-card"><Title>Recent weigh-ins</Title>
          <table className="pva-table"><tbody>{[["Fri, Dec 4", "7:05 AM", "181.0"], ["Thu, Dec 3", "7:12 AM", "181.6"], ["Wed, Dec 2", "9:40 PM", "183.2 (evening)"], ["Tue, Dec 1", "7:02 AM", "181.2"], ["Mon, Nov 30", "7:20 AM", "182.0"], ["Sun, Nov 29", "8:31 AM", "181.8"], ["Sat, Nov 28", "7:44 AM", "182.4"]].map(([d, t, w]) => <tr key={d}><td>{d}</td><td className="muted">{t}</td><td>{w} lb</td><td className="muted">Withings</td></tr>)}</tbody></table>
        </section>
      </div>
    </div>
  </>;
}
const Tile2 = ({ label, value, sub }: { label: string; value: string; sub?: string }) => <div className="pv-tile"><div className="pv-label">{label}</div><div className="pv-value">{value}</div>{sub && <div className="pv-sub">{sub}</div>}</div>;

// ---------- food ----------

export function FoodSection() {
  const slots: [string, [string, string][]][] = [
    ["Breakfast", [["Overnight oats with berries and Greek yogurt", "420 kcal · 24 g"]]],
    ["Lunch", [["Chicken burrito bowl, extra beans", "640 kcal · 42 g"]]],
    ["Dinner", []], ["Snacks", [["Apple and a handful of almonds", "250 kcal · 6 g"]]],
  ];
  return <>
    <div className="pva-row-actions"><button type="button" className="ghost-btn">← Previous day</button><b className="pva-date">Friday, December 4</b><button type="button" className="ghost-btn" disabled>Next day →</button><span className="pva-note">1,310 kcal · 72 g protein so far</span></div>
    <div className="pva-banner">Describe what you ate in plain words. Calories and protein are estimated from the description; type numbers yourself if you know them. Or use + Log from anywhere.</div>
    <section className="pv-card" id="pva-grocery"><Title right={<button type="button" className="link-btn">Open the cookbook</button>}>From your grocery plan</Title>
      {[["Breakfast", "Overnight oats", "420 kcal · 24 g", "eaten"], ["Lunch", "Chicken burrito bowl", "640 kcal · 42 g", "eaten"], ["Dinner", "Salmon, rice and greens", "690 kcal · 46 g", "open"]].map(([slot, name, n, st]) => (
        <div key={name} className="pva-plan-meal"><span className="pva-kind">{slot}</span><b>{name}</b><span className="muted">{n}</span>
          <span className="pva-btns">{st === "eaten" ? <><span className="pva-done">✓ Eaten</span><button type="button" className="ghost-btn">More of this</button><button type="button" className="ghost-btn">Not again</button></> : <><button type="button" className="primary">Ate it</button><button type="button" className="ghost-btn">Skipped</button></>}</span></div>
      ))}
      <p className="pva-p small">More of this, Not again and Skipped go to the menu task, so the grocery plan brings favourites back.</p>
    </section>
    <div className="pva-meals">
      {slots.map(([slot, items]) => (
        <section key={slot} className="pv-card"><Title right={<span className="pva-note">{items.length ? items.map((x) => x[1].split(" ·")[0]).join(" + ") : ""}</span>}>{slot}</Title>
          {items.map(([d, n]) => <div key={d} className="pva-meal"><span>{d}</span><b>{n}</b></div>)}
          <div className="pva-form"><input placeholder={`What did you have for ${slot.toLowerCase()}?`} /><button type="button" className="ghost-btn">Add</button></div>
        </section>
      ))}
    </div>
    <section className="pv-card"><Title>Calories and protein, last 14 days</Title>
      <BarChart values={wobble(14, 2250, 2150, 180, 53).map((v, i) => (i === 13 ? 1310 : v))} labels={NIGHTS28.slice(14)} goal={{ v: 2200, label: "About 2,200 to lose 0.5 lb a week" }} max={2800} fmt={(v) => Math.round(v).toLocaleString("en-US")} partialLast height={190} />
      <p className="pva-p small">Protein averaged 150 g a day (goal 160 g).</p>
    </section>
  </>;
}

// ---------- reading ----------

export function ReadingSection() {
  const [open, setOpen] = useState<number | null>(10);
  const r = HABITS[3]!;
  return <>
    <div className="pva-row-actions"><button type="button" className="primary">Add a book</button><button type="button" className="ghost-btn">Refresh from Todoist</button><span className="pva-note">The habit is the sessions; the plan is the books. Finishing a book is ticking its task, here or in Todoist.</span></div>
    <div className="pva-grid2">
      <div className="pva-col">
        <section className="pv-card pva-habit-today open"><div className="pva-kind">Reading</div><h4>Reading</h4>
          <p className="pva-cue"><b>If:</b> {r.cue}<br /><b>Then:</b> {r.full} min, or at least {r.min}</p>
          <div className="pva-btns"><button type="button" className="primary">Did it ({r.full} min)</button><button type="button" className="ghost-btn">Minimum ({r.min} min)</button></div>
        </section>
        <section className="pv-card"><Title>The habit</Title>
          <div className="pva-strength"><div className="pva-strength-head"><b>Reading</b><span className="stage building">Building</span><span className="pct">27%</span><span className="pva-p small">19 repetitions · next milestone 20</span></div>
            <div className="pva-sbar"><div style={{ width: "27%" }} /><i style={{ left: "25%" }} /><i style={{ left: "60%" }} /><i className="goal" style={{ left: "90%" }} /></div>
            <div className="pva-strength-foot"><span className="pva-p small">4 sessions this week · 63 in all · last Thu Dec 3</span><Dots days={pattern(r.dots)} /></div></div>
        </section>
        <section className="pv-card" id="pva-now"><Title>Now reading · Round 10 of 14</Title>
          {[["Fiction", "The Left Hand of Darkness", "Finish by Sun Dec 13 · 9 days left", ""], ["Non-fiction", "Thinking in Systems", "Finish by Sun Dec 13 · 9 days left", "Meadows"]].map(([t, title, by, note]) => (
            <div key={title} className="pva-book"><span className={`pva-tag b-${t!.toLowerCase()}`}>{t}</span><div><b>{title}</b>{note && <span className="muted"> · {note}</span>}<div className="pva-p small">{by}</div></div><span className="pva-btns"><button type="button" className="link-btn">Notes</button><button type="button" className="link-btn">Edit</button><button type="button" className="ghost-btn">Finished</button></span></div>
          ))}
          <h5>Also reading</h5>
          <div className="pva-book"><span className="pva-tag b-poetry">Poetry</span><div><b>Devotions</b><span className="muted"> · Mary Oliver</span><div className="pva-p small">No finish-by date</div></div><span className="pva-btns"><button type="button" className="link-btn">Notes</button><button type="button" className="link-btn">Edit</button><button type="button" className="ghost-btn">Finished</button></span></div>
          <p className="pva-p small">Up next: Middlemarch + The Body Keeps the Score, from Dec 14.</p>
        </section>
        <section className="pv-card" id="pva-keepline"><Title>A line worth keeping?</Title>
          <div className="pva-form"><select defaultValue="The Left Hand of Darkness"><option>The Left Hand of Darkness</option><option>Thinking in Systems</option><option>Devotions</option></select><input className="short" placeholder="Page" /></div>
          <textarea className="pva-textarea" rows={3} placeholder="The passage, in the book's words" />
          <div className="pva-form"><span className="pva-p small">Goes into the book's note in your Obsidian vault, under Passages, with the page and the day.</span><button type="button" className="primary">Keep it</button></div>
        </section>
      </div>
      <section className="pv-card" id="pva-plan"><Title>The plan</Title>
        <p className="pva-p small">18 of 28 books finished · 9 of 14 rounds · ends June 2027</p>
        <div className="pva-sbar thin"><div style={{ width: "64%" }} /></div>
        <input className="pva-search" placeholder="Search the plan: a title, a series or a theme" />
        <p className="pva-p small pva-ok">✓ Moved Round 11 a week later; the rounds after it moved too.</p>
        <ol className="pva-rounds">
          {[[8, "done", "Piranesi + Atomic Habits", "Nov 2 → Nov 15"], [9, "done", "Stoner + Four Thousand Weeks", "Nov 16 → Nov 29"], [10, "now", "The Left Hand of Darkness + Thinking in Systems", "Now · Nov 30 → Dec 13"], [11, "next", "Middlemarch + The Body Keeps the Score", "Next · Dec 14 → Jan 3 · winter"], [12, "", "The Remains of the Day + Range", "Jan 4 → Jan 17"], [13, "", "Gilead + Deep Work", "Jan 18 → Jan 31"], [14, "", "Anna Karenina", "Feb 1 → Mar 14 · long one"]].map(([n, st, books, when]) => (
            <li key={n as number} className={`${st as string}${open === n ? " open" : ""}`}><span className="n">{st === "done" ? "✓" : (n as number)}</span>
              <div><button type="button" className="round-head" onClick={() => setOpen(open === n ? null : (n as number))} disabled={st === "done"}><b>{books as string}</b><span>{when as string}</span></button>
                {open === n && <div className="pva-roundtools"><button type="button" className="ghost-btn">Start it today</button><button type="button" className="ghost-btn">A week later</button><button type="button" className="ghost-btn">Add a book to this round</button><button type="button" className="ghost-btn">New round after it</button><button type="button" className="link-btn">Edit</button></div>}</div></li>
          ))}
        </ol>
        <button type="button" className="link-btn">Show all 14 rounds</button>
        <h5>Finished this year</h5>
        <ul className="pva-finished">{[["Stoner", "Nov 27"], ["Four Thousand Weeks", "Nov 22"], ["Piranesi", "Nov 13"], ["Atomic Habits", "Nov 9"], ["The Dispossessed", "Oct 30"], ["Range", "Oct 18"], ["Klara and the Sun", "Oct 5"]].map(([t, d]) => <li key={t}>{t} <span className="muted">· {d}</span></li>)}</ul>
        <p className="pva-p small">Click a round to change it. Changed the list in Todoist? <button type="button" className="link-btn">Tidy the plan</button> to put the round numbers, pairings and dates back in step.</p>
      </section>
    </div>
  </>;
}
