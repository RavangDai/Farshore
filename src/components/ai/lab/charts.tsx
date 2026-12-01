"use client";
/**
 * Small SVG charts for the AI Lab, drawn in pixel space so text stays crisp.
 * Thin marks, rounded data ends on the baseline, a recessive grid, a legend
 * for two or more series and direct labels where they fit, and a hover
 * tooltip on every mark. Colours come from the difficulty palette below
 * (validated for the dark glass surface); every series also has its own
 * marker shape, so colour is never the only cue.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Difficulty } from "../../../lib/arcade/arcade";

export const SERIES: Record<Difficulty, { color: string; shape: Shape; label: string }> = {
  easy: { color: "#27a58f", shape: "circle", label: "Easy" },
  normal: { color: "#c29130", shape: "diamond", label: "Medium" },
  hard: { color: "#dc5866", shape: "square", label: "Hard" },
};
export type Shape = "circle" | "diamond" | "square";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null), [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    setW(Math.round(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Marker({ shape, x, y, r = 4.5, color, ring = "var(--lab-surface)" }: { shape: Shape; x: number; y: number; r?: number; color: string; ring?: string }) {
  const common = { fill: color, stroke: ring, strokeWidth: 2 };
  if (shape === "square") return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.5} {...common} />;
  if (shape === "diamond") return <path d={`M${x} ${y - r * 1.25}L${x + r * 1.25} ${y}L${x} ${y + r * 1.25}L${x - r * 1.25} ${y}Z`} {...common} />;
  return <circle cx={x} cy={y} r={r} {...common} />;
}

export function LegendKey({ shape, color, children }: { shape: Shape; color: string; children: ReactNode }) {
  return <span className="lab-key"><svg width="14" height="14" aria-hidden="true"><Marker shape={shape} x={7} y={7} r={4.5} color={color} ring="transparent" /></svg>{children}</span>;
}

/** Round numbers for an axis from `min` (zero unless a fitted axis asks otherwise). */
function ticks(max: number, count = 4, min = 0) {
  if (max <= min) return [min, min + 1];
  const raw = (max - min) / count, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
  const bottom = Math.floor(min / step) * step, top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => +(bottom + i * step).toFixed(6));
}

type Tip = { x: number; y: number; body: ReactNode } | null;
function Tooltip({ tip, width }: { tip: Tip; width: number }) {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x, 70), width - 70);
  return <div className="lab-tip" style={{ left, top: tip.y } as CSSProperties} role="tooltip">{tip.body}</div>;
}

export type LineSeries = { id: string; label: string; color: string; shape: Shape; points: { x: number; y: number; note?: string }[] };

/** Values over runs, one line per series. x is the run number; y starts at zero. */
export function LineChart({ series, height = 220, yLabel, xLabel, format = v => `${Math.round(v)}`, fit = false, xNames }: { series: LineSeries[]; height?: number; yLabel: string; xLabel: string; format?: (v: number) => string;
  /** Fit the value axis to the data instead of starting at zero: for curves whose change, not size, is the point. */
  fit?: boolean;
  /** Names for the x positions, in place of the numbers. */
  xNames?: Record<number, string>;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(), [hover, setHover] = useState<number | null>(null);
  const pad = { l: 44, r: series.length > 1 && series.length <= 4 ? 64 : 16, t: 12, b: 34 };
  const xs = [...new Set(series.flatMap(s => s.points.map(p => p.x)))].sort((a, b) => a - b);
  const ys = series.flatMap(s => s.points.map(p => p.y));
  const maxX = Math.max(1, ...xs), minX = Math.min(maxX, ...xs), maxY = Math.max(fit ? -Infinity : 1, ...ys), minY = fit ? Math.min(...ys) : 0;
  // A fitted axis leaves a little room below the lowest value, but never dips below zero for values that cannot.
  const floor = fit ? Math.max(minY >= 0 ? 0 : -Infinity, minY - (maxY - minY || Math.abs(maxY) || 1) * 0.12) : 0;
  const yt = ticks(maxY, 4, floor), bottom = yt[0], top = yt[yt.length - 1], iw = Math.max(10, width - pad.l - pad.r), ih = height - pad.t - pad.b;
  const X = (x: number) => pad.l + (maxX === minX ? iw / 2 : ((x - minX) / (maxX - minX)) * iw), Y = (y: number) => pad.t + ih - ((y - bottom) / (top - bottom || 1)) * ih;
  const xTicks = xs.length <= 12 ? xs : xs.filter((_, i) => i % Math.ceil(xs.length / 10) === 0);
  // Direct labels at the line ends, pushed apart where lines end close together.
  const labelY = new Map<string, number>();
  {
    const ends = series.map(s => ({ id: s.id, y: Y([...s.points].sort((a, b) => a.x - b.x).at(-1)?.y ?? 0) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
    for (const e of ends) labelY.set(e.id, e.y);
  }
  const at = hover === null ? null : xs.reduce((best, x) => (Math.abs(X(x) - hover) < Math.abs(X(best) - hover) ? x : best), xs[0]);
  const tip: Tip = at === null ? null : { x: X(at), y: pad.t, body: <><b>{xNames?.[at] ?? `${xLabel} ${at}`}</b>{series.map(s => { const p = s.points.find(q => q.x === at); return p ? <span key={s.id}><LegendKey shape={s.shape} color={s.color}>{s.label}</LegendKey><em>{format(p.y)}</em>{p.note && <small>{p.note}</small>}</span> : null; })}</> };
  return <div ref={ref} className="lab-chart" style={{ height }}>
    {width > 0 && <svg width={width} height={height} role="img" aria-label={`${yLabel} by ${xLabel.toLowerCase()}`} onPointerMove={e => setHover(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setHover(null)}>
      {yt.map(v => <g key={v}><line x1={pad.l} x2={pad.l + iw} y1={Y(v)} y2={Y(v)} className="lab-grid" /><text x={pad.l - 8} y={Y(v)} className="lab-axis" textAnchor="end" dominantBaseline="middle">{format(v)}</text></g>)}
      {xTicks.map(x => <text key={x} x={X(x)} y={height - pad.b + 16} className="lab-axis" textAnchor="middle">{xNames?.[x] ?? x}</text>)}
      {!xNames && <text x={pad.l + iw / 2} y={height - 4} className="lab-axis-title" textAnchor="middle">{xLabel}</text>}
      <text x={12} y={pad.t + ih / 2} className="lab-axis-title" textAnchor="middle" transform={`rotate(-90 12 ${pad.t + ih / 2})`}>{yLabel}</text>
      {at !== null && <line x1={X(at)} x2={X(at)} y1={pad.t} y2={pad.t + ih} className="lab-cross" />}
      {series.map(s => {
        const pts = [...s.points].sort((a, b) => a.x - b.x);
        const last = pts[pts.length - 1];
        return <g key={s.id}>
          {pts.length > 1 && <polyline points={pts.map(p => `${X(p.x)},${Y(p.y)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
          {pts.map(p => <Marker key={p.x} shape={s.shape} x={X(p.x)} y={Y(p.y)} color={s.color} r={p.x === at ? 5.5 : 4} />)}
          {series.length > 1 && series.length <= 4 && last && <text x={X(last.x) + 10} y={labelY.get(s.id) ?? Y(last.y)} className="lab-direct" dominantBaseline="middle">{s.label}</text>}
        </g>;
      })}
    </svg>}
    <Tooltip tip={tip} width={width} />
  </div>;
}

export type Bar = { id: string; label: string; value: number | null; color: string; shape: Shape; valueLabel: string; note?: string };

/** One bar per category, valued from zero; a missing value is drawn as an empty slot, not as zero. */
export function BarChart({ bars, height = 220, yLabel, format = v => `${Math.round(v)}` }: { bars: Bar[]; height?: number; yLabel: string; format?: (v: number) => string }) {
  const [ref, width] = useWidth<HTMLDivElement>(), [hover, setHover] = useState<string | null>(null);
  const pad = { l: 44, r: 12, t: 22, b: 30 };
  const maxY = Math.max(1, ...bars.map(b => b.value ?? 0)), yt = ticks(maxY), top = yt[yt.length - 1];
  const iw = Math.max(10, width - pad.l - pad.r), ih = height - pad.t - pad.b, slot = iw / Math.max(1, bars.length), bw = Math.min(64, slot * 0.56);
  const Y = (y: number) => pad.t + ih - (y / top) * ih;
  const h = bars.find(b => b.id === hover);
  const tip: Tip = h && h.value !== null ? { x: pad.l + slot * bars.indexOf(h) + slot / 2, y: Y(h.value) - 6, body: <><b>{h.label}</b><span><em>{h.valueLabel}</em></span>{h.note && <small>{h.note}</small>}</> } : null;
  return <div ref={ref} className="lab-chart" style={{ height }}>
    {width > 0 && <svg width={width} height={height} role="img" aria-label={`${yLabel} by difficulty`}>
      {yt.map(v => <g key={v}><line x1={pad.l} x2={pad.l + iw} y1={Y(v)} y2={Y(v)} className="lab-grid" /><text x={pad.l - 8} y={Y(v)} className="lab-axis" textAnchor="end" dominantBaseline="middle">{format(v)}</text></g>)}
      <text x={12} y={pad.t + ih / 2} className="lab-axis-title" textAnchor="middle" transform={`rotate(-90 12 ${pad.t + ih / 2})`}>{yLabel}</text>
      {bars.map((b, i) => {
        const cx = pad.l + slot * i + slot / 2, y = b.value === null ? pad.t + ih : Y(b.value), hgt = pad.t + ih - y;
        const r = Math.min(4, hgt);
        return <g key={b.id} onPointerEnter={() => setHover(b.id)} onPointerLeave={() => setHover(null)}>
          <rect x={cx - slot / 2} y={pad.t} width={slot} height={ih} fill="transparent" />
          {b.value === null
            ? <rect x={cx - bw / 2} y={pad.t + ih - 26} width={bw} height={26} rx={4} className="lab-empty-bar" />
            : <path d={`M${cx - bw / 2} ${pad.t + ih}V${y + r}Q${cx - bw / 2} ${y} ${cx - bw / 2 + r} ${y}H${cx + bw / 2 - r}Q${cx + bw / 2} ${y} ${cx + bw / 2} ${y + r}V${pad.t + ih}Z`} fill={b.color} opacity={hover && hover !== b.id ? 0.55 : 1} />}
          <text x={cx} y={b.value === null ? pad.t + ih - 32 : y - 7} className="lab-value" textAnchor="middle">{b.value === null ? "no runs" : b.valueLabel}</text>
          <text x={cx} y={height - pad.b + 18} className="lab-axis lab-axis-cat" textAnchor="middle">{b.label}</text>
        </g>;
      })}
      <line x1={pad.l} x2={pad.l + iw} y1={pad.t + ih} y2={pad.t + ih} className="lab-base" />
    </svg>}
    <Tooltip tip={tip} width={width} />
  </div>;
}

/** Horizontal bars for a ranked list: the rival's candidate scores, or how often each action was played. */
export function HBars({ rows, format = v => `${v}`, label }: { rows: { id: string; label: string; value: number; chosen?: boolean; muted?: boolean; note?: string }[]; format?: (v: number) => string; label: string }) {
  const shown = rows.filter(r => !r.muted), max = Math.max(1e-9, ...shown.map(r => r.value)), min = Math.min(0, ...shown.map(r => r.value));
  return <ul className="lab-hbars" aria-label={label}>
    {rows.map(r => <li key={r.id} data-chosen={r.chosen || undefined} data-muted={r.muted || undefined} title={r.note}>
      <span className="lab-hbar-name">{r.label}</span>
      <span className="lab-hbar-track" aria-hidden="true"><i style={{ width: r.muted ? "0%" : `${Math.max(2, ((r.value - min) / (max - min || 1)) * 100)}%` }} /></span>
      <span className="lab-hbar-value">{r.muted ? "withheld" : format(r.value)}</span>
    </li>)}
  </ul>;
}

const OUTCOME_TONE: Record<string, string> = { hit: "bad", dodged: "good", blocked: "good", correct: "ai", wrong: "muted", expired: "muted", scored: "bad" };
export const outcomeTone = (o?: string) => (o ? OUTCOME_TONE[o] ?? "muted" : "pending");

/** The run as a strip: one mark per decision at its game time. Arrow keys step through them. */
export function Timeline({ items, duration, selected, onSelect, label }: { items: { id: string; at: number; outcome?: string; title: string }[]; duration: number; selected: number; onSelect: (i: number) => void; label: string }) {
  const end = Math.max(duration, items.at(-1)?.at ?? 0, 1);
  return <div className="lab-timeline" role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={items.length} aria-valuenow={selected + 1} aria-valuetext={items[selected]?.title}
    onKeyDown={e => { if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); onSelect(Math.min(items.length - 1, selected + 1)); } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); onSelect(Math.max(0, selected - 1)); } else if (e.key === "Home") onSelect(0); else if (e.key === "End") onSelect(items.length - 1); }}>
    <span className="lab-timeline-track" aria-hidden="true" />
    {items.map((it, i) => <button key={it.id} type="button" tabIndex={-1} className="lab-tick" data-tone={outcomeTone(it.outcome)} data-selected={i === selected || undefined} style={{ left: `${(it.at / end) * 100}%` }} title={it.title} aria-label={it.title} onClick={() => onSelect(i)} />)}
    <span className="lab-timeline-end" aria-hidden="true">{Math.round(end / 1000)} s</span>
  </div>;
}

/** Where the player spent the run: lanes as a row of cells, a board as a grid, darker gold for more. */
export function Heatmap({ heat }: { heat: { kind: "lanes"; labels: string[]; values: number[]; unit: "ms" | "misses"; title: string } | { kind: "grid"; w: number; h: number; values: number[]; title: string } }) {
  const max = Math.max(1, ...heat.values), total = heat.values.reduce((a, b) => a + b, 0) || 1;
  if (heat.kind === "lanes") return <div className="lab-heat-lanes" role="img" aria-label={`${heat.title}: ${heat.labels.map((l, i) => `${l} ${heat.unit === "ms" ? `${Math.round((heat.values[i] / total) * 100)}%` : heat.values[i]}`).join(", ")}`}>
    {heat.labels.map((l, i) => <span key={l} style={{ "--a": (0.08 + 0.82 * (heat.values[i] / max)).toFixed(3) } as CSSProperties}><b>{heat.unit === "ms" ? `${Math.round((heat.values[i] / total) * 100)}%` : heat.values[i]}</b><small>{l}</small></span>)}
  </div>;
  return <div className="lab-heat-grid" role="img" aria-label={`${heat.title}: ${heat.values.filter(v => v > 0).length} cells visited`} style={{ gridTemplateColumns: `repeat(${heat.w}, 1fr)`, aspectRatio: `${heat.w} / ${heat.h}` } as CSSProperties}>
    {heat.values.map((v, i) => <i key={i} style={{ "--a": v ? (0.15 + 0.8 * (v / max)).toFixed(3) : "0" } as CSSProperties} />)}
  </div>;
}
