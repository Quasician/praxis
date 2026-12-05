// Preview: small SVG charts in Praxis's look, standing in for the charts on Arete's screens (Arete draws them with
// ECharts). Same data, same reading: lines over time, bars against a goal, a band for "usual".

import { useLayoutEffect, useRef, useState } from "react";

/** The chart is drawn at the width it's shown at, so its text stays the same size in a wide card and a narrow one. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(640);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(200, el.clientWidth)));
    ro.observe(el); setW(Math.max(200, el.clientWidth));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
type Fmt = (v: number) => string;

export interface Series { values: (number | null)[]; color?: string; dashed?: boolean; dots?: boolean; area?: boolean; width?: number; name?: string }

/** Lines over time, with an optional goal line, a shaded "usual" band, and labels on a few x positions. */
export function LineChart({ series, labels, height = 200, fmt = (v) => String(Math.round(v)), goal, band, min, max, invert, ticks = 4 }: {
  series: Series[]; labels: string[]; height?: number; fmt?: Fmt; goal?: { v: number; label: string }; band?: [number, number];
  min?: number; max?: number; invert?: boolean; ticks?: number;
}) {
  const [box, W] = useWidth();
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null)).concat(goal ? [goal.v] : [], band ?? []);
  let lo = min ?? Math.min(...all), hi = max ?? Math.max(...all);
  if (min === undefined || max === undefined) { const pad = (hi - lo || 1) * 0.12; if (min === undefined) lo -= pad; if (max === undefined) hi += pad; }
  const L = 54, R = 14, T = 12, B = 26, H = height;
  const n = Math.max(1, ...series.map((s) => s.values.length)) - 1 || 1;
  const x = (i: number) => L + (i / n) * (W - L - R);
  const y = (v: number) => { const t = (v - lo) / (hi - lo || 1); return invert ? T + t * (H - T - B) : H - B - t * (H - T - B); };
  const tickVals = Array.from({ length: ticks + 1 }, (_, i) => lo + ((hi - lo) * i) / ticks);
  const every = Math.max(1, Math.ceil(labels.length / 7));
  return (
    <div ref={box} className="pva-chart-box"><svg className="pva-chart" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img">
      {tickVals.map((v, i) => <g key={i}><line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="ax" x={L - 8} y={y(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
      {band && <rect className="band" x={L} width={W - L - R} y={Math.min(y(band[0]), y(band[1]))} height={Math.abs(y(band[0]) - y(band[1]))} />}
      {goal && <g><line className="goal" x1={L} x2={W - R} y1={y(goal.v)} y2={y(goal.v)} /><text className="goal-t" x={W - R} y={y(goal.v) - 5} textAnchor="end">{goal.label}</text></g>}
      {series.map((s, si) => {
        const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)] as const));
        const segs: string[] = []; let cur = "";
        pts.forEach((p) => { if (!p) { if (cur) segs.push(cur); cur = ""; } else cur += `${cur ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; });
        if (cur) segs.push(cur);
        const first = pts.findIndex(Boolean), last = pts.length - 1 - [...pts].reverse().findIndex(Boolean);
        return <g key={si} style={{ color: s.color || "var(--accent)" }}>
          {s.area && first >= 0 && <path className="area" d={`${segs.join("")}L${x(last)} ${H - B}L${x(first)} ${H - B}Z`} />}
          {!s.dots || s.width !== 0 ? segs.map((d, i) => <path key={i} className="ln" d={d} strokeWidth={s.width ?? 2.2} strokeDasharray={s.dashed ? "5 5" : undefined} />) : null}
          {s.dots && pts.map((p, i) => p && <circle key={i} className="pt" cx={p[0]} cy={p[1]} r={3.2} />)}
        </g>;
      })}
      {labels.map((l, i) => (i % every === 0 || i === labels.length - 1) && l ? <text key={i} className="ax" x={x(i)} y={H - 6} textAnchor="middle">{l}</text> : null)}
    </svg></div>
  );
}

/** Bars over time against a goal; bars under the goal (or flagged) in the warm colour. */
export function BarChart({ values, labels, height = 200, fmt = (v) => String(Math.round(v)), goal, warn, max, color, partialLast }: {
  values: number[]; labels: string[]; height?: number; fmt?: Fmt; goal?: { v: number; label: string }; warn?: (v: number, i: number) => boolean;
  max?: number; color?: string; partialLast?: boolean;
}) {
  const [box, W] = useWidth();
  const hi = max ?? Math.max(...values, goal?.v ?? 0) * 1.12;
  const L = 54, R = 14, T = 12, B = 26, H = height;
  const bw = (W - L - R) / values.length;
  const y = (v: number) => H - B - (v / (hi || 1)) * (H - T - B);
  const ticks = [0, hi / 4, hi / 2, (3 * hi) / 4, hi];
  const every = Math.max(1, Math.ceil(labels.length / 8));
  return (
    <div ref={box} className="pva-chart-box"><svg className="pva-chart" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img">
      {ticks.map((v, i) => <g key={i}><line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="ax" x={L - 8} y={y(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
      {values.map((v, i) => (
        <rect key={i} className={`bar${warn?.(v, i) ? " warn" : ""}${partialLast && i === values.length - 1 ? " partial" : ""}`} style={color ? { fill: color } : undefined}
          x={L + i * bw + bw * 0.16} width={bw * 0.68} y={y(v)} height={Math.max(0, H - B - y(v))} rx={3} />
      ))}
      {goal && <g><line className="goal" x1={L} x2={W - R} y1={y(goal.v)} y2={y(goal.v)} /><text className="goal-t" x={W - R} y={y(goal.v) - 5} textAnchor="end">{goal.label}</text></g>}
      {labels.map((l, i) => (i % every === 0 || i === labels.length - 1) && l ? <text key={i} className="ax" x={L + i * bw + bw / 2} y={H - 6} textAnchor="middle">{l}</text> : null)}
    </svg></div>
  );
}

/** A day-by-day row of dots: done, minimum, missed, not planned, today. */
export function Dots({ days }: { days: ("full" | "minimum" | "miss" | "off" | "extra" | "pending")[] }) {
  return <div className="pva-dots" aria-label="Last 28 days">{days.map((d, i) => <span key={i} className={`dot ${d}`} />)}</div>;
}

/** Deterministic made-up numbers: a wobble around a path. */
export function wobble(n: number, from: number, to: number, amp: number, seed = 1): number[] {
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 - 0.5; };
  return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / Math.max(1, n - 1) + rnd() * 2 * amp);
}
