// The pieces Progress's sections are built from, in Praxis's own look: a head with the section's range, a row of
// numbers, chart cards, plain tables, and the goals panel that sits apart at the foot of a section. Every section reads
// the same way: what stands out first, then the charts, then the detail, then what you can change.
import type { ReactNode } from "react";

export function SectionHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="pvs-head">
      <div>
        <h2>{title}</h2>
        {sub ? <p>{sub}</p> : null}
      </div>
      {children ? <div className="pvs-head-tools">{children}</div> : null}
    </header>
  );
}

/** A choice of a few, like the range a section shows. */
export function Segmented<T extends string | number>({ options, value, onChange, label }: { options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="pvs-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={String(o.value)} className={o.value === value ? "on" : ""} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** A row of headline numbers. */
export function Stats({ children, id }: { children: ReactNode; id?: string }) {
  return <div className="pvs-stats" id={id}>{children}</div>;
}
export function Stat({ value, label, tone, hint }: { value: ReactNode; label: ReactNode; tone?: "ok" | "warn" | undefined; hint?: string | undefined }) {
  return (
    <div className={`pvs-stat${tone ? ` ${tone}` : ""}`} title={hint}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

/** A card holding a chart (or any one view): its title, a line on how to read it, then the chart. */
export function ChartCard({ title, how, children, wide, id, tools }: { title: string; how?: ReactNode; children: ReactNode; wide?: boolean; id?: string; tools?: ReactNode }) {
  return (
    <section className={`pvs-card${wide ? " wide" : ""}`} id={id}>
      <header><h3>{title}</h3>{tools}</header>
      {how ? <p className="pvs-how">{how}</p> : null}
      {children}
    </section>
  );
}

export function Grid({ children }: { children: ReactNode }) {
  return <div className="pvs-grid">{children}</div>;
}

/** Something to say instead of a chart (no data yet), with what to do about it. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="pvs-empty">{children}</p>;
}

/**
 * The goals panel: everything you can set for this section, apart from the charts and the numbers, at the foot of the
 * section. A Goals link in the head scrolls to it.
 */
export function GoalsPanel({ id, title = "Your goals", sub, children }: { id: string; title?: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <section className="pvs-goals" id={id} aria-label={title}>
      <header><h3>{title}</h3>{sub ? <p>{sub}</p> : null}</header>
      {children}
    </section>
  );
}

/** One goal: what it is, its control, and how you've done against it. */
export function GoalRow({ label, control, done, of, what, id }: { label: string; control: ReactNode; done?: number; of?: number; what?: string; id?: string }) {
  const has = of !== undefined && of > 0 && done !== undefined;
  return (
    <div className="pvs-goal" id={id}>
      <span className="pvs-goal-label">{label}</span>
      <span className="pvs-goal-control">{control}</span>
      {has ? (
        <span className="pvs-goal-progress">
          <span className="pvs-meter"><i style={{ width: `${(done / of) * 100}%` }} /></span>
          <span>{done} of {of} {what}</span>
        </span>
      ) : <span />}
    </div>
  );
}

export const toGoals = (id: string) => () => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** The head's link to the goals panel. */
export function GoalsLink({ to, children = "Goals" }: { to: string; children?: ReactNode }) {
  return <button type="button" className="pvs-goals-link" onClick={toGoals(to)}>{children}</button>;
}

/** Bars for counts (books a month, sessions a week): the count over each bar, a label under it, the latest in the stronger colour. */
export function CountBars({ items, label, name, height = 120, every = 1, goal, say = String }: { items: { key: string; n: number }[]; label: (key: string) => string; name: string; height?: number; every?: number; goal?: number | null | undefined; say?: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.n), goal ?? 0);
  return (
    <div className="pvs-cbars" role="img" aria-label={name} style={{ height }}>
      {items.map((i, k) => (
        <div key={i.key} className="pvs-cbar" title={`${label(i.key)}: ${say(i.n)}`}>
          {items.length <= 16 && <span className="pvs-cbar-n">{i.n ? say(i.n) : ""}</span>}
          <span className="pvs-cbar-col"><i className={`${k === items.length - 1 ? "now" : ""}${goal && i.n >= goal ? " met" : ""}`} style={{ height: i.n ? `${(i.n / max) * 100}%` : 0 }} />
            {goal ? <em className="pvs-cbar-goal" style={{ bottom: `${(goal / max) * 100}%` }} /> : null}</span>
          <span className="pvs-cbar-x">{(items.length - 1 - k) % every === 0 ? label(i.key) : "\u00a0"}</span>
        </div>
      ))}
    </div>
  );
}
