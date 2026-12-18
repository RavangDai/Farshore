"use client";
import { AlertTriangle, Brain, Compass, Footprints, Heart, Hourglass, Music, Pause, Sparkles } from "lucide-react";
import { difficultyNames, trialFor, type Difficulty, type TrialId } from "../../lib/arcade/arcade";
import { isAdventure, isBow, isCave, isSong, isStrait, roundStage, type GameState } from "../../lib/arcade/arcade-runtime";
import { PROGRESSION } from "../../lib/encounters/progression";
import { passageProgress } from "../../lib/encounters/sirens-rhythm";
import { caveProgress, START_GAP } from "../../lib/encounters/cave-runner";
import { BOW, bowScoreShown, type SongState, type StraitState } from "../../lib/encounters/mythic";
import { windEtaMs } from "../../lib/encounters/odyssey-games";
import { encounterCue } from "../../lib/story/field-notes";
import { ART } from "../../lib/art";
import type { InspectorMode } from "../ai/ai-inspector";
import { SigilGlyph } from "../cinema/icons";
import { GlassLayers, HUD_GLASS } from "../glass/liquid";
import { HERO } from "../../lib/lore/names";

function Hearts({ lives, max }: { lives: number; max: number }) {
  return (
    <div className="fs-hud-hearts" aria-label={`${Math.max(0, lives)} of ${max} lives remaining`}>
      {Array.from({ length: max }, (_, i) => (
        <Heart key={i} size={15} className={i < lives ? "full" : "empty"} fill="currentColor" strokeWidth={1.4} />
      ))}
    </div>
  );
}

function Laurel({ flip = false }: { flip?: boolean }) {
  return (
    <svg className="hud-laurel" viewBox="0 0 40 40" width="26" height="26" aria-hidden="true" style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M30 36C16 32 9 22 10 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      {[0, 1, 2, 3, 4].map(i => {
        const y = 30 - i * 5.4, x = 26 - i * 3.2 - (i > 2 ? (i - 2) * 1.4 : 0);
        return <path key={i} d={`M${x} ${y}c-5-1-8-5-8-9 4 0 8 3 8 9z`} fill="currentColor" opacity={0.9 - i * 0.08} />;
      })}
    </svg>
  );
}

/**
 * The in-frame HUD: minimal and cinematic. Top-left, the captain and score;
 * top-centre, the trial's laurelled title and objective; top-right, the
 * clock and pause. In an AI Lab run only, the AI Insights toggle sits beside
 * the clock and the bottom line says what the rival is doing right now; the
 * detailed reasoning lives in the AI Insights drawer, never on the playfield.
 */
export function ArcadeHUD({
  state,
  difficulty,
  practice,
  mode,
  onMode,
  onPause,
  pauseKey,
  intent,
  scene = false,
}: {
  state: GameState;
  difficulty: Difficulty;
  practice: boolean;
  mode: InspectorMode;
  /** The AI Insights toggle, offered only in AI Lab runs. */
  onMode?: (mode: InspectorMode) => void;
  onPause: () => void;
  pauseKey: string;
  /** What the rival is doing right now, read from the engine's own state (never invented). */
  intent?: { who: string; text: string } | null;
  /** Painted scenes carry their own in-world prompts; the cue box is kept for screen readers only. */
  scene?: boolean;
}) {
  const trial = trialFor(state.id as TrialId);
  const cue = encounterCue(state);
  const cave = isCave(state);
  const lotus = isAdventure(state) && state.id === "lotus" ? state : null;
  const song = isSong(state) ? state : null;
  if (song) return <SongHUD state={song} practice={practice} difficulty={difficulty} mode={mode} onMode={onMode} onPause={onPause} pauseKey={pauseKey} />;
  if (isStrait(state)) return <StraitHUD state={state} practice={practice} mode={mode} onMode={onMode} onPause={onPause} pauseKey={pauseKey} />;
  const lives = cave ? 3 - state.hits : lotus ? 3 - lotus.hits : null;
  const progress = cave ? caveProgress(state) : isBow(state) ? (state.shots.length + state.rivalShots.length) / ((state.practice ? 1 : BOW.turns) * 2) : 0;
  const timed = "duration" in state ? state.duration : null;
  // Aeolus counts down to the harbour at the voyage's own pace: full sail and golden gusts bring it closer.
  const voyage = isAdventure(state) && state.id === "aeolus" ? state : null;
  const seconds = voyage ? Math.ceil(windEtaMs(voyage) / 1000) : timed === null ? null : Math.ceil(Math.max(0, timed - state.elapsed) / 1000);
  const open = mode !== "immersive";
  const score = (isBow(state) ? bowScoreShown(state).score : state.score).toLocaleString();

  return (
    <>
      <header className="fs-arcade-hud hud2">
        <div className="hud2-left">
          <span
            className="hud2-portrait"
            role="img"
            aria-label={HERO.first}
            style={{ backgroundImage: `url('${ART.hd.trials}')`, backgroundSize: "400% 300%", backgroundPosition: "0% 100%" }}
          />
          <div className="hud2-captain">
            <span className="hud2-label">Score</span>
            <strong className="hud2-score">{score}</strong>
            {lotus && (
              <span className="hud2-crew" aria-label={`${lotus.rescued} of ${lotus.practice ? 1 : 3} crew aboard`}>
                Crew <b>{lotus.rescued}/{lotus.practice ? 1 : 3}</b>
              </span>
            )}
            {lives !== null && <Hearts lives={lives} max={3} />}
            {cave && (
              <span className="hud2-sub">
                <Sparkles size={10} /> Sheep {state.sheepSaved}
              </span>
            )}
          </div>
        </div>

        <div className="hud2-centre">
          <h2 className="hud2-title">
            <Laurel />
            <span>{trial.title}</span>
            <Laurel flip />
          </h2>
          {lotus && <p className="hud2-lotus-mission">{lotus.carrying ? "Lead the sailor back to the ship" : "Find a sailor in the garden"}</p>}
          <span className="hud2-objective">
            {practice ? "Practice · " : ""}
            {practice ? trial.kind : <span className="hud2-stage" data-stage={roundStage(state)}>{PROGRESSION[trial.id]?.stages[roundStage(state) - 1] ?? trial.kind}</span>} · {difficultyNames[difficulty]}
          </span>
          {(cave || isBow(state)) && (
            <div className="hud2-track" role="progressbar" aria-label={cave ? "Escape progress" : "Encounter progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <i style={{ width: `${Math.min(100, progress * 100)}%` }} />
              {cave && <b style={{ left: "40%" }} />}
              {cave && <b style={{ left: "78%" }} />}
            </div>
          )}
        </div>

        <div className="hud2-right">
          {cave && (
            <div className="hud2-chase" data-close={state.cyclops.gap < 26} aria-label={`Gorrath is ${Math.round(state.cyclops.gap)} metres behind`}>
              <span className="hud2-label">
                <Footprints size={10} /> Gorrath <b>{Math.round(state.cyclops.gap)} m</b>
              </span>
              <span className="hud2-label"><b>{Math.round(state.speed)} m/s</b> &middot; {Math.floor(state.elapsed / 1000)} s</span>
              <span className="hud2-chase-bar">
                <i style={{ width: `${Math.max(2, 100 - (state.cyclops.gap / START_GAP) * 100)}%` }} />
              </span>
            </div>
          )}
          {seconds !== null && (
            <div className="hud2-clock" aria-label={voyage ? `Harbour in ${seconds} seconds` : `${seconds} seconds left`}>
              <Hourglass size={16} />
              <strong>{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</strong>
            </div>
          )}
          {onMode && (
            <button
              className="hud2-btn hud2-ai"
              aria-pressed={open}
              onClick={() => onMode(open ? "immersive" : "insights")}
              aria-label={open ? "Close AI insights (F3)" : "Open AI insights (F3)"}
              title="AI insights (F3)"
            >
              <Brain size={17} />
            </button>
          )}
          <button className="hud2-btn" data-lg="crystal" data-tint="smoked" onClick={onPause} aria-label={"Pause (" + pauseKey + ")"} title={"Pause (" + pauseKey + ")"}><GlassLayers preset="crystal" tune={HUD_GLASS} />
            <Pause size={17} fill="currentColor" strokeWidth={1} />
          </button>
        </div>
      </header>

      <div />

      <footer className="fs-hud-foot hud2-foot" data-scene={scene || undefined}>
        {intent?.text ? (
          <span className="hud2-intent" aria-live="off" title={intent.text}>
            <SigilGlyph size={16} />
            <b>{intent.who}</b>
            <span>{intent.text}</span>
          </span>
        ) : (
          <span />
        )}
        <div className={`fs-hud-cue${scene ? " sr-only" : ""}`} data-danger={!!cue.danger} role="status" aria-live="polite">
          <span aria-hidden="true">{cue.danger ? <AlertTriangle size={17} /> : <Compass size={17} />}</span>
          <div>
            <strong>{cue.title}</strong>
            <p>{cue.detail}</p>
          </div>
        </div>

      </footer>
    </>
  );
}

/**
 * The Sirens' passage HUD, kept to the three things a rhythm game needs:
 * score and combo (top left), how far through the passage the ship is (top
 * centre), and the temptation gauge with pause (top right). The keys are on
 * the lyre itself, so the bottom of the frame is left to the playfield.
 */
function SongHUD({
  state,
  practice,
  difficulty,
  mode,
  onMode,
  onPause,
  pauseKey,
}: {
  state: SongState;
  practice: boolean;
  difficulty: Difficulty;
  mode: InspectorMode;
  /** The AI Insights toggle, offered only in AI Lab runs. */
  onMode?: (mode: InspectorMode) => void;
  onPause: () => void;
  pauseKey: string;
}) {
  const open = mode !== "immersive";
  const progress = passageProgress(state);
  const temptation = Math.min(100, Math.round(state.temptation));
  return (
    <header className="fs-arcade-hud hud2 hud2-song">
      <div className="hud2-left">
        <div className="hud2-captain">
          <h2 className="hud2-song-title">
            <Laurel />
            <span>{trialFor("sirens").location}</span>
            <Laurel flip />
          </h2>
          <span className="hud2-song-score" aria-label={`Score ${state.score}`}>
            <Music size={18} aria-hidden="true" />
            <strong className="hud2-score">{state.score.toLocaleString()}</strong>
          </span>
          <span className="hud2-combo" data-hot={state.combo >= 10 || undefined} aria-label={`Combo ${state.combo}, score multiplier ${state.multiplier}`}>
            <Laurel />
            <b>{state.combo}×</b>
            <Laurel flip />
            <small>combo</small>
            {state.multiplier > 1 && <em>score ×{state.multiplier}</em>}
          </span>
        </div>
      </div>

      <div className="hud2-centre">
        <span className="hud2-passage-label" title={difficultyNames[difficulty]}>
          {practice && <span className="hud2-practice">Practice · </span>}Passage <b>{Math.round(progress * 100)}%</b>{!practice && <span className="hud2-stage"> · {PROGRESSION[state.id as keyof typeof PROGRESSION]?.stages[roundStage(state) - 1]}</span>}
        </span>
        <div className="hud2-passage" role="progressbar" aria-label="Passage progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <i style={{ width: `${progress * 100}%` }} />
          <b style={{ left: `${progress * 100}%` }} aria-hidden="true" />
        </div>
      </div>

      <div className="hud2-right">
        <div className="hud2-temptation" data-high={temptation >= 60 || undefined}>
          <span className="hud2-label">
            Temptation <b>{temptation}%</b>
          </span>
          <span className="hud2-temptation-bar" role="meter" aria-label="Temptation" aria-valuemin={0} aria-valuemax={100} aria-valuenow={temptation}>
            <i style={{ width: `${temptation}%` }} />
          </span>
        </div>
        {onMode && (
          <button
            className="hud2-btn hud2-ai"
            aria-pressed={open}
            onClick={() => onMode(open ? "immersive" : "insights")}
            aria-label={open ? "Close AI insights (F3)" : "Open AI insights (F3)"}
            title="AI insights (F3)"
          >
            <Brain size={17} />
          </button>
        )}
        <button className="hud2-btn" data-lg="crystal" data-tint="smoked" onClick={onPause} aria-label={"Pause (" + pauseKey + ")"} title={"Pause (" + pauseKey + ")"}><GlassLayers preset="crystal" tune={HUD_GLASS} />
          <Pause size={17} fill="currentColor" strokeWidth={1} />
        </button>
      </div>
    </header>
  );
}

/** A Greek key, the ornament either side of the strait's title. */
function Meander({ flip = false }: { flip?: boolean }) {
  return (
    <svg className="hud2-meander" viewBox="0 0 28 16" width="28" height="16" aria-hidden="true" style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M1 15V1h12v10H6V6h4M15 15V1h12v10h-7V6h4" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

/** One measure of hull integrity, as a small gold shield; a lost one is dark and cracked. */
function HullShield({ whole }: { whole: boolean }) {
  return (
    <svg className="hud2-hull-shield" data-whole={whole || undefined} viewBox="0 0 24 28" width="24" height="28" aria-hidden="true">
      <path d="M12 1 22 5v8c0 7-4.5 11.5-10 14C6.5 24.5 2 20 2 13V5z" fill="currentColor" stroke="#3a2508" strokeWidth="1.4" />
      {whole ? <path d="M12 4v20M5 8h14" stroke="#fff3c4" strokeWidth="1.2" opacity="0.55" /> : <path d="M9 4l4 7-3 4 4 6" stroke="#0b0b10" strokeWidth="1.6" fill="none" />}
    </svg>
  );
}

/**
 * The strait's HUD, after the reference: the title, hull integrity as five
 * shields, escape progress, the score, the clock, and AI insights and pause.
 */
function StraitHUD({
  state,
  practice,
  mode,
  onMode,
  onPause,
  pauseKey,
}: {
  state: StraitState;
  practice: boolean;
  mode: InspectorMode;
  /** The AI Insights toggle, offered only in AI Lab runs. */
  onMode?: (mode: InspectorMode) => void;
  onPause: () => void;
  pauseKey: string;
}) {
  const open = mode !== "immersive";
  const hull = 5 - state.hits;
  const escape = Math.round(state.escape);
  const seconds = Math.floor(state.clock / 1000);
  return (
    <header className="fs-arcade-hud hud2 hud2-strait">
      <div className="hud2-left">
        <div className="hud2-captain">
          <h2 className="hud2-strait-title">
            <Meander />
            <span>Gullet Strait</span>
            <Meander flip />
          </h2>
          <span className="hud2-strait-score" aria-label={`Score ${state.score}`}>
            {practice ? "Practice · " : ""}Score <strong>{state.score.toLocaleString()}</strong>
          </span>
        </div>
      </div>

      <div className="hud2-centre hud2-strait-centre">
        <div className="hud2-hull" role="meter" aria-label="Hull integrity" aria-valuemin={0} aria-valuemax={5} aria-valuenow={hull}>
          {Array.from({ length: 5 }, (_, i) => (
            <HullShield key={i} whole={i < hull} />
          ))}
        </div>
        <span className="hud2-divider" aria-hidden="true" />
        <div className="hud2-escape" data-low={escape < 15 || undefined}>
          <span className="hud2-label">
            Escape <b>{escape}%</b>
          </span>
          <span className="hud2-escape-bar" role="progressbar" aria-label="Escape progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={escape}>
            <i style={{ width: `${escape}%` }} />
          </span>
        </div>
      </div>

      <div className="hud2-right">
        <div className="hud2-clock hud2-strait-clock" aria-label={`${seconds} seconds in the strait`}>
          <Hourglass size={16} />
          <strong>{`${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`}</strong>
        </div>
        {onMode && (
          <button
            className="hud2-btn hud2-ai"
            aria-pressed={open}
            onClick={() => onMode(open ? "immersive" : "insights")}
            aria-label={open ? "Close AI insights (F3)" : "Open AI insights (F3)"}
            title="AI insights (F3)"
          >
            <Brain size={17} />
          </button>
        )}
        <button className="hud2-btn" data-lg="crystal" data-tint="smoked" onClick={onPause} aria-label={"Pause (" + pauseKey + ")"} title={"Pause (" + pauseKey + ")"}><GlassLayers preset="crystal" tune={HUD_GLASS} />
          <Pause size={17} fill="currentColor" strokeWidth={1} />
        </button>
      </div>
    </header>
  );
}
