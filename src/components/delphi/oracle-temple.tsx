"use client";
import gsap from "gsap";
import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from "react";
import type { OracleStage } from "../../lib/delphi/client";
import { QUALITY_BUDGET, type Quality } from "../../lib/cinema/quality";
import { BrazierFire, TempleParticles, type Heat } from "./oracle-atmosphere";
import { Carved, DELPHIC_YEAR, MAXIM, RingInscription } from "./ornaments";

/**
 * The temple: the supplied painting in separate depths. The night and the
 * columns lie furthest back; the celestial rings turn behind Pythia; she is cut
 * from the painting and breathes in front of them; fog drifts before her. One
 * frame loop moves the depths against the pointer, drifts the camera, turns the
 * rings and flickers the light, writing styles straight to the layers so React
 * never renders during it. Nothing moves in still mode.
 */

export type RitualStage = OracleStage | null;
const ART = "/art/oracle";
/** How far each depth shifts (in % of its size) for a pointer at the edge. */
const DEPTH = { back: 0.42, rings: 0.62, figure: 1.02, front: 1.7 };

type Props = {
  still: boolean;
  quality: Quality;
  /** The ritual under way, if any; it drives the light, the rings, the gold and the inscription. */
  stage: RitualStage;
  /** Pythia's voice is sounding. */
  speaking: boolean;
  /** The trials cleared, as eight stars on the inner ring. */
  done: boolean[];
  origin: MutableRefObject<{ x: number; y: number }>;
  /** 'full' is the first arrival, 'brief' a return; null shows the temple at once. */
  entrance: "full" | "brief" | null;
  onRevealed: () => void;
};

export function OracleTemple({ still, quality, stage, speaking, done, origin, entrance, onRevealed }: Props) {
  const root = useRef<HTMLDivElement>(null), back = useRef<HTMLDivElement>(null), ringBox = useRef<HTMLDivElement>(null), figure = useRef<HTMLDivElement>(null), front = useRef<HTMLDivElement>(null);
  const months = useRef<HTMLDivElement>(null), stars = useRef<HTMLDivElement>(null), orbit = useRef<HTMLDivElement>(null), fire = useRef<HTMLDivElement>(null), aura = useRef<HTMLDivElement>(null), moon = useRef<HTMLDivElement>(null), dim = useRef<HTMLDivElement>(null);
  const heat = useRef<Heat>({ ritual: 0, voice: 0 }), target = useRef({ ritual: 0, voice: 0 }), revealed = useRef(onRevealed);
  revealed.current = onRevealed;
  const budget = QUALITY_BUDGET[quality], moving = !still && budget.drift;
  target.current = { ritual: stage === "consulting" ? 0.55 : stage === "interpreting" ? 1 : stage === "revealing" ? 0.8 : 0, voice: speaking ? 1 : 0 };

  // The one frame loop: pointer depth, camera, rings, light.
  useEffect(() => {
    const apply = (x: number, y: number, t: number, spin: [number, number, number]) => {
      const set = (el: HTMLElement | null, depth: number, scale: number) => { if (el) el.style.transform = `translate3d(${(-x * depth).toFixed(3)}%, ${(-y * depth * 0.62).toFixed(3)}%, 0) scale(${scale.toFixed(4)})`; };
      // A slow push in and out, and a slight drift, like a breath held by the camera.
      const push = moving ? 1.03 + 0.012 * Math.sin(t * 0.16) : 1.02;
      set(back.current, DEPTH.back, push); set(ringBox.current, DEPTH.rings, push); set(figure.current, DEPTH.figure, push + (moving ? 0.0035 * Math.sin(t * 1.05) : 0)); set(front.current, DEPTH.front, push);
      if (months.current) months.current.style.transform = `rotate(${spin[0].toFixed(2)}deg)`;
      if (stars.current) stars.current.style.transform = `rotate(${spin[1].toFixed(2)}deg)`;
      if (orbit.current) orbit.current.style.transform = `rotate(${spin[2].toFixed(2)}deg) rotateX(66deg) rotateY(14deg)`;
      const { ritual, voice } = heat.current;
      const flicker = moving ? 0.5 + 0.22 * Math.sin(t * 7.1) + 0.16 * Math.sin(t * 12.7 + 1.3) + 0.12 * Math.sin(t * 2.3 + 0.4) : 0.5;
      if (fire.current) fire.current.style.opacity = (0.42 + 0.36 * flicker + ritual * 0.22).toFixed(3);
      if (moon.current) moon.current.style.opacity = (0.62 + (moving ? 0.1 * Math.sin(t * 0.5) : 0) - ritual * 0.28).toFixed(3);
      const breath = moving ? 0.5 + 0.5 * Math.sin(t * 1.05) : 0.5, spoken = voice * (moving ? 0.6 + 0.4 * Math.sin(t * 5.2) * Math.sin(t * 3.1) : 0.7);
      if (aura.current) aura.current.style.opacity = (0.16 + 0.1 * breath + ritual * 0.5 + spoken * 0.34).toFixed(3);
      if (dim.current) dim.current.style.opacity = (ritual * 0.52).toFixed(3);
      if (ringBox.current) ringBox.current.style.opacity = (0.5 + ritual * 0.5 + voice * 0.16).toFixed(3);
    };
    if (!moving) {
      // Still: the light answers a ritual, nothing else moves.
      heat.current = { ...target.current };
      apply(0, 0, 0, [0, 0, 24]);
      return;
    }
    let raf = 0, last = 0, t = Math.random() * 40, px = 0, py = 0, x = 0, y = 0;
    const spin: [number, number, number] = [0, 0, 24], rate = [0, 0, 0];
    const move = (e: PointerEvent) => { if (e.pointerType === "touch") return; px = (e.clientX / window.innerWidth) * 2 - 1; py = (e.clientY / window.innerHeight) * 2 - 1; };
    const frame = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016, ease = (k: number) => 1 - Math.exp(-dt * k);
      last = now; t += dt;
      x += (px - x) * ease(2.2); y += (py - y) * ease(2.2);
      const h = heat.current, want = target.current;
      h.ritual += (want.ritual - h.ritual) * ease(1.5); h.voice += (want.voice - h.voice) * ease(3);
      // The rings always turn, slowly; a ritual sets them going, and they take their time to settle.
      const speeds = [2.2 + h.ritual * 34, -(3 + h.ritual * 52), 5 + h.ritual * 70];
      for (let i = 0; i < 3; i++) { rate[i] += (speeds[i] - rate[i]) * ease(1.1); spin[i] = (spin[i] + rate[i] * dt) % 360; }
      apply(x + 0.1 * Math.sin(t * 0.21), y + 0.12 * Math.sin(t * 0.17 + 1), t, spin);
      raf = requestAnimationFrame(frame);
    };
    const start = () => { if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
    start();
    window.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("visibilitychange", start);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("pointermove", move); document.removeEventListener("visibilitychange", start); };
    // In still mode the light must follow the ritual, so the effect runs again with it.
  }, [moving, moving ? null : stage, moving ? null : speaking]);

  // The arrival: the brazier takes, its light crosses the floor, the moon and the rings follow, and she is there.
  useLayoutEffect(() => {
    if (!entrance || still || !root.current) { revealed.current(); return; }
    const quick = entrance === "brief", ctx = gsap.context(() => {
      const tl = gsap.timeline({ onComplete: () => revealed.current() });
      tl.fromTo(".dl-veil", { "--open": 0 }, { "--open": 1, duration: quick ? 1.7 : 3.4, ease: "power2.inOut" }, quick ? 0.1 : 0.45)
        .fromTo(".dl-veil", { opacity: 1 }, { opacity: 0, duration: quick ? 0.7 : 1.2, ease: "power1.in" }, quick ? 1.1 : 2.6)
        .fromTo(".dl-arrive-moon", { opacity: 0 }, { opacity: 1, duration: quick ? 1 : 2.2, ease: "sine.inOut" }, quick ? 0.4 : 1.5)
        .fromTo(".dl-arrive-rings", { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: quick ? 1 : 2.4, ease: "power2.out" }, quick ? 0.5 : 1.9);
    }, root);
    return () => ctx.revert();
  }, [entrance, still]);

  const lit = stage === "consulting" ? 1 : stage === "interpreting" || stage === "revealing" ? 2 : 0;
  return <div ref={root} className="dl-temple" data-ritual={stage ?? undefined} data-moving={moving || undefined} aria-hidden="true">
    <div className="dl-stage">
      <div ref={back} className="dl-depth">
        <img className="dl-art" src={`${ART}/temple-back.webp`} alt="" decoding="async" draggable={false} />
        <div className="dl-arrive-moon"><div ref={moon} className="dl-moonlight" /></div>
        <div ref={fire} className="dl-firelight" />
        {/* Know thyself, carved down the lit column: the first word lights while the record is read, the second while she thinks. */}
        <div className="dl-inscription" data-stage={stage ?? undefined}>
          {MAXIM.map((word, w) => <span key={word}>{[...word].map((c, i) => <Carved key={i} letter={c} lit={lit > w} delay={(w === 1 ? i * 260 : i * 120)} />)}</span>)}
        </div>
        <BrazierFire heat={heat} dpr={budget.dpr} on={moving} />
      </div>
      <div ref={ringBox} className="dl-depth dl-ring-depth">
        <div className="dl-arrive-rings">
          <div className="dl-rings">
            <div ref={months} className="dl-ring"><svg viewBox="-250 -250 500 500"><g fill="none" stroke="currentColor"><circle r="236" strokeWidth="1.2" /><circle r="205" strokeWidth=".8" opacity=".7" /></g><RingInscription text={DELPHIC_YEAR} r={220.5} size={15} /></svg></div>
            <div ref={stars} className="dl-ring"><svg viewBox="-250 -250 500 500">
              <g fill="none" stroke="currentColor"><circle r="168" strokeWidth=".9" opacity=".75" /><circle r="122" strokeWidth=".6" opacity=".45" />{Array.from({ length: 72 }, (_, i) => <line key={i} x1="0" x2="0" y1="-168" y2={i % 6 === 0 ? -157 : -162} transform={`rotate(${i * 5})`} strokeWidth=".8" opacity=".8" />)}</g>
              {/* The eight trials: a star burns for each one cleared. */}
              {done.map((on, i) => <g key={i} transform={`rotate(${i * 45}) translate(0 -145)`} className="dl-trial-star" data-on={on || undefined}><path d="M0-12L2.2-2.2 12 0 2.2 2.2 0 12-2.2 2.2-12 0-2.2-2.2Z" /><line y1="17" y2="23" stroke="currentColor" strokeWidth=".7" opacity=".6" /></g>)}
            </svg></div>
            <div ref={orbit} className="dl-ring dl-orbit"><svg viewBox="-250 -250 500 500"><g fill="none" stroke="currentColor"><circle r="196" strokeWidth="2.4" opacity=".85" /><circle r="188" strokeWidth=".8" opacity=".6" /></g><circle className="dl-sun" cx="192" r="9" /></svg></div>
          </div>
        </div>
        <div className="dl-fog dl-fog-back"><i /></div>
      </div>
      <div ref={figure} className="dl-depth dl-figure-depth">
        <div ref={aura} className="dl-aura" />
        <img className="dl-art" src={`${ART}/pythia.webp`} alt="" decoding="async" draggable={false} />
        <div className="dl-figure-light" />
      </div>
      <div ref={front} className="dl-depth">
        <TempleParticles heat={heat} origin={origin} density={budget.particles} dpr={budget.dpr} on={moving && budget.particles > 0} />
        <div className="dl-fog dl-fog-front"><i /><i /></div>
      </div>
    </div>
    <div ref={dim} className="dl-dim" />
    <div className="dl-vignette" />
    <div className="dl-grain" />
    <div className="dl-veil" data-closed={entrance && !still ? true : undefined} />
  </div>;
}
