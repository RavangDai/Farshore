"use client";
import gsap from "gsap";
import { BookOpen, Compass, Map as MapIcon, Play } from "lucide-react";
import { useLayoutEffect, useRef, type MouseEventHandler, type ReactNode, type RefObject } from "react";
import { TRIAL_COPY } from "../../lib/cinema/scenes";
import type { TrialId } from "../../lib/arcade/arcade";
import { Cta } from "./chrome";
import { Constellation, Rule, SigilGlyph, Trident } from "./icons";
import { GlassLayers } from "../glass/liquid";

type Props = {
  started: boolean;
  next: TrialId | null;
  done: boolean[];
  still: boolean;
  corner: ReactNode;
  headingRef: RefObject<HTMLElement | null>;
  onContinue: () => void;
  onNewVoyage: MouseEventHandler<HTMLButtonElement>;
  onMap: () => void;
  /** Absent in the online edition, which has no Oracle of Delphi. */
  onOracle?: () => void;
  onHowTo: () => void;
  /** The open world (The Forgotten Shore), on its own route. */
  onOpenWorld?: () => void;
};

/** The large FARSHORE mark: a trident, the name in bronze, and its ceremonial line. */
export function FarshoreMark({ tagline = "The long way home" }: { tagline?: string }) {
  return <div className="cn-mark">
    <div className="cn-mark-crest"><i /><Trident size={46} /><i /></div>
    <span className="cn-mark-name" aria-label="Farshore">{"FARSHORE".split("").map((c, i) => <span key={i} aria-hidden="true">{c}</span>)}</span>
    <div className="cn-mark-tag"><i /><span>{tagline}</span><i /></div>
  </div>;
}

export function MainMenu({ started, next, done, still, corner, headingRef, onContinue, onNewVoyage, onMap, onOracle, onHowTo, onOpenWorld }: Props) {
  const root = useRef<HTMLElement>(null);
  const cleared = done.filter(Boolean).length;
  useLayoutEffect(() => {
    if (still || !root.current) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.from(".cn-mark-crest svg", { opacity: 0, y: -14, duration: 1.1 })
        .from(".cn-mark-crest i", { scaleX: 0, duration: 1.2, ease: "power2.inOut" }, "<0.2")
        .from(".cn-mark-name > span", { opacity: 0, y: 18, duration: 0.85, stagger: 0.05 }, "<0.1")
        .from(".cn-mark-tag", { opacity: 0, duration: 0.65 }, "<0.45")
        // fromTo with clearProps: the buttons have CSS transitions, so a .from() could read a mid-transition end state.
        // Glass fades on its layers (--lg-fade), never its own opacity: a transparent host cuts its lens off from the scene.
        .fromTo(".cn-cta-menu", { "--lg-fade": 0, y: 10 }, { "--lg-fade": 1, y: 0, duration: 0.45, clearProps: "transform" }, "<0.15")
        .fromTo(".cn-menu-item", { "--lg-fade": 0, y: 6 }, { "--lg-fade": 1, y: 0, duration: 0.4, clearProps: "transform" }, "<0.08")
        .from(".cn-menu-foot", { opacity: 0, y: 12, duration: 1 }, "<0.3")
        .fromTo(".cn-corner", { "--lg-fade": 0, y: -10 }, { "--lg-fade": 1, y: 0, duration: 1, clearProps: "transform" }, "<");
    }, root);
    return () => ctx.revert();
  }, [still]);
  return <main ref={root} className="cn-screen cn-menu" aria-labelledby="cn-menu-title">
    <header className="cn-topbar"><span />{corner}</header>
    <section className="cn-menu-left">
      <h1 id="cn-menu-title" ref={headingRef as RefObject<HTMLHeadingElement>} tabIndex={-1} className="cn-menu-heading"><FarshoreMark /></h1>
      <nav className="cn-menu-nav" aria-label="Main menu">
        {started
          ? <Cta icon={<Play size={22} fill="currentColor" strokeWidth={0} />} sub={next ? TRIAL_COPY[next].short : "Return to Ithaca"} onClick={onContinue} className="cn-cta-menu" laurels>Continue</Cta>
          : <Cta icon={<Play size={22} fill="currentColor" strokeWidth={0} />} sub="Set sail from Troy" onClick={onNewVoyage} className="cn-cta-menu" laurels>Begin</Cta>}
        <div className="cn-menu-links">
          <MenuAction onClick={onNewVoyage} icon={<StarIcon />}>New Voyage</MenuAction>
          <MenuAction onClick={onMap} icon={<MapIcon size={21} strokeWidth={1.3} />}>Voyage Map</MenuAction>
          {onOracle && <MenuAction onClick={onOracle} icon={<SigilGlyph size={21} />}>Oracle of Delphi</MenuAction>}
          {onOpenWorld && <MenuAction onClick={onOpenWorld} icon={<Compass size={21} strokeWidth={1.3} />}>Open World</MenuAction>}
          <MenuAction onClick={onHowTo} icon={<BookOpen size={21} strokeWidth={1.3} />}>How to Play</MenuAction>
        </div>
      </nav>
    </section>
    <footer className="cn-menu-foot" aria-label={`${cleared} of 8 trials cleared`}>
      <div className="cn-progress"><StarIcon big /><Constellation done={done} className="cn-constellation" /></div>
      <div className="cn-progress-label"><Rule className="cn-rule-short" /><span>{cleared} / 8 Trials</span><Rule className="cn-rule-short" /></div>
    </footer>
  </main>;
}

function MenuAction({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: MouseEventHandler<HTMLButtonElement> }) {
  return <button type="button" className="cn-menu-item" data-lg="crystal" data-lg-fade="" onClick={onClick}>
    <GlassLayers preset="crystal" />{icon}<span>{children}</span>
  </button>;
}

function StarIcon({ big }: { big?: boolean }) {
  return <svg className="cn-star-icon" width={big ? 34 : 22} height={big ? 34 : 22} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 1l1.6 8.4L22 12l-8.4 1.6L12 23l-1.6-9.4L2 12l8.4-2.6z" opacity=".9" /><path d="M12 6l.7 4.6 4.3.7-4.3.8L12 17l-.7-4.9-4.3-.8 4.3-.7z" fill="#fff6dc" /></svg>;
}
