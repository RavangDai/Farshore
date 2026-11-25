"use client";
import gsap from "gsap";
import { useEffect, useLayoutEffect, useRef, type PointerEvent } from "react";
import { trialName } from "../../lib/delphi/analysis";
import { STATUS_LABELS } from "../../lib/delphi/prophecy";
import type { Prophecy, ProphecyVerdict } from "../../lib/delphi/types";
import { LaurelBranch } from "../cinema/icons";
import { CornerKey, DelphicE, SprigRule } from "./ornaments";

export const plateFor = (trial: Prophecy["trial"]) => `/art/oracle/cards/${trial}.webp`;
export const thumbFor = (trial: Prophecy["trial"]) => `/art/oracle/cards/${trial}-thumb.webp`;
export const trialOf = (p: Prophecy) => (p.trial === "voyage" ? "The whole voyage" : trialName(p.trial));

/**
 * A prophecy as an object: a bronze-bordered plate with the trial's engraving.
 * The art is an image; every word on it is text.
 */
export function ProphecyCard({ prophecy: p, verdict, tilt = false, action }: { prophecy: Prophecy; verdict?: ProphecyVerdict; tilt?: boolean; action?: React.ReactNode }) {
  const card = useRef<HTMLElement>(null);
  // The plate catches the light as it is turned towards the pointer.
  function lean(e: PointerEvent) {
    const el = card.current;
    if (!tilt || !el || e.pointerType === "touch") return;
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-y * 7).toFixed(2)}deg`); el.style.setProperty("--ry", `${(x * 9).toFixed(2)}deg`); el.style.setProperty("--gx", `${(50 + x * 80).toFixed(1)}%`); el.style.setProperty("--gy", `${(40 + y * 80).toFixed(1)}%`);
  }
  function rest() { for (const v of ["--rx", "--ry", "--gx", "--gy"]) card.current?.style.removeProperty(v); }
  return <article ref={card} className="dl-card" data-status={verdict?.status} onPointerMove={lean} onPointerLeave={rest}>
    <span className="dl-card-key" aria-hidden="true" /><i className="dl-card-inner" aria-hidden="true" />
    <CornerKey className="dl-card-corner" /><CornerKey className="dl-card-corner" /><CornerKey className="dl-card-corner" /><CornerKey className="dl-card-corner" />
    <div className="dl-card-body">
      <div className="dl-card-plate"><img src={plateFor(p.trial)} alt="" draggable={false} /></div>
      <div className="dl-card-title"><LaurelBranch size={40} /><h3>{p.title}</h3><LaurelBranch size={40} flip /></div>
      <SprigRule className="dl-card-rule" />
      <p className="dl-card-for">{verdict ? `${trialOf(p)}, ${STATUS_LABELS[verdict.status].toLowerCase()}` : `A prophecy for ${trialOf(p)}`}</p>
      <blockquote>{p.text}</blockquote>
      <p className="dl-card-advice">{p.advice}</p>
      {p.mock && <p className="dl-test">Test mode. No model wrote this.</p>}
      {action}
    </div>
    <i className="dl-card-gleam" aria-hidden="true" />
  </article>;
}

/**
 * The reveal: the temple darkens, a sealed tablet rises in a ring of gold and
 * turns over. Skippable with any of its own buttons; instant in still mode.
 */
export function ProphecyReveal({ prophecy, saved, still, onSave, onClose, onSound }: { prophecy: Prophecy; saved: boolean; still: boolean; onSave: () => void; onClose: () => void; onSound: (moment: "rise" | "turn") => void }) {
  const root = useRef<HTMLDivElement>(null), opener = useRef<HTMLElement | null>(null), sound = useRef(onSound), close = useRef(onClose);
  sound.current = onSound; close.current = onClose;
  useLayoutEffect(() => {
    if (still || !root.current) { sound.current("turn"); return; }
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.call(() => sound.current("rise"))
        .fromTo(".dl-reveal-veil", { opacity: 0 }, { opacity: 1, duration: 0.9, ease: "sine.inOut" })
        .fromTo(".dl-reveal-rays", { opacity: 0, scale: 0.5, rotate: -30 }, { opacity: 1, scale: 1, rotate: 0, duration: 2.4, ease: "power2.out" }, 0.35)
        .fromTo(".dl-turner", { y: 90, opacity: 0, rotateY: 180, scale: 0.82 }, { y: 0, opacity: 1, duration: 1.15 }, 0.55)
        .fromTo(".dl-card-back", { "--seal": 0 }, { "--seal": 1, duration: 0.9, ease: "sine.inOut" }, 1.3)
        .call(() => sound.current("turn"), undefined, 2.15)
        .to(".dl-turner", { rotateY: 0, scale: 1, duration: 1.25, ease: "power2.inOut" }, 2.2)
        .fromTo(".dl-reveal-flash", { opacity: 0, scale: 0.6 }, { opacity: 0.95, scale: 1.25, duration: 0.5, ease: "power2.in" }, 2.45)
        .to(".dl-reveal-flash", { opacity: 0, scale: 1.7, duration: 1.3 }, 2.95)
        .fromTo(".dl-card-gleam", { "--sweep": "-40%" }, { "--sweep": "140%", duration: 1.5, ease: "power1.inOut" }, 3.0)
        .fromTo(".dl-reveal .dl-card-title, .dl-reveal .dl-card-rule, .dl-reveal .dl-card-for, .dl-reveal .dl-card blockquote, .dl-reveal .dl-card-advice", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.8, stagger: 0.14, clearProps: "opacity,transform" }, 2.95)
        .fromTo(".dl-reveal-actions", { opacity: 0 }, { opacity: 1, duration: 0.7, clearProps: "opacity" }, 3.6);
    }, root);
    return () => ctx.revert();
  }, [still, prophecy.id]);

  // A dialog like the game's others: focus inside, Escape closes, focus returns.
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement;
    root.current?.querySelector<HTMLButtonElement>(".dl-reveal-actions button")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key !== "Tab") return;
      const items = [...(root.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])], first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); opener.current?.focus?.({ preventScroll: true }); };
  }, []);

  return <div ref={root} className="dl-reveal" role="dialog" aria-modal="true" aria-label={`Prophecy: ${prophecy.title}`}>
    <div className="dl-reveal-veil" onMouseDown={e => { if (e.target === e.currentTarget && saved) onClose(); }} />
    <svg className="dl-reveal-rays" viewBox="-300 -300 600 600" aria-hidden="true"><g stroke="currentColor" fill="none">{Array.from({ length: 48 }, (_, i) => <line key={i} x1="0" x2="0" y1={i % 2 ? -196 : -188} y2={i % 4 === 0 ? -286 : i % 2 ? -222 : -246} transform={`rotate(${i * 7.5})`} strokeWidth={i % 4 === 0 ? 1.4 : 0.7} />)}<circle r="180" strokeWidth="1" /><circle r="172" strokeWidth=".5" /></g></svg>
    <div className="dl-reveal-flash" aria-hidden="true" />
    <div className="dl-reveal-core">
      <div className="dl-turner">
        <ProphecyCard prophecy={prophecy} tilt={!still} />
        <div className="dl-card-back" aria-hidden="true"><span className="dl-card-key" /><DelphicE size={150} className="dl-card-seal" /></div>
      </div>
      <div className="dl-reveal-actions">
        {saved ? <p className="dl-saved" role="status">Saved to your journal.</p> : <button type="button" className="dl-btn dl-btn-gold" onClick={onSave}>Save to journal</button>}
        <button type="button" className="dl-btn" onClick={onClose}>{saved ? "Return to the Oracle" : "Let it pass"}</button>
      </div>
    </div>
  </div>;
}
