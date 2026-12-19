import type { CSSProperties } from "react";

type IconProps = { size?: number; className?: string; style?: CSSProperties };

/**
 * The Wayglass: Kael's compass of sea-glass in a brass ring, hung from its
 * bail; the needle's north point is the bright one. The game's crest.
 */
export function WayglassMark({ size = 34, className }: IconProps) {
  return <svg className={className} width={size * 0.8} height={size} viewBox="0 0 40 50" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 6.5a3 3 0 1 1 6 0M20 9.5v3.2" />
    <circle cx="20" cy="29" r="15.5" />
    <circle cx="20" cy="29" r="12" strokeWidth=".8" opacity=".7" />
    {Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2, r1 = i % 4 ? 13.6 : 13, r2 = 15.5;
      return <line key={i} x1={20 + Math.sin(a) * r1} y1={29 - Math.cos(a) * r1} x2={20 + Math.sin(a) * r2} y2={29 - Math.cos(a) * r2} strokeWidth=".9" />;
    })}
    <path d="M20 18.5l3 10.5h-6z" fill="currentColor" />
    <path d="M17 29h6l-3 10.5z" opacity=".75" />
    <path d="M14.5 29h11" strokeWidth=".8" opacity=".6" />
    <circle cx="20" cy="29" r="1.4" fill="currentColor" stroke="none" />
  </svg>;
}

/** A breaking wave's crest, curling: the flourish either side of a ceremonial title. Mirror it with `flip`. */
export function WaveCrest({ size = 28, flip = false, className, style }: IconProps & { flip?: boolean }) {
  return <svg className={className} style={{ ...style, transform: `${style?.transform ?? ""} ${flip ? "scaleX(-1)" : ""}` }} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path d="M36 33C26 34 16 30 11 20c-2.6-5.2.6-11 6-11.4 4.4-.3 6.6 3.6 4.4 6.4-1.6 2-4.6 1.4-4.8-.8" strokeWidth="1.6" />
    <path d="M17 26.5c-3.4-1.4-4.6-5-2.6-7" strokeWidth="1.1" opacity=".7" />
    <path d="M26 31c-2.6.2-4.6-1.4-4.4-3.6 1.6.8 3.2.4 4-1" strokeWidth="1.2" opacity=".85" />
    <path d="M33 33.4c-1.8-.6-2.6-2-2-3.6 1 .8 2.2.8 3 .2" strokeWidth="1.1" opacity=".7" />
    <circle cx="25.4" cy="10.6" r="1" fill="currentColor" stroke="none" opacity=".8" />
    <circle cx="28.4" cy="14.4" r=".75" fill="currentColor" stroke="none" opacity=".6" />
  </svg>;
}

/**
 * The victory crown: the Wayglass's brass ring with its eight compass points,
 * one for each trial. The ring halves (`cn-crown-ring`) draw on and the points
 * (`cn-crown-point`) spring out one by one when a trial is won.
 */
export function WayglassCrown({ size = 180, className }: IconProps) {
  const points = Array.from({ length: 8 }, (_, i) => ({ angle: i * 45, long: i % 2 === 0 }));
  return <svg className={className} width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
    <defs><linearGradient id="cn-crown" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f7e2a8" /><stop offset=".55" stopColor="#e4bf79" /><stop offset="1" stopColor="#9a6d34" /></linearGradient></defs>
    <path className="cn-crown-ring" d="M100 34a66 66 0 0 0 0 132" fill="none" stroke="url(#cn-crown)" strokeWidth="2.4" strokeLinecap="round" />
    <path className="cn-crown-ring" d="M100 34a66 66 0 0 1 0 132" fill="none" stroke="url(#cn-crown)" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="100" cy="100" r="58" fill="none" stroke="url(#cn-crown)" strokeWidth=".9" strokeDasharray="1.5 5.2" opacity=".75" />
    {points.map(({ angle, long }, i) => <g key={i} className="cn-crown-point" transform={`rotate(${angle} 100 100)`}>
      <path d={long ? "M100 6l7 26h-14z" : "M100 18l5 15h-10z"} fill="url(#cn-crown)" />
      <path d={long ? "M100 6v26" : "M100 18v15"} stroke="#5b3f1c" strokeWidth=".8" opacity=".45" />
    </g>)}
  </svg>;
}

/** A ship's wheel, like the buckler on Kael's arm: the difficulty mark. */
export function WheelMark({ size = 18, className }: IconProps) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
    <circle cx="12" cy="12" r="6.4" />
    <circle cx="12" cy="12" r="1.8" />
    {Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      return <line key={i} x1={12 + c * 1.8} y1={12 + sn * 1.8} x2={12 + c * 10.4} y2={12 + sn * 10.4} />;
    })}
  </svg>;
}

/** The eight trials as stars of one constellation; cleared stars burn gold. */
export function Constellation({ done, active, className }: { done: boolean[]; active?: number; className?: string }) {
  const pts = done.map((_, i) => [14 + i * 30, 14 + (i % 2 ? -5 : 5) * (i % 3 === 0 ? 0.4 : 1)] as const);
  return <svg className={className} viewBox={`0 0 ${30 * done.length + 2} 28`} aria-hidden="true">
    <polyline points={pts.map(p => p.join(",")).join(" ")} fill="none" stroke="currentColor" strokeWidth=".8" opacity=".45" />
    {pts.map(([x, y], i) => <g key={i} data-done={done[i] || undefined} data-active={i === active || undefined} className="cn-star">
      <circle cx={x} cy={y} r={done[i] ? 3.6 : 3} fill={done[i] ? "currentColor" : "var(--cn-obsidian)"} stroke="currentColor" strokeWidth="1.1" />
      {done[i] && <circle cx={x} cy={y} r="7" fill="currentColor" opacity=".18" />}
    </g>)}
  </svg>;
}

/** The Veilkeeper eye: an eye inside a ring of rays, the mark of the game's reasoning panels. */
export function SigilGlyph({ size = 22 }: { size?: number }) {
  return <svg className="cn-sigil-glyph" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round">
    <g className="cn-sigil-rays" strokeWidth="1.2">{Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return <line key={i} x1={16 + Math.cos(a) * 12.2} y1={16 + Math.sin(a) * 12.2} x2={16 + Math.cos(a) * 15} y2={16 + Math.sin(a) * 15} />; })}</g>
    <circle cx="16" cy="16" r="9.5" strokeWidth="1.1" opacity=".75" />
    <path className="cn-sigil-eye" d="M9 16c2.2-3.2 4.6-4.6 7-4.6s4.8 1.4 7 4.6c-2.2 3.2-4.6 4.6-7 4.6S11.2 19.2 9 16z" strokeWidth="1.2" />
    <circle className="cn-sigil-pupil" cx="16" cy="16" r="2.1" fill="currentColor" stroke="none" />
  </svg>;
}

/** Ornamental rule with a central diamond. */
export function Rule({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 240 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 5h108M132 5h108" stroke="currentColor" strokeWidth=".8" /><path d="M120 1l4 4-4 4-4-4z" fill="currentColor" /></svg>;
}
