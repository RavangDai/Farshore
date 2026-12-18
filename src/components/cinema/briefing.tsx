"use client";
import { BookOpen, Gamepad2, Swords } from "lucide-react";
import { motion } from "motion/react";
import { useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { difficultyNames, trials, type ArcadeSave, type Difficulty, type TrialId } from "../../lib/arcade/arcade";
import { RACE_LAYOUTS } from "../../lib/encounters/lotus-layouts";
import { fieldNotes } from "../../lib/story/field-notes";
import { TRIAL_COPY, TRIAL_LOOKS, chapterOf } from "../../lib/cinema/scenes";
import { ChapterTitle, Cta, DifficultySelect, Drawer, Wordmark } from "./chrome";
import { RIVAL, HERO } from "../../lib/lore/names";
import { GlassLayers } from "../glass/liquid";

export type BriefMode = "story" | "race" | "hunt" | "practice";

const MODE_LABELS: Record<BriefMode, string> = { story: "Story", race: "Race", hunt: "Hunt", practice: "Practice" };
/** The chosen mode sits on a small champagne lens that glides between the four. */
const TAB_PILL = { refraction: 8, bezel: 0.45, chroma: 0.14, specular: 0.55 };

type Props = {
  id: TrialId;
  save: ArcadeSave;
  difficulty: Difficulty;
  mode: BriefMode;
  still: boolean;
  corner: ReactNode;
  headingRef: RefObject<HTMLElement | null>;
  garden: string;
  rival: { character: string; tactic: string; reason: string; effect: string; quote: string };
  onMode: (m: BriefMode) => void;
  onGarden: (g: string) => void;
  onDifficulty: (d: Difficulty) => void;
  onBegin: () => void;
  onBack: () => void;
};

export function Briefing(props: Props) {
  const { id, save, difficulty, mode, still, corner, headingRef, garden, rival } = props;
  const [drawer, setDrawer] = useState<"controls" | "lore" | "rival" | null>(null);
  const trial = trials.find(t => t.id === id)!, copy = TRIAL_COPY[id];
  const modes: BriefMode[] = id === "lotus" ? ["story", "race", "hunt", "practice"] : ["story", "practice"];
  const best = save.records[id].bests[difficulty];
  const exhibition = mode === "race" || mode === "hunt";
  const beginLabel = mode === "race" ? "Begin race" : mode === "hunt" ? "Begin hunt" : mode === "practice" ? "Begin practice" : "Begin trial";
  const beginSub = mode === "story" ? "Counts toward your voyage" : exhibition ? "Exhibition · not saved" : "Not saved";
  const chapter = trials.findIndex(t => t.id === id) + 1;
  return <main className="cn-screen cn-brief" style={{ "--cn-accent": TRIAL_LOOKS[id].accent } as CSSProperties}>
    <header className="cn-topbar"><Wordmark onClick={props.onBack} back />{corner}</header>
    <section className="cn-brief-panel cn-glass" data-lg="frosted">
      <GlassLayers preset="frosted" />
      <span className="cn-ceremonial cn-ruled">{chapterOf(id)}</span>
      <ChapterTitle lines={[copy.short]} still={still} headingRef={headingRef} revealKey={id} className="cn-title-brief" />
      <p className="cn-objective cn-objective-lead">{copy.objective}</p>
      <div className="cn-tabs cn-segmented" role="tablist" aria-label="How to play this trial">
        {modes.map(m => <button key={m} type="button" role="tab" aria-selected={mode === m} className="cn-tab" onClick={() => props.onMode(m)}>
          {mode === m && <motion.i layoutId="cn-tab-line" className="cn-tab-line" data-lg="crystal" data-tint="champagne" aria-hidden="true" transition={{ type: "spring", stiffness: 500, damping: 38 }}><GlassLayers preset="crystal" tune={TAB_PILL} /></motion.i>}<span>{MODE_LABELS[m]}</span>
        </button>)}
      </div>
      <div className="cn-brief-fields">
        <div className="cn-brief-field"><span aria-hidden="true">Difficulty</span><DifficultySelect value={difficulty} onChange={props.onDifficulty} bare /></div>
        {exhibition && <div className="cn-brief-field"><span aria-hidden="true">Garden</span><label className="cn-select cn-select-garden"><span className="sr-only">Garden</span>
          <select value={garden} onChange={e => props.onGarden(e.target.value)}>{RACE_LAYOUTS.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}<option value="fresh">A new garden</option></select>
          <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
        </label></div>}
        {best && mode === "story" && <p className="cn-best"><span className={`cn-medal-dot ${best.medal}`} />{best.medal} · best {best.score.toLocaleString()}</p>}
      </div>
      <Cta laurels onClick={props.onBegin} className="cn-cta-begin" sub={beginSub} kbd="Enter" sfx="begin" wide>{beginLabel}</Cta>
      <nav className="cn-brief-links" aria-label="More about this trial">
        <button type="button" onClick={() => setDrawer("controls")}><Gamepad2 size={17} strokeWidth={1.4} aria-hidden="true" /><span>Controls</span></button><i aria-hidden="true" />
        <button type="button" onClick={() => setDrawer("lore")}><BookOpen size={17} strokeWidth={1.4} aria-hidden="true" /><span>Lore</span></button><i aria-hidden="true" />
        <button type="button" onClick={() => setDrawer("rival")}><Swords size={16} strokeWidth={1.4} aria-hidden="true" /><span>Rival</span></button>
      </nav>
    </section>
    <Drawer open={drawer === "controls"} title="Controls" onClose={() => setDrawer(null)}>
      <p className="cn-drawer-lead">{trial.controls}</p>
      <div className="cn-keys">{fieldNotes[id].keys.map(k => <kbd key={k}>{k}</kbd>)}</div>
      {exhibition && <p className="cn-note">{mode === "race" ? `Race on your own board while ${RIVAL.name} runs its twin. Arrow keys or WASD move ${HERO.first}.` : `You steer the Thornwardens; ${RIVAL.name} plays the garden. Arrows move your hunter, Tab swaps to the other, Space summons or dismisses the third.`}</p>}
      <p className="cn-note">Escape pauses. F toggles fullscreen. The AI Lab shows how your rival decides.</p>
    </Drawer>
    <Drawer open={drawer === "lore"} title={copy.short} onClose={() => setDrawer(null)}>
      <p className="cn-drawer-lead">{trial.story}</p>
      {trial.lore && <p className="cn-note">{trial.lore}</p>}
    </Drawer>
    <Drawer open={drawer === "rival"} title={exhibition ? RIVAL.name : rival.character} onClose={() => setDrawer(null)}>
      {exhibition ? <>
        <p className="cn-drawer-lead">{mode === "race" ? `${RIVAL.name}, a rival captain, races a twin of your garden on the second board.` : `${RIVAL.name} plays the garden and you hunt him. His ${RIVAL.sprint} and ${RIVAL.leap} are game rules.`}</p>
        <dl className="cn-facts">
          <div><dt>How he plays</dt><dd>The safest shortest route: every square a guardian can reach next counts as a wall.</dd></div>
          <div><dt>Guardians</dt><dd>{rival.tactic}: game rules, identical on both boards.</dd></div>
        </dl>
      </> : <>
        <p className="cn-drawer-lead"><strong>{rival.tactic}.</strong> {rival.effect}</p>
        <p className="cn-note">{rival.reason}</p>
        <dl className="cn-facts">
          <div><dt>Tactic</dt><dd>The game chooses it from up to five recent attempts.</dd></div>
          <div><dt>Difficulty</dt><dd>{difficultyNames[difficulty]}</dd></div>
        </dl>
        {rival.quote && <blockquote className="cn-quote">“{rival.quote}”</blockquote>}
      </>}
      <p className="cn-note">Chapter {chapter} of 8.</p>
    </Drawer>
  </main>;
}
