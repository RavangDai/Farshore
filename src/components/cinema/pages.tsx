"use client";
import { ArrowRight, Play } from "lucide-react";
import type { MouseEventHandler, ReactNode, RefObject } from "react";
import { trials, type ArcadeSave, type TrialId } from "../../lib/arcade/arcade";
import { TRIAL_COPY } from "../../lib/cinema/scenes";
import { prologue } from "../../lib/story/prologue";
import { ChapterTitle, Cta, Wordmark } from "./chrome";
import { Constellation, LaurelBranch, Rule } from "./icons";
import { FarshoreMark } from "./main-menu";
import { ChapterArt } from "./trial-carousel";
import { GlassButton, GlassLayers, GlassLink } from "../glass/liquid";

export function Prologue({ slide, still, corner, headingRef, onNext, onSkip, onMenu }: { slide: number; still: boolean; corner: ReactNode; headingRef: RefObject<HTMLElement | null>; onNext: () => void; onSkip: () => void; onMenu: () => void }) {
  const s = prologue[slide];
  return <main className="cn-screen cn-prologue">
    <span className="cn-letterbox" data-edge="top" aria-hidden="true" /><span className="cn-letterbox" data-edge="bottom" aria-hidden="true" />
    <header className="cn-topbar"><Wordmark onClick={onMenu} />{corner}</header>
    <section className="cn-prologue-card" key={slide}>
      <span className="cn-ceremonial">{s.chapter}</span>
      <ChapterTitle lines={s.lines} still={still} headingRef={headingRef} revealKey={`p${slide}`} className="cn-title-prologue" />
      <p className="cn-editorial">{s.text}</p>
      <div className="cn-actions">
        <Cta onClick={onNext} laurels={slide === prologue.length - 1} sub={s.detail}>{s.next}<ArrowRight size={18} strokeWidth={1.6} /></Cta>
        <button type="button" className="cn-text-btn" onClick={onSkip}>Skip prologue</button>
      </div>
      <div className="cn-pips" role="img" aria-label={`Part ${slide + 1} of ${prologue.length}`}>{prologue.map((_, i) => <i key={i} data-on={i <= slide || undefined} />)}</div>
    </section>
  </main>;
}

export function HowToPlay({ corner, headingRef, onDemo, onMenu }: { corner: ReactNode; headingRef: RefObject<HTMLElement | null>; onDemo: (trial: TrialId) => void; onMenu: () => void }) {
  return <main className="cn-screen cn-howto" aria-labelledby="cn-howto-title">
    <header className="cn-topbar"><Wordmark onClick={onMenu} back />{corner}</header>
    <section className="cn-demo-gallery">
      <h1 id="cn-howto-title" ref={headingRef as RefObject<HTMLHeadingElement>} tabIndex={-1}>How to Play</h1>
      <ol className="cn-demo-grid" role="list">
        {trials.map(({ id }) => {
          const { numeral, short } = TRIAL_COPY[id];
          return <li className="cn-demo-card" key={id}>
            <ChapterArt id={id} />
            <span className="cn-demo-number" aria-label={`Trial ${numeral}`}>{numeral}</span>
            <div className="cn-demo-card-info">
              <h2 data-lg="frosted"><GlassLayers preset="frosted" />{short}</h2>
              <GlassButton id={`cn-demo-${id}`} size="sm" variant="primary" aria-label={`Play Demo: ${short}`} onClick={() => onDemo(id)}><Play size={14} fill="currentColor" />Play Demo</GlassButton>
            </div>
          </li>;
        })}
      </ol>
    </section>
  </main>;
}

/** `hosted`: the online edition, which runs no language model and no built-in voice. */
export function Credits({ corner, headingRef, onMenu, hosted = false }: { corner: ReactNode; headingRef: RefObject<HTMLElement | null>; onMenu: () => void; hosted?: boolean }) {
  return <main className="cn-screen cn-page cn-credits">
    <header className="cn-topbar"><Wordmark onClick={onMenu} back />{corner}</header>
    <section className="cn-page-body cn-center">
      <FarshoreMark tagline="Credits" />
      <h1 ref={headingRef as RefObject<HTMLHeadingElement>} tabIndex={-1} className="cn-page-title cn-small">A story three thousand years in the making.</h1>
      <p className="cn-editorial">Inspired by Homer’s <em>Odyssey</em>. An independent adaptation with original rules and imagined settings.</p>
      <dl className="cn-facts cn-facts-grid">
        <div><dt>Project</dt><dd>FARSHORE · Bibek Pathak</dd></div>
        <div><dt>Worlds</dt><dd>Painted environments and voyage map from the FARSHORE asset pack, with live atmosphere</dd></div>
        <div><dt>AI</dt><dd>{hosted ? "PPO rival in ONNX Runtime Web · rule-based rivals with search" : "PPO rival in ONNX Runtime Web · rule-based rivals with search · your connected language model for the Oracle and commentary · Kokoro-82M voices"}</dd></div>
        <div><dt>Motion</dt><dd>GSAP and Motion</dd></div>
        <div><dt>Type</dt><dd>Cinzel, Cormorant Garamond and Inter (SIL OFL) · Lucide icons (ISC)</dd></div>
        <div><dt>Built with</dt><dd>React, TypeScript, Next.js</dd></div>
      </dl>
      <p className="cn-note">Lotus guardians, potion duels, wind gates and repeated contests are fictional game devices.</p>
      <div className="cn-actions cn-center"><GlassLink variant="smoked" className="cn-ghost" href="/story-sources.md" target="_blank" rel="noreferrer"><span>Story &amp; sources</span></GlassLink><Cta onClick={onMenu}>Main menu</Cta></div>
    </section>
  </main>;
}

export function Ending({ save, corner, headingRef, onMap, onNewVoyage, onMenu }: { save: ArcadeSave; corner: ReactNode; headingRef: RefObject<HTMLElement | null>; onMap: () => void; onNewVoyage: MouseEventHandler<HTMLButtonElement>; onMenu: () => void }) {
  const done = trials.map(t => save.records[t.id].cleared !== "pending");
  return <main className="cn-screen cn-page cn-ending">
    <header className="cn-topbar"><Wordmark onClick={onMenu} />{corner}</header>
    <section className="cn-page-body cn-center">
      <span className="cn-ceremonial cn-ceremonial-rule">Ithaca, at last</span>
      <h1 ref={headingRef as RefObject<HTMLHeadingElement>} tabIndex={-1} className="cn-page-title">Home is more than a shore.</h1>
      <p className="cn-editorial">The long crossing is behind you. Penelope knows the man who returned, and Telemachus stands beside his father. For this moment, the sea can wait.</p>
      <div className="cn-ending-laurels"><LaurelBranch size={34} /><Constellation done={done} className="cn-constellation" /><LaurelBranch size={34} flip /></div>
      <ul className="cn-ending-list">{trials.map(t => { const r = save.records[t.id]; const medal = (["hard", "normal", "easy"] as const).map(d => r.bests[d]?.medal).find(Boolean); return <li key={t.id}><span>{TRIAL_COPY[t.id].short}</span><b data-medal={medal}>{r.cleared === "assisted" ? "Assisted" : medal ?? (r.cleared === "cleared" ? "Cleared" : "—")}</b></li>; })}</ul>
      <Rule className="cn-rule-wide" />
      <div className="cn-actions cn-center"><Cta laurels onClick={onMap}>Voyage Map</Cta><GlassButton variant="smoked" className="cn-ghost" onClick={onNewVoyage}><span>New Voyage</span></GlassButton></div>
    </section>
  </main>;
}
