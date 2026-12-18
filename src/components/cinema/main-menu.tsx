"use client";
import gsap from "gsap";
import { BookOpen, Compass, Layers, Map as MapIcon, Play, RotateCcw, Swords } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEventHandler, type ReactNode, type RefObject } from "react";
import { loadCampaign } from "../../campaign/store";
import { journeySummary } from "../../campaign/save";
import { stageOf } from "../../campaign/chapters";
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
  /** The Odyssey campaign's entries (Continue Journey, New Journey, Chapter Select). False in FARSHORE ARCADE, whose menu is the trials alone. */
  journeys?: boolean;
};

/** The large FARSHORE mark: a trident, the name in bronze, and its ceremonial line. */
export function FarshoreMark({ tagline = "The long way home" }: { tagline?: string }) {
  return <div className="cn-mark">
    <div className="cn-mark-crest"><i /><Trident size={46} /><i /></div>
    <span className="cn-mark-name" aria-label="Farshore">{"FARSHORE".split("").map((c, i) => <span key={i} aria-hidden="true">{c}</span>)}</span>
    <div className="cn-mark-tag"><i /><span>{tagline}</span><i /></div>
  </div>;
}

type Journey = { resumable: boolean; label: string } | null;

/** The Odyssey's journey, read from its own save (never the arcade's): null while there is none, or when the menu has no journeys. */
function useJourney(enabled: boolean) {
  const [journey, setJourney] = useState<Journey | undefined>(enabled ? undefined : null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void loadCampaign("main").then(save => {
      if (!live) return;
      const j = journeySummary(save);
      if (!j.hasJourney || !j.chapter) return setJourney(null);
      const objective = save?.stage ? stageOf(j.chapter, save.stage)?.objective?.label : null;
      setJourney({ resumable: j.resumable, label: `${j.chapter.numeral}${objective ? ` · ${objective}` : `: ${j.chapter.title}`}` });
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return journey;
}

export function MainMenu({ started, next, done, still, corner, headingRef, onContinue, onNewVoyage, onMap, onOracle, onHowTo, onOpenWorld, journeys = true }: Props) {
  const root = useRef<HTMLElement>(null);
  const cleared = done.filter(Boolean).length;
  const journey = useJourney(journeys);
  const go = (url: string) => () => window.location.assign(url);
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
      {!journeys ? <nav className="cn-menu-nav" aria-label="Main menu">
        {/* FARSHORE ARCADE: the eight trials are the whole game. */}
        {started
          ? <Cta icon={<Play size={22} fill="currentColor" strokeWidth={0} />} sub={next ? TRIAL_COPY[next].short : "Return to Ithaca"} onClick={onContinue} className="cn-cta-menu" laurels>Continue</Cta>
          : <Cta icon={<Play size={22} fill="currentColor" strokeWidth={0} />} sub="Set sail from Troy" onClick={onNewVoyage} className="cn-cta-menu" laurels>Begin</Cta>}
        <div className="cn-menu-links">
          <MenuAction onClick={onMap} icon={<MapIcon size={21} strokeWidth={1.3} />}>Voyage Map</MenuAction>
          {started && <MenuAction onClick={onNewVoyage} icon={<RotateCcw size={20} strokeWidth={1.3} />}>Restart Trials</MenuAction>}
          {onOracle && <MenuAction onClick={onOracle} icon={<SigilGlyph size={21} />}>Oracle of Delphi</MenuAction>}
          <MenuAction onClick={onHowTo} icon={<BookOpen size={21} strokeWidth={1.3} />}>How to Play</MenuAction>
        </div>
      </nav> : <nav className="cn-menu-nav" aria-label="Main menu">
        {/* The Odyssey first: Continue Journey only when a journey is saved. */}
        {journey?.resumable
          ? <Cta icon={<Play size={22} fill="currentColor" strokeWidth={0} />} sub={journey.label} onClick={go("/odyssey")} className="cn-cta-menu" laurels>Continue Journey</Cta>
          : <Cta icon={<Play size={22} fill="currentColor" strokeWidth={0} />} sub={journey ? journey.label : "A storm, a wreck, a scattered crew"} onClick={go(journey ? "/odyssey" : "/odyssey?new=1")} className="cn-cta-menu" laurels>The Odyssey</Cta>}
        <div className="cn-menu-links">
          {journey && <MenuAction onClick={go("/odyssey?new=1")} icon={<Swords size={21} strokeWidth={1.3} />}>New Journey</MenuAction>}
          <MenuAction onClick={go("/odyssey?view=chapters")} icon={<Layers size={21} strokeWidth={1.3} />}>Chapter Select</MenuAction>
          <MenuAction onClick={started ? onContinue : onNewVoyage} icon={<StarIcon />} id="arcade" title={started ? (next ? `Continue the trials: ${TRIAL_COPY[next].short}` : "The trials: return to Ithaca") : "The eight trials: set sail from Troy"}>Arcade Trials</MenuAction>
          <MenuAction onClick={onMap} icon={<MapIcon size={21} strokeWidth={1.3} />}>Voyage Map</MenuAction>
          {started && <MenuAction onClick={onNewVoyage} icon={<RotateCcw size={20} strokeWidth={1.3} />}>Restart Trials</MenuAction>}
          {onOracle && <MenuAction onClick={onOracle} icon={<SigilGlyph size={21} />}>Oracle of Delphi</MenuAction>}
          {onOpenWorld && <MenuAction onClick={onOpenWorld} icon={<Compass size={21} strokeWidth={1.3} />}>Free Roam</MenuAction>}
          <MenuAction onClick={onHowTo} icon={<BookOpen size={21} strokeWidth={1.3} />}>How to Play</MenuAction>
        </div>
      </nav>}
    </section>
    <footer className="cn-menu-foot" aria-label={`${cleared} of 8 trials cleared`}>
      <div className="cn-progress"><StarIcon big /><Constellation done={done} className="cn-constellation" /></div>
      <div className="cn-progress-label"><Rule className="cn-rule-short" /><span>{cleared} / 8 Trials</span><Rule className="cn-rule-short" /></div>
    </footer>
  </main>;
}

function MenuAction({ icon, children, onClick, title, id }: { icon: ReactNode; children: ReactNode; onClick: MouseEventHandler<HTMLButtonElement>; title?: string; id?: string }) {
  return <button type="button" className="cn-menu-item" data-lg="crystal" data-lg-fade="" data-menu={id} onClick={onClick} title={title}>
    <GlassLayers preset="crystal" />{icon}<span>{children}</span>
  </button>;
}

function StarIcon({ big }: { big?: boolean }) {
  return <svg className="cn-star-icon" width={big ? 34 : 22} height={big ? 34 : 22} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 1l1.6 8.4L22 12l-8.4 1.6L12 23l-1.6-9.4L2 12l8.4-2.6z" opacity=".9" /><path d="M12 6l.7 4.6 4.3.7-4.3.8L12 17l-.7-4.9-4.3-.8 4.3-.7z" fill="#fff6dc" /></svg>;
}
