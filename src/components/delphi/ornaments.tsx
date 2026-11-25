import type { CSSProperties } from "react";

/**
 * Greek capitals as struck lines on a 20 x 25 grid, so the temple's
 * inscriptions look carved and never depend on which fonts a device has.
 */
const GLYPHS: Record<string, string> = {
  Α: "M3 22L10 3L17 22M5.8 15H14.2", Β: "M5 3V22M5 3H11a4.5 4.5 0 0 1 0 9.2H5M11 12.2a4.9 4.9 0 0 1 0 9.8H5", Γ: "M5 22V3H16", Δ: "M10 3L3 22H17Z",
  Ε: "M15 3H5V22H15M5 12.5H13", Ζ: "M4 3H16L4 22H16", Η: "M4 3V22M16 3V22M4 12.5H16", Θ: "M10 3a7 9.5 0 1 0 .01 0ZM6.6 12.5H13.4", Ι: "M10 3V22",
  Κ: "M5 3V22M15 3L5 13L15.5 22", Λ: "M3 22L10 3L17 22", Μ: "M3 22V3L10 14L17 3V22", Ν: "M4 22V3L16 22V3", Ξ: "M4 3H16M6 12.5H14M4 22H16",
  Ο: "M10 3a7 9.5 0 1 0 .01 0Z", Π: "M4 22V3H16V22", Ρ: "M5 22V3H11a4.8 4.8 0 0 1 0 9.8H5", Σ: "M16 3H4L11 12.5L4 22H16", Τ: "M3 3H17M10 3V22",
  Υ: "M3 3L10 13L17 3M10 13V22", Φ: "M10 2V23M10 6a6.5 6.5 0 1 0 .01 0Z", Χ: "M4 3L16 22M16 3L4 22", Ψ: "M3 3V9a7 6 0 0 0 14 0V3M10 2V22", Ω: "M3 22H8C4.6 19 3 15.6 3 11.5a7 8.5 0 0 1 14 0C17 15.6 15.4 19 12 22H17",
};

/** Letters struck along a circle, first letter at the top, reading clockwise. */
export function RingInscription({ text, r, size, gap = 1 }: { text: string; r: number; size: number; gap?: number }) {
  const letters = [...text], step = 360 / letters.length;
  return <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.7}>
    {letters.map((c, i) => c === "·"
      ? <circle key={i} r={size * 0.1} fill="currentColor" stroke="none" transform={`rotate(${i * step}) translate(0 ${-r})`} />
      : GLYPHS[c] ? <path key={i} d={GLYPHS[c]} transform={`rotate(${i * step}) translate(0 ${-r}) scale(${(size / 25) * gap}) translate(-10 -12.5)`} /> : null)}
  </g>;
}

/**
 * The twelve months of the Delphic year. Bysios, the eighth, was the month the
 * Oracle was first allowed to speak.
 */
export const DELPHIC_YEAR = "ΑΠΕΛΛΑΙΟΣ·ΒΟΥΚΑΤΙΟΣ·ΒΟΑΘΟΟΣ·ΗΡΑΙΟΣ·ΔΑΙΔΑΦΟΡΙΟΣ·ΠΟΙΤΡΟΠΙΟΣ·ΑΜΑΛΙΟΣ·ΒΥΣΙΟΣ·ΘΕΟΞΕΝΙΟΣ·ΕΝΔΥΣΠΟΙΤΡΟΠΙΟΣ·ΗΡΑΚΛΕΙΟΣ·ΙΛΑΙΟΣ·";

/** "Know thyself", as it was carved at Delphi. */
export const MAXIM = ["ΓΝΩΘΙ", "ΣΕΑΥΤΟΝ"] as const;

/** One carved letter; `lit` fills it with gold. */
export function Carved({ letter, lit, delay = 0 }: { letter: string; lit: boolean; delay?: number }) {
  return <svg viewBox="-2 0 24 25" aria-hidden="true" className="dl-carved" data-lit={lit || undefined} style={{ "--d": `${delay}ms` } as CSSProperties}>
    <path className="dl-carved-cut" d={GLYPHS[letter]} /><path className="dl-carved-light" d={GLYPHS[letter]} />
  </svg>;
}

/** The E at Delphi: the letter that hung at the temple door, whose meaning no one could agree on. */
export function DelphicE({ size = 40, className }: { size?: number; className?: string }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="24" cy="24" r="21.5" strokeWidth="1" /><circle cx="24" cy="24" r="18.5" strokeWidth=".6" opacity=".7" />
    <path d="M30.5 13.5H17.5V34.5H30.5M17.5 24H28.5" strokeWidth="2.4" />
  </svg>;
}

/** The squared spiral that seals each corner of a prophecy card. */
export function CornerKey({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 46 46" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M1 1H45V45H1Z" opacity=".9" /><path d="M7 45V7H39V39H14V14H32V32H21V21H26" strokeWidth="2.4" />
  </svg>;
}

/** The fine fan in the corners of the conversation's frame. */
export function FrameCorner({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1">
    <path d="M0 17V0H17M0 6H6V0M0 11A11 11 0 0 0 11 0" />
  </svg>;
}

/** A hairline with an olive sprig at its centre. */
export function SprigRule({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 260 14" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <path d="M0 7H112M148 7H260" stroke="currentColor" strokeWidth=".8" opacity=".75" />
    <g fill="currentColor"><ellipse cx="130" cy="4.4" rx="1.7" ry="4" /><ellipse cx="124.5" cy="7.4" rx="4.4" ry="1.6" transform="rotate(24 124.5 7.4)" /><ellipse cx="135.5" cy="7.4" rx="4.4" ry="1.6" transform="rotate(-24 135.5 7.4)" /><circle cx="130" cy="10.6" r="1.1" /></g>
  </svg>;
}

/** A dial of fine ticks that fills as a ritual goes on; it turns only while something is really under way. */
export function RitualDial({ stage, size = 64 }: { stage: 0 | 1 | 2 | 3; size?: number }) {
  return <svg className="dl-dial" data-stage={stage} width={size} height={size} viewBox="-50 -50 100 100" aria-hidden="true">
    {Array.from({ length: 48 }, (_, i) => <line key={i} x1="0" y1="-44" x2="0" y2={i % 4 === 0 ? -30 : -35} transform={`rotate(${i * 7.5})`} stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" style={{ "--i": i } as CSSProperties} data-lit={i < stage * 16 || undefined} />)}
  </svg>;
}
