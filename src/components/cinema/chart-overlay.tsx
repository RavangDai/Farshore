"use client";
import { useMemo, type CSSProperties } from "react";
import { MAP_DETAIL, chartGeometry } from "../../lib/cinema/detail-layers";
import { MAP_ART, ROUTE_PATH } from "../../lib/cinema/map-layout";

const VIEW = `0 0 ${MAP_ART.width} ${MAP_ART.height}`;

/**
 * The faint nautical chart laid over the painted sea: a portolan's wind rose
 * with its web of rhumb lines, depth contours around every island and the
 * whirlpool's deep, and soundings across the open water. Static SVG (drawn
 * once, no per-frame cost, so it stays on every tier and in reduced motion),
 * lying on the sea plane in the painting's perspective, kept off the painted
 * land and the Veil by a feathered mask, and blended softly into the water.
 */
export function ChartOverlay() {
  const c = useMemo(chartGeometry, []);
  const [nx, ny] = c.rose.north;
  return <svg className="cn-map-chart" viewBox={VIEW} aria-hidden="true" focusable="false">
    <defs>
      <filter id="cn-chart-feather" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16" /></filter>
      <linearGradient id="cn-chart-veil" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0.7" stopColor="#000" />
        <stop offset="1" stopColor="#000" stopOpacity="0" />
      </linearGradient>
      <mask id="cn-chart-mask" maskUnits="userSpaceOnUse" x="0" y="0" width={MAP_ART.width} height={MAP_ART.height}>
        <rect width={MAP_ART.width} height={MAP_ART.height} fill="#fff" />
        <rect width={MAP_ART.width} height={(MAP_DETAIL.horizon / 100) * MAP_ART.height * 1.45} fill="url(#cn-chart-veil)" />
        <g fill="#000" filter="url(#cn-chart-feather)">
          {c.holes.map((h, i) => <ellipse key={i} cx={h.x} cy={h.y} rx={h.rx} ry={h.ry} />)}
        </g>
      </mask>
    </defs>
    <g mask="url(#cn-chart-mask)" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      <path d={c.lesser} strokeWidth="0.8" opacity="0.4" />
      <path d={c.rhumbs} strokeWidth="1" opacity="0.7" />
      <path d={c.contours[0]} strokeWidth="1.2" opacity="0.75" />
      <path d={c.contours[1]} strokeWidth="1" strokeDasharray="8 6" opacity="0.55" />
      <path d={c.contours[2]} strokeWidth="1.6" strokeDasharray="0.1 7" opacity="0.5" />
      <g className="cn-chart-rose">
        {c.rose.rings.map((d, i) => <path key={i} d={d} strokeWidth={i === 2 ? 0.9 : 1.2} />)}
        <path d={c.rose.ticks} strokeWidth="0.9" />
        <path d={c.rose.light} fill="currentColor" fillOpacity="0.4" strokeWidth="0.8" />
        <path d={c.rose.dark} fill="currentColor" fillOpacity="0.12" strokeWidth="0.8" />
        <text x={nx} y={ny} textAnchor="middle" dominantBaseline="middle" fill="currentColor" stroke="none" fontSize="24"
          transform={`translate(${nx} ${ny}) scale(1 0.8) translate(${-nx} ${-ny})`}>N</text>
      </g>
      <g className="cn-chart-soundings" fill="currentColor" stroke="none">
        {c.soundings.map((s, i) => <text key={i} x={s.x} y={s.y} fontSize={s.size} textAnchor="middle">{s.depth}</text>)}
      </g>
    </g>
  </svg>;
}

/**
 * The sea route's glow, as route.svg drew it. Its dashes are drawn here too
 * when the chart holds still (reduced motion, Lite); otherwise they flow on
 * the effects canvas (map-details.ts).
 */
export function MapRoute({ flowing }: { flowing: boolean }) {
  return <svg className="cn-map-route" viewBox={VIEW} aria-hidden="true" focusable="false">
    <defs><filter id="cn-route-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" /></filter></defs>
    <path d={ROUTE_PATH} fill="none" stroke="#deaa56" strokeWidth="7" opacity="0.43" filter="url(#cn-route-glow)" />
    {!flowing && <path d={ROUTE_PATH} fill="none" stroke="#f9dca1" strokeWidth="2.7" strokeLinecap="round" strokeDasharray="4 8" opacity="0.9" />}
  </svg>;
}

/**
 * The whirlpool's own painted water, turning: three feathered, elliptical
 * bands cut from the chart painting, each rotating about the eye on the sea
 * plane (squashed by its perspective), the inner band fastest, so the painted
 * vortex visibly drains. Its left side fades out before the rocks there, which
 * must never turn. Pure CSS transforms on the compositor; not mounted when the
 * chart holds still.
 */
export function Whirlpool() {
  const w = MAP_DETAIL.whirlpool;
  const rx = w.rx / 100, ry = (w.rx * w.squash * MAP_ART.width) / MAP_ART.height / 100;
  const left = w.x / 100 - rx, top = w.y / 100 - ry;
  const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
  const box = {
    left: pct(left), top: pct(top), width: pct(2 * rx), height: pct(2 * ry), "--k": w.squash,
    maskImage: `linear-gradient(90deg, transparent ${pct(w.rockFade[0])}, #000 ${pct(w.rockFade[1])})`,
  } as CSSProperties;
  const art: CSSProperties = {
    backgroundImage: `url(${MAP_ART.src})`,
    backgroundSize: `${pct(1 / (2 * rx))} ${pct(1 / (2 * ry))}`,
    backgroundPosition: `${pct(left / (1 - 2 * rx))} ${pct(top / (1 - 2 * ry))}`,
  };
  return <div className="cn-whirl" style={box} aria-hidden="true">
    {w.bands.map((b, i) => <div key={i} className="cn-whirl-band" style={{ ...art, maskImage: `radial-gradient(closest-side, ${b.mask})`, animationDuration: `${b.period}s` }} />)}
  </div>;
}
