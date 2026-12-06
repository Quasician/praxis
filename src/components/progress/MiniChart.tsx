// The small charts on Progress's tiles: bars (one a day) or a line, with an optional goal line, drawn in Praxis's own
// colours. Hovering a day names it and its value in the readout above the chart (the tile's caption otherwise).
import { useState, type ReactNode } from "react";
import type { Point } from "../../domain/progressOverview";

interface Props {
  points: Point[];
  kind: "bars" | "line";
  /** What the readout says for a point (only called for points with a value). */
  say: (value: number) => string;
  /** The line marking a goal, in the points' units. */
  goal?: number | null;
  /** Fixed ends of the value axis; by default the data's own range (bars always start at zero). */
  min?: number;
  max?: number;
  /** Days drawn in the stronger colour (hard training days, nights at the goal). */
  strong?: (p: Point) => boolean;
  /** What the readout says while nothing is hovered. */
  caption: ReactNode;
  label: string;
}

const W = 300, H = 64;
const dayName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function MiniChart({ points, kind, say, goal = null, min, max, strong, caption, label }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  const lo = kind === "bars" ? 0 : (min ?? Math.min(...values, ...(goal !== null ? [goal] : [])));
  const hiRaw = max ?? Math.max(...values, ...(goal !== null ? [goal] : []));
  const pad = kind === "line" ? Math.max((hiRaw - lo) * 0.12, 0.5) : 0;
  const bottom = kind === "line" && min === undefined ? lo - pad : lo, top = hiRaw + pad;
  const y = (v: number) => H - ((v - bottom) / Math.max(top - bottom, 1e-9)) * H;
  const at = hover === null ? null : points[hover] ?? null;

  return (
    <div className="pvo-chart" onMouseLeave={() => setHover(null)}>
      <div className="pvo-readout" aria-live="polite">
        {at ? <><b>{dayName(at.date)}</b> {at.value === null ? "nothing" : say(at.value)}</> : caption}
      </div>
      <div className="pvo-plot" role="img" aria-label={label}>
        {kind === "bars" ? (
          <div className="pvo-bars">
            {points.map((p, i) => (
              <div key={p.date} className={`pvo-bar${hover === i ? " on" : ""}`} onMouseEnter={() => setHover(i)}>
                {p.value !== null && <i className={strong?.(p) ? "strong" : ""} style={{ height: `${Math.max(4, (p.value / Math.max(top, 1e-9)) * 100)}%` }} />}
              </div>
            ))}
          </div>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="pvo-svg">
            <path className="pvo-line" vectorEffect="non-scaling-stroke" d={linePath(points, y)} />
          </svg>
        )}
        {goal !== null && goal >= bottom && goal <= top && (
          <div className="pvo-goal" style={{ top: `${(y(goal) / H) * 100}%` }} />
        )}
        {kind === "line" && (
          <div className="pvo-hits">
            {points.map((p, i) => <span key={p.date} onMouseEnter={() => setHover(i)} />)}
          </div>
        )}
        {kind === "line" && at?.value != null && hover !== null && (
          <span className="pvo-dot" style={{ left: `${(hover / Math.max(points.length - 1, 1)) * 100}%`, top: `${(y(at.value) / H) * 100}%` }} />
        )}
      </div>
    </div>
  );
}

/** The line through the points that have a value; a gap of missing days is bridged, as the trend itself is. */
function linePath(points: Point[], y: (v: number) => number): string {
  const n = Math.max(points.length - 1, 1);
  return points
    .flatMap((p, i) => (p.value === null ? [] : [`${((i / n) * W).toFixed(1)},${y(p.value).toFixed(1)}`]))
    .map((xy, i) => `${i ? "L" : "M"}${xy}`)
    .join(" ");
}
